// Real local play, separate from the QA fixture. Run with the built app:
// node tests/catan-local-view-browser.mjs http://127.0.0.1:3018
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import manifest from "../dist/client/.vite/manifest.json" with { type: "json" };
import { legalSettlements, resourceCount } from "../lib/catan.ts";
import { selectView } from "./catan-settings-helpers.mjs";

const baseURL = process.argv[2] ?? "http://127.0.0.1:3000";
const names = ["Mara", "Noah", "Ines"];
const browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const errors = [], writes = [];
context.on("page", page => page.on("pageerror", error => errors.push(error.message)));
context.on("request", request => {
  if (new URL(request.url()).pathname === "/api/catan" && request.method() !== "GET") writes.push(request.method());
});
const page = await context.newPage();
const scenePath = "/" + manifest["components/catan/three/scene.ts"].file;
const threePath = "/" + Object.values(manifest).find(chunk => chunk.name === "three.module").file;
const downloads = [];
page.on("request", request => {
  const { pathname } = new URL(request.url());
  if (pathname.startsWith("/catan/ground/") || pathname === scenePath || pathname === threePath) downloads.push(pathname);
});
const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("gameson-catan-local-v1")));
const view = tab => tab.locator("[data-catan-view]");
const button = (tab, name) => tab.getByRole("button", { name, exact: true });
const nativeFullscreen = () => page.evaluate(() => document.fullscreenElement === document.documentElement);
const maximize = button(page, "Insel im Vollbild öffnen");
const minimize = button(page, "Vollbild der Insel schließen");
const patchNotes = tab => tab.getByRole("dialog", { name: "Neu in Catan" });
const patchDate = "21. Dezember 2026";
const patchKey = "gameson-catan-patch-notes-v2";

async function start(participants, replace = false) {
  await page.getByRole("button", { name: /^Ein Gerät für alle/ }).click();
  await expect(page.getByLabel(/^Name von Person/)).toHaveCount(2);
  for (const [i, name] of participants.entries()) {
    if (i >= 2) await page.getByRole("button", { name: /Person hinzufügen$/ }).click();
    await page.getByLabel(`Name von Person ${i + 1}`).fill(name);
  }
  if (participants.length === 3) {
    await button(page, "Vierte Person hinzufügen").click();
    await expect(button(page, "Partie starten")).toBeDisabled();
    await button(page, "Person 4 entfernen").click();
  }
  await button(page, "Partie starten").click();
  if (replace) await button(page, "Neue Partie starten").click();
  await expect(page).toHaveURL(new URL("/catan?local=1", baseURL).href);
}

async function locked(tab, name) {
  await expect(tab.locator(".catan-handoff h1 span")).toHaveText(name);
  await expect(button(tab, "Ich bin " + name)).toBeVisible();
  await expect(patchNotes(tab)).toHaveCount(0);
  // Hidden controls and accessible hand summaries must be unmounted as well.
  await expect(tab.locator(".catan-play, .catan-hand-bar, .catan-scene canvas, .catan-board, [aria-label^='Deine Rohstoffe']")).toHaveCount(0);
}

async function ready(tab, mode) {
  await expect(view(tab)).toHaveAttribute("data-catan-view", mode);
  await expect(view(tab)).toHaveAttribute("aria-busy", "false", { timeout: 20000 });
  if (mode === "map") await expect(tab.locator(".catan-scene canvas")).toHaveCount(0);
  else {
    await expect(tab.locator(".catan-board")).toHaveAttribute("data-catan-3d", "true");
    await expect(tab.locator(".catan-scene canvas")).toBeVisible();
  }
}

async function unlock(tab, name, mode) {
  await locked(tab, name);
  await button(tab, "Ich bin " + name).click();
  await ready(tab, mode);
}

async function place(target) {
  await target.press("Enter");
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await button(page, "Bauen bestätigen").click();
}

async function checkHand(player) {
  await expect(page.locator(".catan-status-player-name")).toHaveText(player.name);
  for (const [resource, count] of Object.entries(player.resources)) {
    await expect(page.locator(`.catan-hand-bar [data-catan-resource="${resource}"] b`)).toHaveText(String(count));
  }
  await expect(page.locator(".catan-hand-total b")).toHaveText(String(resourceCount(player.resources)));
}

try {
  await page.goto("/catan");
  await page.evaluate(date => localStorage.setItem("gameson-catan-patch-notes-v1", date), patchDate);
  await start(names);
  const initial = await saved();
  await locked(page, names[0]);
  await page.setViewportSize({ width: 320, height: 568 });
  await button(page, "Ich bin " + names[0]).click();
  const notes = patchNotes(page);
  const countdown = notes.getByRole("button", { name: /^Zur Kartenabstimmung in \d+ s$/ });
  const close = button(notes, "Patch-Notes schließen");
  await expect(notes).toContainText("Zug beenden");
  await expect(countdown).toBeDisabled();
  await expect(countdown).toBeInViewport({ ratio: 1 });
  await expect(close).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(notes).toBeVisible();
  await page.locator('[data-slot="dialog-overlay"]').click({ position: { x: 8, y: 8 } });
  await expect(notes).toBeVisible();
  assert.equal(await page.evaluate(key => localStorage.getItem(key), patchKey), null);

  // Reloading during the countdown must not acknowledge the notes.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const beforeUnlock = performance.now();
  await unlock(page, names[0], "detailed");
  await expect(countdown).toBeDisabled();
  await expect(close).toBeEnabled({ timeout: 30000 });
  assert.ok(performance.now() - beforeUnlock >= 20000, "Patch notes must stay locked for 20 seconds.");
  await button(notes, "Zur Kartenabstimmung").click();
  await expect(notes).toHaveCount(0);
  const acknowledged = await page.evaluate(key => localStorage.getItem(key), patchKey);
  assert.equal(acknowledged, patchDate);
  assert.ok(downloads.some(url => url.includes("/ground/")));
  assert.ok(downloads.includes(scenePath));
  assert.deepEqual(await saved(), initial, "Loading 3D must not write to the saved game.");
  await maximize.click();
  await expect.poll(nativeFullscreen).toBe(true);
  await button(page, "Akzeptieren").click();
  await locked(page, names[1]);
  assert.equal(await nativeFullscreen(), true, "The handoff must keep browser fullscreen.");
  await unlock(page, names[1], "detailed");
  await expect(minimize).toBeVisible();
  assert.equal(await nativeFullscreen(), true);
  await minimize.click();
  await expect.poll(nativeFullscreen).toBe(false);
  await expect(patchNotes(page)).toHaveCount(0);
  await selectView(page, "simple");
  await ready(page, "simple");
  await button(page, "Akzeptieren").click();
  await unlock(page, names[2], "simple");
  await expect(maximize).toBeVisible();
  await button(page, "Akzeptieren").click();

  // The random first builder can also be the last voter. During the snake
  // draft the third player builds twice before handing over the device.
  let actor = names[2];
  for (let turn = 0; turn <= names.length; turn++) {
    const game = await saved();
    assert.equal(game.phase, "setup_settlement");
    assert.equal(game.setupIndex, turn);
    const player = game.players[game.currentPlayer];
    if (actor !== player.name) await unlock(page, player.name, "simple");
    await ready(page, "simple");
    await checkHand(player);
    actor = player.name;
    const vertex = legalSettlements(game, player.id, true).find(id => game.board.vertices[id].hexes.length === 3);
    assert.notEqual(vertex, undefined);
    await place(button(page, `Siedlung auf Kreuzung ${vertex + 1} bauen`));
    await expect(page.locator("[data-catan-building-target]")).toHaveCount(turn + 1);
    if (turn < names.length) await place(page.getByRole("button", { name: /^Straße auf Weg/ }).first());
  }

  // This hand now contains real resources. Exercise both manual locking and
  // an unprompted page reload while the hand is visible.
  const privateGame = await saved();
  const owner = privateGame.players[privateGame.currentPlayer];
  assert.ok(resourceCount(owner.resources) > 0);
  await checkHand(owner);
  await maximize.click();
  await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await button(page, "Handkarten verdecken").click();
  await locked(page, actor);
  assert.equal(await nativeFullscreen(), true);
  await unlock(page, actor, "simple");
  await expect(minimize).toBeVisible();
  await checkHand(owner);
  await minimize.click();
  await page.reload();
  await unlock(page, actor, "simple");
  await checkHand(owner);
  assert.deepEqual(await saved(), privateGame);
  await place(page.getByRole("button", { name: /^Straße auf Weg/ }).first());
  const next = await saved();
  const recipient = next.players[next.currentPlayer];
  assert.notEqual(recipient.name, actor);
  assert.equal(resourceCount(recipient.resources), 0);
  await locked(page, recipient.name);
  await page.getByRole("link", { name: "Zur Spielauswahl" }).click();
  await button(page, "Lokale Partie fortsetzen").click();
  await unlock(page, recipient.name, "simple");
  await checkHand(recipient);
  assert.deepEqual(await saved(), next);

  // A second tab shares this client's preference, including subsequent changes.
  const separate = await context.newPage();
  await separate.goto("/catan?local=1");
  await unlock(separate, recipient.name, "simple");
  await selectView(separate, "map");
  await ready(page, "map");
  await separate.close();
  await page.goto("/catan?menu=1");
  await start(names.slice(0, 2), true);
  assert.notEqual((await saved()).id, initial.id);
  assert.equal((await saved()).players.length, 2);
  await unlock(page, names[0], "map");
  await expect(patchNotes(page)).toHaveCount(0);
  // A missing model bundle must not prevent a local map vote. Block service
  // workers here so a prior offline cache cannot hide the simulated failure.
  const missing = await browser.newPage({ baseURL, serviceWorkers:"block" });
  const data = await saved();
  await missing.addInitScript(({ game, key, date }) => {
    localStorage.setItem("gameson-catan-local-v1", JSON.stringify(game));
    localStorage.setItem(key, date);
  }, { game: data, key: patchKey, date: acknowledged });
  await missing.route(scenePath, route => route.abort());
  await missing.goto("/catan?local=1");
  await locked(missing, names[0]);
  await button(missing, "Ich bin " + names[0]).click();
  await expect(missing.getByText(/3D ist gerade nicht verfügbar/)).toBeVisible({timeout:15000});
  await expect(patchNotes(missing)).toHaveCount(0);
  await ready(missing, "map");
  await expect(button(missing, "Akzeptieren")).toBeEnabled();
  await missing.close();

  // The client's 2D choice survives the split vote, handoff and reload.
  await ready(page, "map");
  assert.deepEqual(await saved(), data, "Changing the view must not write to the saved game.");
  // The maximized layout also survives handoffs without the native fullscreen API.
  await page.evaluate(() => Object.defineProperty(document, "fullscreenEnabled", { value: false }));
  await maximize.click();
  assert.equal(await nativeFullscreen(), false);
  await button(page, "Akzeptieren").click();
  await unlock(page, names[1], "map");
  await expect(minimize).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(maximize).toBeVisible();
  await button(page, "Ablehnen").click();
  await locked(page, names[0]);
  downloads.length = 0;
  await page.reload();
  await unlock(page, names[0], "map");
  assert.deepEqual(downloads, [], "Restoring 2D must not fetch the 3D bundle or any ground images.");
  await button(page, "Akzeptieren").click();
  assert.equal((await saved()).phase, "setup_settlement");
  assert.deepEqual(writes, [], "Local players must never submit online game actions.");
  assert.deepEqual(errors, [], "Browser errors");
  console.log("Local 3D vote, construction handoffs, private hand, reload, resume, separate tab and fresh match passed.");
} finally {
  await browser.close();
}
