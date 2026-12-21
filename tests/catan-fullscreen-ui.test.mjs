import { acceptMap } from "./catan-helpers.mjs";
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

// Only the browser fullscreen boundary is replaced. Render the real mounted
// panels, navigation and resource hand against engine-generated game states.
const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-fullscreen-ui-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: 'export { CatanGameUI } from "./components/catan/game-ui";\nexport * from "./lib/catan";', resolveDir: root, loader: "tsx" },
  absWorkingDir: root, bundle: true, packages: "external", platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
  plugins: [{
    name: "expanded-island",
    setup(builder) {
      builder.onLoad({ filter: /[/\\]use-island-fullscreen\.ts$/ }, () => ({
        contents: "export function useIslandFullscreen() { return { expanded: true, toggle() {}, close() {} }; }",
        loader: "ts",
      }));
    },
  }],
});
after(() => rm(output, { force: true }));
const { CatanGameUI, createCatanGame, applyCatanAction, catanView, legalSettlements, legalRoads } = createRequire(import.meta.url)(output);
const seats = [{ id: "a", name: "Robin" }, { id: "b", name: "Mara" }, { id: "c", name: "Lea" }];
const sequence = (values) => { let index = 0; return (length) => values[index++ % values.length] % length; };

test("fullscreen map voting keeps ballots reachable above the map and blocks game menus", () => {
  const game = createCatanGame(seats, 12, sequence([0]));
  const html = ui(game, "a");
  assert.match(html, /is-map-vote is-board-expanded/);
  assert.equal((html.match(/class="catan-board-panel"/g) ?? []).length, 1);
  const dock = html.slice(html.indexOf('class="catan-island-dock"'), html.indexOf('data-catan-menu-panel="karten"'));
  assert.match(dock, />Ablehnen<\/button>[\s\S]*>Akzeptieren<\/button>/);
  assert.doesNotMatch(dock, /catan-island-context/);
  assert.doesNotMatch(html, /Starthilfe zur Gründung|Siedlung auf Kreuzung/);
  for (const name of ["karten", "bauen", "handel"]) {
    const trigger = (html.match(/<button\b[^>]*>/g) ?? []).find((tag) => attribute(tag, "data-catan-fullscreen-trigger") === name);
    assert.match(trigger, /disabled=""/);
  }
});

function foundedGame() {
  let game = acceptedCatanGame(seats, 10, sequence([0]));
  for (let step = 0; step < 6; step++) {
    const actor = game.players[game.currentPlayer].id;
    game = applyCatanAction(game, actor, { type: "build", building: "settlement", position: legalSettlements(game, actor, true)[0] }, sequence([0]));
    game = applyCatanAction(game, actor, { type: "build", building: "road", position: legalRoads(game, actor, game.setupVertex)[0] }, sequence([0]));
  }
  return game;
}
const ui = (game, viewerId, extra = {}) => {
  const html = renderToStaticMarkup(createElement(CatanGameUI, { game: catanView(game, viewerId), send: async () => true, busy: false, local: false, ...extra }));
  const start = html.search(/<div class="catan-status-bar(?: is-yours)?">/);
  const end = html.indexOf('<div class="catan-world">', start);
  assert.ok(start >= 0 && end > start, "Die Statusleiste vor der Insel fehlt.");
  const status = html.slice(start, end);
  const scoreboard = /<button\b[^>]*class="[^"]*\bcatan-status-points\b[^"]*"[^>]*>[\s\S]*?<\/button>/;
  if (game.phase !== "map_vote") assert.match(status, scoreboard);
  assert.doesNotMatch(status.replace(scoreboard, ""), /<button\b|role="button"/, "Nur die Punktetafel darf im Vollbildstatus interaktiv sein.");
  const tools = html.match(/<div class="catan-island-tools">([\s\S]*?)<\/div>/)?.[1] ?? "";
  const toolButtons = tools.match(/<button\b[^>]*>/g) ?? [];
  assert.equal(toolButtons.length, 2);
  assert.match(toolButtons[0], /\bcatan-fullscreen-toggle\b[^>]*aria-label="Vollbild der Insel schließen"/);
  assert.match(toolButtons[1], /\bcatan-sound-toggle\b/);
  return html;
};
const attribute = (tag, name) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
const panelTags = (html) => (html.match(/<div\b[^>]*>/g) ?? []).filter((tag) => attribute(tag, "data-catan-fullscreen-panel"));

function panel(html, name) {
  const tag = panelTags(html).find((element) => attribute(element, "data-catan-fullscreen-panel") === name);
  assert.ok(tag, `Das montierte Vollbildmenü ${name} fehlt.`);
  const start = html.indexOf(tag);
  const next = panelTags(html).map((element) => html.indexOf(element)).filter((index) => index > start).sort((a, b) => a - b)[0];
  return html.slice(start, next ?? html.indexOf('<nav ', start));
}

function assertMountedIsland(html, activeMenu) {
  assert.match(html, /class="catan-play is-board-expanded(?: is-menu-open)?"/);
  const island = (html.match(/<div\b[^>]*>/g) ?? []).find((tag) => attribute(tag, "class") === "catan-tab-panel catan-tab-insel");
  assert.ok(island, "Die Insel fehlt im Vollbild.");
  assert.equal(attribute(island, "data-state"), "active", "Ein offenes Menü darf die Insel nicht deaktivieren.");
  assert.equal((html.match(/class="catan-board"/g) ?? []).length, 1);
  assert.equal((html.match(/class="catan-hand-bar\b/g) ?? []).length, 1);
  assert.equal((html.match(/class="catan-hand-strip"/g) ?? []).length, 1);
  assert.equal(panelTags(html).length, 5);
  assert.deepEqual(panelTags(html).filter((tag) => attribute(tag, "data-state") === "active").map((tag) => attribute(tag, "data-catan-fullscreen-panel")), activeMenu ? [activeMenu] : []);
}

test("Vollbildstatus und Vollbildtaste bleiben in allen Phasen und Perspektiven zugänglich", () => {
  const founded = foundedGame();
  for (const phase of ["map_vote", "setup_settlement", "setup_road", "roll", "main", "discard", "robber", "steal", "free_roads", "finished"]) {
    const game = phase === "map_vote" ? createCatanGame(seats, 10, sequence([0])) : structuredClone(founded);
    game.phase = phase;
    const actor = game.players[game.currentPlayer].id;
    if (phase === "discard") game.discards = { [actor]: 1 };
    if (phase === "steal") game.victims = game.players.filter((player) => player.id !== actor).map((player) => player.id);
    if (phase === "free_roads") game.freeRoads = 2;
    if (phase === "finished") game.winner = actor;
    for (const viewer of [actor, game.players.find((player) => player.id !== actor).id]) for (const local of [false, true]) {
      for (const flags of [{ busy: false, offline: false }, { busy: true, offline: true }]) {
        assert.match(ui(game, viewer, { local, onHide() {}, ...flags }), /is-board-expanded/);
      }
    }
  }
});

test("Vollbild hält Insel und Hand einmal montiert und zeigt fünf Navigationseinträge und das separate Einstellungsmenü", () => {
  const game = foundedGame();
  for (const local of [false, true]) {
    const html = ui(game, game.players[game.currentPlayer].id, { local, onHide() {} });
    assertMountedIsland(html, null);
    assert.match(html, /<nav[^>]*class="catan-nav"[^>]*aria-label="Vollbild-Spielmenü"/);
    const allTriggers = (html.slice(html.indexOf('<nav class="catan-nav"')).match(/<button\b[^>]*>/g) ?? []).filter((tag) => attribute(tag, "data-catan-menu-trigger"));
    assert.deepEqual(allTriggers.map((tag) => attribute(tag, "data-catan-menu-trigger")), ["insel", "karten", "bauen", "handel", "uebersicht"]);
    assert.equal(attribute(allTriggers[0], "data-state"), "active");
    assert.equal(attribute(allTriggers[0], "aria-pressed"), "true");
    const triggers = (html.match(/<button\b[^>]*>/g) ?? []).filter((tag) => attribute(tag, "data-catan-fullscreen-trigger"));
    assert.deepEqual(triggers.map((tag) => attribute(tag, "data-catan-fullscreen-trigger")), ["karten", "bauen", "handel", "uebersicht"]);
    for (const trigger of triggers) {
      const name = attribute(trigger, "data-catan-fullscreen-trigger");
      const dialog = panelTags(html).find((tag) => attribute(tag, "data-catan-fullscreen-panel") === name);
      assert.equal(attribute(trigger, "aria-haspopup"), "dialog");
      assert.equal(attribute(trigger, "aria-expanded"), "false");
      assert.equal(attribute(trigger, "aria-controls"), attribute(dialog, "id"));
      assert.equal(attribute(dialog, "role"), "dialog");
      assert.equal(attribute(dialog, "tabindex"), "-1");
      assert.match(panel(html, name), /aria-label="Menü schließen"/);
    }
    const gear = (html.match(/<button\b[^>]*>/g) ?? []).find((tag) => attribute(tag, "data-catan-menu-trigger") === "einstellungen");
    assert.equal(attribute(gear, "aria-label"), "Einstellungen öffnen");
    assert.equal(attribute(gear, "aria-controls"), attribute(panel(html, "einstellungen"), "id"));
    assert.match(panel(html, "bauen"), /<h2>Bauen<\/h2>/);
  }
});

test("Vollbild zeigt die beiden gewürfelten Flächen in ihrer Reihenfolge", () => {
  const game = foundedGame();
  const actor = game.players[game.currentPlayer].id;
  for (const dice of [[1, 5], [2, 4]]) {
    game.dice = dice;
    const html = ui(game, actor);
    const roll = html.slice(html.indexOf('class="catan-status-roll"'), html.indexOf('class="catan-status-points"'));
    assert.match(roll, new RegExp(`aria-label="Würfel: ${dice[0]} und ${dice[1]}, Summe 6"`));
    assert.deepEqual([...roll.matchAll(/data-catan-die-face="(\d+)"/g)].map(([, face]) => Number(face)), dice);
  }
});

test("eine eigene Abgabe öffnet den Abgabedialog mit Mengenwahl und Bestätigung über der Insel", () => {
  let game = foundedGame(); const actor = game.players[game.currentPlayer].id;
  game.players[game.currentPlayer].resources = { wood: 9, brick: 0, wool: 0, grain: 0, ore: 0 };
  game = applyCatanAction(game, actor, { type: "roll" }, sequence([0, 5]));
  assert.equal(game.phase, "discard"); assert.equal(game.discards[actor], 4);
  for (const busy of [false, true]) {
    const html = ui(game, actor, { busy });
    assertMountedIsland(html, "karten");
    const cards = panel(html, "karten");
    assert.match(cards, /<h2>Rohstoffe abgeben<\/h2>/);
    assert.equal((cards.match(/class="catan-amount-controls"/g) ?? []).length, 5);
    assert.match(cards, /<button[^>]*disabled=""[^>]*>Abgabe bestätigen<\/button>/);
    const trigger = (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find((button) => attribute(button, "data-catan-fullscreen-trigger") === "karten");
    assert.match(trigger, /aria-expanded="true"/);
    assert.match(trigger, /aria-label="Rohstoffe abgeben, 0 Entwicklungskarten"/);
    assert.match(trigger, /catan-nav-badge[^>]*>0<\/span>/);
    assert.match(html, /catan-hand-total[^>]*aria-label="9 Rohstoffkarten\. Jetzt 4 Karten abgeben\."/);
  }
});

test("ein eingehendes Angebot öffnet Handel mit Antwortaktionen und eigenem Hinweis-Badge", () => {
  let game = foundedGame(); const actor = game.players[game.currentPlayer].id;
  const recipient = game.players.find((player) => player.id !== actor).id;
  game.players[game.currentPlayer].resources.wood = 2;
  game = applyCatanAction(game, actor, { type: "roll" }, sequence([1, 3]));
  game = applyCatanAction(game, actor, { type: "offer_trade", toId: recipient, give: { wood: 1 }, receive: { ore: 1 } });
  const html = ui(game, recipient, { busy: true });
  assertMountedIsland(html, "handel");
  const trade = panel(html, "handel");
  assert.match(trade, /<h2 tabindex="-1">Angebot von Robin<\/h2>/);
  for (const label of ["Ablehnen", "Gegenangebot", "Annehmen"]) assert.match(trade, new RegExp(`<button[^>]*disabled=""[^>]*>${label}<\\/button>`));
  const trigger = (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find((button) => attribute(button, "data-catan-fullscreen-trigger") === "handel");
  assert.match(trigger, /aria-expanded="true"/);
  assert.match(trigger, /aria-label="Handel öffnen, Ein Handelsangebot wartet auf deine Antwort"/);
  assert.match(trigger, /catan-nav-badge is-alert[^>]*>1<\/span>/);
});

test("das Spielende öffnet den Siegesscreen mit Gewinner und erreichbarer Folgeaktion über derselben Insel", () => {
  let game = foundedGame(); const actor = game.players[game.currentPlayer];
  actor.development = Array.from({ length: 8 }, (_, index) => ({ id: `point-${index}`, type: "victory", boughtOnTurn: 0 }));
  game = applyCatanAction(game, actor.id, { type: "roll" }, sequence([1, 3]));
  assert.equal(game.phase, "finished");
  const html = ui(game, game.players.find((player) => player.id !== actor.id).id, { onRematch() {} });
  assertMountedIsland(html, "uebersicht");
  const status = html.slice(0, html.indexOf('<div class="catan-world">'));
  assert.match(status, /aria-label="Punktetafel: Robin gewinnt mit 10 von 10 Siegpunkten"/);
  assert.match(status, /class="catan-status-points"[^>]*>[\s\S]*?>10<small> \/ 10<\/small>/);
  const overview = panel(html, "uebersicht");
  assert.match(overview, /<h2>Robin gewinnt!<\/h2>/);
  assert.match(overview, /10 Siegpunkte · 1 Zug</);
  assert.match(overview, /class="catan-victory-stats"/);
  assert.match(overview, /Punktestand &amp; Spielverlauf/);
  assert.match(overview, /<footer class="catan-screen-actions">[\s\S]*>Neue Partie vorbereiten<\/button>/);
});

test("nach der eigenen Abgabe bleibt die Räuberaufgabe auf der aktiven Insel ohne offenes Menü", () => {
  let game = foundedGame(); const actor = game.players[game.currentPlayer].id;
  game.players[game.currentPlayer].resources = { wood: 9, brick: 0, wool: 0, grain: 0, ore: 0 };
  game = applyCatanAction(game, actor, { type: "roll" }, sequence([0, 5]));
  game = applyCatanAction(game, actor, { type: "discard", resources: { wood: 4 } });
  assert.equal(game.phase, "robber");
  const html = ui(game, actor);
  assertMountedIsland(html, null);
  assert.match(html, /aria-label="Räuber auf Feld \d+[^>]*role="button"|role="button"[^>]*aria-label="Räuber auf Feld \d+/);
  assert.match(html, />Räuber versetzen<\/button>/);
});

function acceptedCatanGame(...args) { return acceptMap(createCatanGame(...args), applyCatanAction); }
