import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { acceptMap } from "./catan-helpers.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-overview-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: 'export { SettingsPanel } from "./components/catan/settings-panel"; export { OverviewPanel } from "./components/catan/overview-panel"; export { CatanGameUI } from "./components/catan/game-ui"; export { createCatanGame, applyCatanAction, catanView } from "./lib/catan";', resolveDir: root, loader: "tsx" },
  absWorkingDir: root, bundle: true, packages: "external", platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const { CatanGameUI, OverviewPanel, SettingsPanel, createCatanGame, applyCatanAction, catanView } = createRequire(import.meta.url)(output);
const seats = ["Anna", "Benjamin Alexander", "Clara", "Dominik Maximilian"].map((name, i) => ({ id: `overview-${i}`, name }));
const game = catanView(createCatanGame(seats, 12, () => 0), seats[0].id);
game.players.forEach((player, i) => {
  player.resourceCount = [25, 5, 14, 9][i];
  player.knights = [10, 3, 12, 1][i];
  player.roadLength = [12, 3, 10, 1][i];
});
const render = (extra = {}) => renderToStaticMarkup(createElement(OverviewPanel, {
  game, page: "menu", setPage() {}, activity: [], unreadActivity: [], unread: 2, onRead() {}, local: true, onHide() {}, busy: false,
  ...extra,
}));
const settings = (extra = {}) => renderToStaticMarkup(createElement(SettingsPanel, {
  open: true, controls: { view: "detailed", no3d: false, choose() {} }, onClose() {},
  ambient: { enabled: true }, water: { enabled: true },
  mapTheme: { override: null }, defaultMapTheme: "winter",
  timeOfDay: { override: null }, defaultTimeOfDay: "auto", ...extra,
}));

test("overview groups the visible player list above history and rules without any display settings", () => {
  const html = render();
  const sections = html.match(/<section\b[^>]*class="catan-overview-section\b[^"]*"[^>]*>[\s\S]*?<\/section>/g) ?? [];
  assert.equal(sections.length, 2);
  assert.doesNotMatch(html, /<select|type="checkbox"|data-catan-view-option|Einstellungen/);
  assert.match(sections[0], /<h3\b[^>]*>Spieler<\/h3>/);
  assert.equal((sections[0].match(/class="catan-player-card"/g) ?? []).length, 4);
  assert.match(sections[1], /<h3\b[^>]*>Verlauf und Regeln<\/h3>/);
  for (const text of ["Spielverlauf", "Deine Meldungen", "Spielregeln &amp; Baukosten", "Zur Spielauswahl"]) assert.ok(sections[1].includes(text), `${text} belongs to the lower section.`);
  assert.match(sections[1], /<a class="game-back-link" href="\/catan\?menu=1">/);
  assert.equal((sections[1].match(/class="catan-overview-link"/g) ?? []).length, 3);
  assert.doesNotMatch(sections[0], /<details\b[^>]*class="catan-overview-section"/, "Player scores remain visible immediately.");
});

test("live statistics open from the start of setup for participants and spectators, with back and close controls", () => {
  const ballot = createCatanGame(seats, 12, () => 0);
  const setup = acceptMap(ballot, applyCatanAction);
  for (const id of [seats[0].id, null]) {
    assert.doesNotMatch(render({ game: catanView(ballot, id) }), /Live-Statistiken/);
    const view = catanView(setup, id);
    const menu = render({ game: view });
    const button = (menu.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(item => item.includes("Live-Statistiken"));
    assert.ok(button && menu.indexOf(button) < menu.indexOf('class="catan-score-list"'));
    const report = render({ game: view, page: "statistics", onClose() {}, turnActions: createElement("button", null, "Zum Zug") });
    assert.match(report, /<h2\b[^>]*tabindex="-1"[^>]*>Live-Statistiken<\/h2>/);
    assert.match(report, /aria-label="Einen Schritt zurück"/);
    assert.match(report, /aria-label="Menü schließen"/);
    assert.match(report, /Würfelverteilung/);
    assert.match(report, /Siegpunktverlauf/);
    assert.match(report, /Zum Zug/);
    assert.doesNotMatch(render({ game: { ...view, statistics: undefined } }), /Live-Statistiken/);
  }
});

test("each player summary exposes resource, knight and road symbols with exact accessible counts", () => {
  const summaries = [...render().matchAll(/<details class="catan-player-card"[^>]*>\s*<summary>([\s\S]*?)<\/summary>/g)].map((match) => match[1]);
  assert.equal(summaries.length, 4);
  const statTypes = [["resources", "Rohstoffkarten", "wallet-cards", "resourceCount"], ["knights", "Ritter", "shield", "knights"], ["road", "Straße", "route", "roadLength"]];
  summaries.forEach((summary, index) => {
    assert.equal((summary.match(/data-catan-stat=/g) ?? []).length, 3);
    for (const [stat, label, icon, field] of statTypes) {
      const segment = summary.split(`data-catan-stat="${stat}"`)[1]?.split('<span class="catan-player-stat"')[0];
      assert.ok(segment, `Missing ${stat} for ${seats[index].name}.`);
      assert.match(segment, new RegExp(`title="[^"]*${label}[^"]*"`));
      assert.match(segment, new RegExp(`lucide-${icon}\\b`));
      assert.match(segment, /<svg\b[^>]*aria-hidden="true"/);
      assert.match(segment, new RegExp(`<span\\b[^>]*data-catan-stat-value[^>]*>${game.players[index][field]}<\\/span>`));
      assert.match(segment, new RegExp(`<span class="sr-only">[^<]*${label}[^<]*<\\/span>`));
    }
  });
});

test("settings only offer controls supported by the selected view, with and without WebGL", () => {
  const modes = ["detailed", "simple", "map", "battery"];
  const designs = { weather: true, building: "classic", building3d: "classic", ship: "classic", earned: [], newRewards: [] };
  for (const no3d of [false, true]) {
    const available = no3d ? modes.slice(2) : modes;
    for (const view of available) {
      const html = settings({ controls: { view, no3d, choose() {} }, defaultMapTheme: "classic", designs });
      const buttons = [...html.matchAll(/data-catan-view-option="(\w+)" aria-pressed="(true|false)"/g)];
      assert.deepEqual(buttons.map(match => match[1]), available);
      assert.deepEqual(buttons.filter(match => match[2] === "true").map(match => match[1]), [view]);
      assert.match(html, /Kartendesign[\s\S]*Inseldesigns[\s\S]*Gebäude/);
      assert.ok(html.includes(`Inseldesigns · 0/${view === "detailed" || view === "simple" ? 4 : 2} freigeschaltet`));
      for (const label of ["Tageszeit in 3D", "Berliner Zeit", "Animationen in 3D", "Lebendige Insel", "Bewegtes Wasser", "Schiffe"]) {
        assert.equal(html.includes(label), view === "detailed" || view === "simple", `${view}: ${label}`);
      }
      assert.equal(html.includes('aria-label="Regen"'), view !== "battery");
      assert.doesNotMatch(html, /Gewitter|Sonnenstrahlen|Schneefall/);
      assert.equal(html.includes("Inselwetter"), view !== "battery");
    }
  }
});

test("island life and moving water have independent checked states", () => {
  for (const ambientEnabled of [false, true]) for (const waterEnabled of [false, true]) {
    const html = settings({ defaultMapTheme: "classic", ambient: { enabled: ambientEnabled }, water: { enabled: waterEnabled } });
    for (const [label, enabled] of [["Lebendige Insel", ambientEnabled], ["Bewegtes Wasser", waterEnabled]]) {
      const checkbox = html.match(new RegExp(`<input\\b[^>]*type="checkbox"[^>]*aria-label="${label}"[^>]*>`))?.[0];
      assert.ok(checkbox);
      assert.equal(checkbox.includes('checked=""'), enabled, `${label} reflects only its own preference.`);
    }
  }
});

test("the map design picker shows the lobby theme and offers both personal choices", () => {
  const html = settings();
  assert.match(html, /Standard der Runde · Winter/);
  assert.doesNotMatch(html, /Bewegtes Wasser/);
  assert.match(settings({ mapTheme: { override: "classic" } }), /Bewegtes Wasser/);
  const picker = html.match(/<select\b[^>]*>[\s\S]*?<\/select>/)?.[0];
  assert.match(picker, /<option value="" selected="">Automatisch<\/option>/);
  assert.match(picker, /<option value="classic">Klassisch<\/option>/);
  assert.match(picker, /<option value="winter">Winter<\/option>/);
  const personal = settings({ defaultMapTheme: "classic", mapTheme: { override: "winter" } });
  assert.doesNotMatch(personal, /Bewegtes Wasser/);
  assert.match(personal, /Standard der Runde · Klassisch/);
  assert.match(personal, /<option value="winter" selected="">Winter<\/option>/);
});

test("players and spectators can follow the lobby or choose their own 3D time next to the map design", () => {
  for (const me of [game.me, null]) {
    const html = renderToStaticMarkup(createElement(CatanGameUI, { game: { ...game, me }, local: false, busy: false, defaultTimeOfDay: "evening" }));
    assert.match(html, /Kartendesign[\s\S]*Tageszeit in 3D[\s\S]*Standard der Runde · Abends/);
    const picker = html.match(/<select\b[^>]*>[\s\S]*?<\/select>/g)[1];
    assert.match(picker, /<option value="" selected="">Automatisch<\/option>/);
    assert.match(picker, /<option value="auto">Nach Uhrzeit<\/option>/);
    assert.equal((picker.match(/>Automatisch</g) ?? []).length, 1);
    for (const time of ["auto", "morning", "noon", "evening", "night"]) assert.ok(picker.includes(`value="${time}"`));
    assert.doesNotMatch(html, /Berliner Zeit/);
  }
  const clock = settings({ defaultTimeOfDay: "evening", timeOfDay: { override: "auto" } });
  assert.match(clock, /<option value="auto" selected="">Nach Uhrzeit<\/option>/);
  assert.match(clock, /Berliner Zeit/);
});

test("the game renders with winter by default and accepts the lobby's classic theme", () => {
  const gameUI = (extra = {}) => renderToStaticMarkup(createElement(CatanGameUI, { game, send: async () => true, busy: false, local: true, ...extra }));
  assert.match(gameUI(), /data-catan-theme="winter"/);
  const classic = gameUI({ defaultMapTheme: "classic" });
  assert.doesNotMatch(classic, /data-catan-theme="winter"/);
  assert.match(classic, /Standard der Runde · Klassisch/);
});
