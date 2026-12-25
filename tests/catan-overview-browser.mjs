// Run against `node tests/catan-ux-preview.mjs` after building the application.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { openSettings, selectView, settingsPanel } from "./catan-settings-helpers.mjs";

const baseURL = new URL("?initialView=map", process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002").href;
const output = new URL("../.wrangler/catan-overview/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const sizes = [[320, 568], [390, 844], [1440, 1000]];
const overview = (page) => page.locator('[data-catan-menu-panel="uebersicht"]');
const viewButton = (page) => page.locator("[data-catan-view]");
const centerMap = (page) => page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren", exact: true });
const mapDesign = (page) => settingsPanel(page).getByRole("combobox", { name: "Kartendesign", exact: true });
const lobbyMapDesign = (page) => page.getByLabel("Kartendesign der Lobby", { exact: true });
const winterPlay = (page) => page.locator('.catan-play[data-catan-theme="winter"]');
const terrainAtlas = (page) => page.locator('.catan-board image[id$="-terrain-atlas"]');
const frozenSeaImage = "sea-ice-v1.jpg";
const seaBackdrop = (page) => page.locator(".catan-world-sea");
const mapCanvas = (page) => page.locator('.catan-board-viewport[data-renderer="webgl"] canvas.catan-map-canvas');

function observeMap() {
  const gl = WebGL2RenderingContext.prototype;
  const { drawArrays, bindFramebuffer, texImage2D, uniform4f } = gl;
  const offscreen = new WeakSet();
  const overlay = new WeakSet();
  window.qaSceneDraws = window.qaMapDraws = window.qaWaterDraws = window.qaSnowDraws = 0;
  window.qaArtwork = {};
  gl.bindFramebuffer = function (target, buffer) {
    if (target !== this.READ_FRAMEBUFFER) {
      if (buffer) offscreen.add(this);
      else offscreen.delete(this);
    }
    return bindFramebuffer.call(this, target, buffer);
  };
  gl.texImage2D = function (...args) {
    const image = args.at(-1);
    if (this.canvas.classList.contains("catan-map-canvas") && image instanceof HTMLImageElement) {
      const path = new URL(image.src).pathname;
      const key = path.match(/^\/catan\/(sea|terrain|pasture)-/)?.[1];
      if (key) window.qaArtwork[key] = path;
    }
    return texImage2D.apply(this, args);
  };
  gl.uniform4f = function (location, x, y, z, w) {
    // Detect a return of the old screen-space snowfall pass on the winter map.
    if (x > 0 && y < 0 && z === -1 && w === 1) overlay.add(this);
    else overlay.delete(this);
    return uniform4f.call(this, location, x, y, z, w);
  };
  gl.drawArrays = function (...args) {
    if (this.canvas.parentElement?.classList.contains("catan-scene")) window.qaSceneDraws++;
    // Both sea and island share a context. Only the wave pass paints offscreen.
    if (this.canvas.classList.contains("catan-map-canvas")) {
      if (offscreen.has(this)) window.qaWaterDraws++;
      else {
        window.qaMapDraws++;
        if (overlay.has(this)) window.qaSnowDraws++;
      }
    }
    return drawArrays.apply(this, args);
  };
}

async function assertWinterMap(page) {
  await expect(mapCanvas(page)).toHaveCSS("pointer-events", "none");
  const before = await page.evaluate(() => window.qaMapDraws);
  await expect.poll(() => page.evaluate(() => window.qaMapDraws)).toBeGreaterThan(before);
  assert.equal(await page.evaluate(() => window.qaSnowDraws), 0);
  await expect(page.locator(".catan-winter-snow")).toHaveCount(0);
}

async function assertMapPaused(page, message) {
  await expect(mapCanvas(page)).toBeVisible();
  await page.waitForTimeout(200);
  const draws = () => page.evaluate(() => [window.qaMapDraws, window.qaWaterDraws, window.qaSnowDraws]);
  const before = await draws();
  await page.waitForTimeout(250);
  assert.deepEqual(await draws(), before, message);
}

function forceSvg() {
  const original = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    return type === "webgl2" ? null : original.call(this, type, options);
  };
}

async function assertFrozenSea(page) {
  const sea = seaBackdrop(page);
  await expect(sea).toBeVisible();
  await expect(sea).toHaveAttribute("data-catan-frozen", "true");
  await expect(sea).toHaveCSS("background-image", /\/sea-ice-v1\.jpg/);
  await expect(sea).toHaveCSS("pointer-events", "none");
}
async function qa(page, change) {
  const controls = page.locator(".qa-controls");
  if (!await controls.evaluate((element) => element.open)) await controls.locator("summary").click();
  await change();
  await controls.evaluate((element) => { element.open = false; });
}
async function openOverview(page) {
  await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await expect(overview(page)).toBeVisible();
}
async function assertView(page, mode, ambient, water) {
  const control = viewButton(page);
  const board = page.locator(".catan-board");
  await expect(control).toHaveAttribute("data-catan-view", mode);
  await expect(control).toHaveAttribute("aria-busy", "false", { timeout: 20000 });
  if (mode === "detailed" || mode === "simple") {
    await expect(board).toHaveAttribute("data-catan-3d", "true");
    await expect(page.locator(".catan-scene canvas")).toBeVisible();
    await expect(board).toHaveAttribute("data-catan-atmosphere-active", String(ambient));
  } else {
    await expect(board).not.toHaveAttribute("data-catan-3d", "true");
    await expect(page.locator(".catan-scene canvas")).toHaveCount(0);
    await expect(mapCanvas(page)).toBeVisible({ timeout: 20000 });
    await expect.poll(() => page.evaluate(() => window.qaMapDraws)).toBeGreaterThan(0);
    const winter = await winterPlay(page).count();
    await expect.poll(() => page.evaluate(() => window.qaArtwork)).toEqual(winter
      ? { sea: "/catan/sea-ice-v1.jpg", terrain: "/catan/terrain-atlas-winter-v1.jpg", pasture: "/catan/pasture-winter-v1.jpg" }
      : { sea: "/catan/sea-v4.jpg", terrain: "/catan/terrain-atlas-v4.jpg", pasture: "/catan/pasture-v2.png" });
  }
  await expect(board).toHaveAttribute("data-catan-ambient-active", String(ambient));
  await expect(board).toHaveAttribute("data-catan-water-enabled", String(water));
}
async function assertViewPlacement(page) {
  const gear = viewButton(page);
  await expect(gear).toHaveAccessibleName("Einstellungen öffnen");
  await expect(gear).toHaveAttribute("aria-haspopup", "dialog");
  const center = centerMap(page);
  await expect(gear).toBeInViewport({ ratio: 1 });
  await expect(center).toBeInViewport({ ratio: 1 });
  const [gearBox, centerBox, toolbarBox] = await Promise.all([
    gear.boundingBox(), center.boundingBox(), page.locator(".catan-island-toolbar").boundingBox(),
  ]);
  assert.ok(gearBox && centerBox && toolbarBox, "Both map controls fit in the visible toolbar.");
  assert.ok(gearBox.y + gearBox.height <= centerBox.y, "The settings button sits above the center button.");
  assert.ok(Math.abs(gearBox.x - centerBox.x) < 1, "The two buttons share a column.");
  assert.ok(gearBox.x >= toolbarBox.x && gearBox.x - toolbarBox.x <= 12, "The column sits at the left edge of the map toolbar.");
}
async function assertStatColumns(page, width, snapshotName) {
  const panel = overview(page);
  const players = panel.getByRole("heading", { name: "Spieler", exact: true });
  const history = panel.getByRole("heading", { name: "Verlauf und Regeln", exact: true });
  await expect(players).toBeVisible();
  await expect(history).toBeAttached();
  await expect(panel.locator("select, input[type=checkbox], [data-catan-view-option]")).toHaveCount(0);
  const cards = panel.locator(".catan-player-card");
  await expect(cards).toHaveCount(4);
  await expect(page.locator(".catan-status-bar")).not.toContainText(/Online|Offline|Abbruch|Bot|2\/4/);
  await expect(cards.locator("summary .catan-seat-presence")).toHaveText(["Online", "Offline", "Offline", "Online"]);
  await expect(cards.nth(1).locator("summary .catan-seat-bot")).toHaveText("Bot");
  assert.equal(await cards.evaluateAll((nodes) => nodes.some((node) => node.open)), false, "Additional player details begin collapsed.");
  for (const [kind, counts] of [["resources", [25, 5, 14, 9]], ["knights", [10, 3, 12, 1]], ["road", [12, 3, 10, 1]]]) {
    const stats = cards.locator(`[data-catan-stat="${kind}"]`);
    await expect(stats).toHaveCount(4);
    assert.deepEqual(await stats.locator("[data-catan-stat-value]").allTextContents(), counts.map(String));
    const boxes = await stats.evaluateAll((nodes) => nodes.map((node) => {
      const icon = node.querySelector("svg").getBoundingClientRect();
      const number = node.querySelector("[data-catan-stat-value]").getBoundingClientRect();
      const style = getComputedStyle(node.querySelector("[data-catan-stat-value]"));
      return { iconX: icon.x, iconRight: icon.right, valueX: number.x, valueRight: number.right, width: number.width, fontSize: parseFloat(style.fontSize) };
    }));
    for (const box of boxes) {
      assert.ok(Math.abs(box.iconX - boxes[0].iconX) < 1, `${kind} icons have a shared column at ${width}px.`);
      assert.ok(Math.abs(box.valueX - boxes[0].valueX) < 1, `${kind} numbers have a shared column at ${width}px.`);
      assert.ok(Math.abs(box.valueRight - boxes[0].valueRight) < 1, `${kind} numbers reserve the same width at ${width}px.`);
      assert.ok(box.valueX - box.iconRight >= 3, `${kind} symbols and counts have a visible gap.`);
      assert.ok(box.width >= box.fontSize, `${kind} numbers reserve room for two digits.`);
    }
  }
  const clipping = await panel.evaluate((element) => {
    const body = element.querySelector(".catan-screen-body");
    const screen = element.querySelector(".catan-screen");
    const summaries = [...element.querySelectorAll(".catan-player-card summary")];
    return { body: body.scrollWidth - body.clientWidth, bodyHeight: body.clientHeight, screenScrolls: getComputedStyle(screen).overflowY === "auto", summaries: summaries.map((summary) => summary.scrollWidth - summary.clientWidth) };
  });
  assert.ok(clipping.body <= 1 && clipping.summaries.every((overflow) => overflow <= 1), `Names and double digit stats fit without horizontal overflow at ${width}px.`);
  assert.ok(clipping.bodyHeight >= 44 || clipping.screenScrolls, `The player list has usable visible height or the whole menu scrolls at ${width}px (${clipping.bodyHeight}px body).`);
  const firstStats = panel.locator(".catan-player-stats").first();
  await firstStats.scrollIntoViewIfNeeded();
  assert.ok(await firstStats.evaluate((element) => {
    const number = element.querySelector('[data-catan-stat="road"] [data-catan-stat-value]');
    const range = document.createRange(); range.selectNodeContents(number);
    const box = range.getBoundingClientRect();
    const target = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return element.closest(".catan-player-card").contains(target);
  }), `Stats can actually be seen inside the menu clipping area at ${width}px.`);
  await page.screenshot({ path: `${output}${snapshotName}-stats.png` });
  const groups = await panel.locator(".catan-overview-section").all();
  assert.equal(groups.length, 2);
  for (const name of ["Spielverlauf", "Deine Meldungen", "Spielregeln & Baukosten"]) await expect(groups[1].getByRole("button", { name: name === "Deine Meldungen" ? /^Deine Meldungen/ : name, exact: true })).toBeAttached();
}

async function assertPresenceUpdates(page) {
  const panel = overview(page);
  const roster = panel.locator(".catan-player-card summary .catan-seat-presence");
  const toggle = label => page.getByLabel(label, { exact: true }).evaluate(input => input.click());
  await toggle("Spieler zurück");
  await expect(roster).toHaveText(["Online", "Online", "Offline", "Online"]);
  await expect(panel.locator(".catan-seat-bot")).toHaveCount(0);
  await toggle("Verbindung unterbrochen");
  await expect(roster).toHaveText(["Offline", "Unbekannt", "Unbekannt", "Unbekannt"]);
  const match = panel.locator(".catan-online-details");
  await match.locator("summary").click();
  const vote = match.getByRole("button", { name: "Für Abbruch stimmen" });
  await expect(vote).toBeDisabled();
  await toggle("Verbindung unterbrochen");
  await toggle("Spieler zurück");
  await expect(roster).toHaveText(["Online", "Offline", "Offline", "Online"]);
  await expect(match.getByRole("timer")).toHaveText(/\d+:\d\d/);
  await vote.click();
  await expect(match.locator("summary")).toContainText("1 von 3 Stimmen für den Abbruch");
  await expect(page.locator('[data-catan-menu-trigger="uebersicht"]')).toHaveAccessibleName(/Spielabbruch/);
  await match.getByRole("button", { name: "Stimme zurückziehen" }).click();
  await expect(vote).toBeEnabled();
  await match.locator("summary").click();
}

async function assertSettings(page, mode, theme) {
  const panel = settingsPanel(page);
  const threeD = mode === "detailed" || mode === "simple";
  const local = await page.getByLabel("Lokales Spiel", { exact: true }).isChecked();
  await expect(panel.locator('[data-catan-view-option][aria-pressed="true"]')).toHaveAttribute("data-catan-view-option", mode);
  await expect(mapDesign(page)).toBeVisible();
  await expect(panel.getByRole("checkbox", { name: "Zugende absichern" })).toBeVisible();
  await expect(panel.getByRole("group", { name: "Gebäude", exact: true })).toBeVisible();
  await expect(panel.getByRole("group", { name: "Schiffe" })).toHaveCount(threeD ? 1 : 0);
  for (const [name, shown] of [
    ["Tageszeit in 3D", threeD],
    ["Lebendige Insel", threeD],
    ["Bewegtes Wasser", threeD && theme !== "winter"],
    ["Reaktionen anderer Spieler", !local],
    ["Regen", mode !== "battery"],
  ]) {
    const option = panel.getByLabel(name, { exact: true });
    if (shown) await expect(option).toBeVisible();
    else await expect(option).toHaveCount(0);
  }
}

async function changeViewInSettings(page, mode, theme) {
  await settingsPanel(page).locator(`[data-catan-view-option="${mode}"]`).click();
  await assertSettings(page, mode, theme);
}

async function assertSettingsLayout(page, width, snapshotName, overviewWidth) {
  const panel = await openSettings(page);
  await expect(panel.locator("[data-catan-view-option]")).toHaveCount(4);
  await assertSettings(page, "map", "winter");
  await expect(panel).toHaveCSS("width", overviewWidth);
  const overflow = await panel.locator(".catan-screen-body").evaluate((body) => body.scrollWidth - body.clientWidth);
  assert.ok(overflow <= 1, `Settings fit without horizontal overflow at ${width}px.`);
  await page.screenshot({ path: `${output}${snapshotName}-settings.png` });
  await mapDesign(page).selectOption("classic");
  await changeViewInSettings(page, "simple", "classic");
  await panel.getByLabel("Bewegtes Wasser", { exact: true }).scrollIntoViewIfNeeded();
  await expect(panel.getByLabel("Bewegtes Wasser", { exact: true })).toBeVisible();
  assert.ok(await panel.getByLabel("Bewegtes Wasser", { exact: true }).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
  }), `The water checkbox can actually be reached inside the menu at ${width}px.`);
  await changeViewInSettings(page, "map", "classic");
  await mapDesign(page).selectOption("");
  await mapDesign(page).scrollIntoViewIfNeeded();
  await expect(mapDesign(page)).toBeInViewport({ ratio: 1 });
  await panel.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await expect(viewButton(page)).toBeFocused();
}

async function preferences(page) {
  const panel = settingsPanel(page);
  const island = panel.getByLabel("Lebendige Insel", { exact: true });
  const water = panel.getByLabel("Bewegtes Wasser", { exact: true });
  const closeMenu = panel.getByRole("button", { name: "Menü schließen", exact: true });
  const control = viewButton(page);
  const board = page.locator(".catan-board");
  const stored = () => page.evaluate(() => [localStorage.getItem("catan-ambient-enabled"), localStorage.getItem("catan-water-enabled")]);
  const sceneDraws = () => page.evaluate(() => window.qaSceneDraws);
  const assertIdle = async () => {
    await expect.poll(sceneDraws).toBeGreaterThan(0);
    await page.waitForTimeout(200);
    const draws = await sceneDraws();
    await page.waitForTimeout(350);
    assert.equal(await sceneDraws(), draws, "The static 3D board must stop drawing between interactions.");
  };
  await mapDesign(page).selectOption("classic");
  await changeViewInSettings(page, "detailed", "classic");
  await island.scrollIntoViewIfNeeded();
  await expect(island).toBeChecked();
  await expect(water).toBeChecked();
  await island.uncheck();
  await expect(water).toBeChecked();
  await changeViewInSettings(page, "map", "classic");
  await closeMenu.click();
  await assertView(page, "map", true, true);
  const preferred = await stored();
  await selectView(page, "battery");
  await assertView(page, "battery", false, false);
  await assertViewPlacement(page);
  await expect(page.locator(".catan-sea-surface")).toHaveCount(0);
  const seaBackground = () => page.locator(".catan-world-sea").evaluate((element) => {
    const { backgroundPosition, backgroundSize } = getComputedStyle(element);
    return { backgroundPosition, backgroundSize };
  });
  const staticSea = await seaBackground();
  await page.getByRole("group", { name: "Catan-Kartensteuerung", exact: true }).press("+");
  await expect(board).not.toHaveAttribute("data-zoom", "1");
  assert.deepEqual(await seaBackground(), staticSea, "Zoom leaves the sea background centered and still while saving battery.");
  await centerMap(page).click();
  await expect(board).toHaveAttribute("data-zoom", "1");
  await assertMapPaused(page, "Battery mode stops both water and board draws.");
  assert.deepEqual(await stored(), preferred, "Switching to battery mode preserves both 3D preferences.");
  await openSettings(page);
  await assertSettings(page, "battery", "classic");
  await changeViewInSettings(page, "simple", "classic");
  await expect(island).not.toBeChecked();
  await expect(water).toBeChecked();
  await water.uncheck();
  await changeViewInSettings(page, "battery", "classic");
  await closeMenu.click();
  assert.deepEqual(await stored(), ["false", "false"]);
  // Both a local handoff and a new game retain the manual mode.
  await qa(page, async () => {
    await page.getByLabel("Lokales Spiel", { exact: true }).check();
    await page.getByLabel("Perspektive").selectOption("qa-1");
  });
  await assertView(page, "battery", false, false);
  await page.reload();
  await assertView(page, "battery", false, false);
  await selectView(page, "map");
  await assertView(page, "map", true, true);
  await expect.poll(() => page.evaluate(() => window.qaWaterDraws)).toBeGreaterThan(0);
  await control.press("Enter");
  await expect(panel).toBeFocused();
  await assertSettings(page, "map", "classic");
  await panel.locator('[data-catan-view-option="battery"]').press("Enter");
  await assertSettings(page, "battery", "classic");
  await page.keyboard.press("Escape");
  await expect(control).toBeFocused();
  await assertView(page, "battery", false, false);
  await selectView(page, "detailed");
  await assertView(page, "detailed", false, false);
  await assertIdle();
  await openSettings(page);
  await island.scrollIntoViewIfNeeded();
  await expect(island).not.toBeChecked();
  await expect(water).not.toBeChecked();
  await water.check();
  await closeMenu.click();
  await assertView(page, "detailed", false, true);
  // Only the water is moving. It must pause and resume with the device's
  // motion preference without changing the saved water setting.
  await expect.poll(sceneDraws).toBeGreaterThan(await sceneDraws());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await assertIdle();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(sceneDraws).toBeGreaterThan(await sceneDraws());
  assert.deepEqual(await stored(), ["false", "true"]);
  await openSettings(page);
  await island.check();
  await closeMenu.click();
  await assertView(page, "detailed", true, true);
  await openSettings(page);
  await water.uncheck();
  await expect(water).not.toBeChecked();
  await closeMenu.click();
  await assertView(page, "detailed", true, false);
  await selectView(page, "simple");
  await assertView(page, "simple", true, false);
  await openSettings(page);
  await water.check();
  await closeMenu.click();
  await assertView(page, "simple", true, true);
  await openSettings(page);
  await water.uncheck();
  await island.uncheck();
  await closeMenu.click();
  await assertView(page, "simple", false, false);
  await assertIdle();
  await openSettings(page);
  await water.check();
  await closeMenu.click();
  await assertView(page, "simple", false, true);
  assert.deepEqual(await stored(), ["false", "true"]);
  const resumed = await page.evaluate(() => window.qaWaterDraws);
  await selectView(page, "map");
  await assertView(page, "map", true, true);
  await expect.poll(() => page.evaluate(() => window.qaWaterDraws)).toBeGreaterThan(resumed);
  await openSettings(page);
  await assertSettings(page, "map", "classic");
  await changeViewInSettings(page, "simple", "classic");
  await expect(island).not.toBeChecked();
  await expect(water).toBeChecked();
  await island.check();
  assert.deepEqual(await stored(), ["true", "true"]);
  await changeViewInSettings(page, "map", "classic");
  await page.reload();
  await assertView(page, "map", true, true);
  await openSettings(page);
  await assertSettings(page, "map", "classic");
  await changeViewInSettings(page, "simple", "classic");
  await expect(island).toBeChecked();
  await expect(water).toBeChecked();
  await changeViewInSettings(page, "map", "classic");
  await expect(mapDesign(page)).toHaveValue("classic");
  await mapDesign(page).selectOption("");
}

async function resetPreferences() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(navigator, "vibrate", { value: () => true }));
  // Leave initialView unset so the fixture cannot overwrite the reset on reload.
  await page.goto(new URL("?defaultMapTheme=winter&defaultTimeOfDay=morning", baseURL).href);
  const retained = { "gameson-catan-local-v1": "saved", "gameson-catan-session-v1": "session", "other-game": "keep" };
  await page.evaluate((items) => { Object.assign(localStorage, items); }, retained);
  const sound = page.locator(".catan-sound-toggle");
  await sound.click();
  await expect(sound).toHaveAttribute("aria-pressed", "false");
  const panel = await openSettings(page);
  await assertSettings(page, "detailed", "winter");
  const time = panel.getByRole("combobox", { name: "Tageszeit in 3D" });
  // Keep the automatically earned harbor design alongside unrelated data.
  const earned = await page.evaluate(() => localStorage.getItem("catan-island-designs"));
  if (earned) retained["catan-island-designs"] = earned;
  const toggles = [["Regen", true], ["Lebendige Insel", true], ["Zugende absichern", false], ["Vibration", false], ["Reaktionen anderer Spieler", true]];
  const checkbox = (name) => panel.getByRole("checkbox", { name, exact: true });
  await mapDesign(page).selectOption("classic");
  await assertSettings(page, "detailed", "classic");
  await time.selectOption("night");
  await checkbox("Bewegtes Wasser").uncheck();
  for (const [name, checked] of toggles) await checkbox(name).setChecked(!checked);
  await changeViewInSettings(page, "battery", "classic");
  const assertDefaults = async () => {
    await expect(viewButton(page)).toHaveAttribute("data-catan-view", "detailed");
    await assertSettings(page, "detailed", "winter");
    await expect(sound).toHaveAttribute("aria-pressed", "true");
    await expect(mapDesign(page)).toHaveValue("");
    await expect(time).toHaveValue("");
    await expect(winterPlay(page)).toHaveCount(1);
    for (const [name, checked] of toggles) await expect(checkbox(name)).toBeChecked({ checked });
    assert.deepEqual(await page.evaluate(() => ({ ...localStorage })), retained);
  };
  await panel.getByRole("button", { name: "Auf Standard zurücksetzen", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText(/zurückgesetzt/i);
  await assertDefaults();
  await page.reload();
  await openSettings(page);
  await assertDefaults();
  await mapDesign(page).selectOption("classic");
  await expect(checkbox("Bewegtes Wasser")).toBeChecked();
  await page.close();
}

async function winterAppearance(page, width, height) {
  const panel = settingsPanel(page);
  const snow = page.locator(".catan-winter-snow");
  const closeMenu = panel.getByRole("button", { name: "Menü schließen", exact: true });
  const paint = () => Promise.all([page.locator(".catan-status-bar"), overview(page), panel, page.locator(".catan-nav")].map((target) => target.evaluate((element) => {
    const { backgroundColor, backgroundImage, color } = getComputedStyle(element);
    return [backgroundColor, backgroundImage, color];
  })));
  await expect(mapDesign(page)).toHaveValue("");
  assert.deepEqual(await mapDesign(page).locator("option").allTextContents(), ["Automatisch", "Klassisch", "Winter"]);
  await expect(winterPlay(page)).toHaveCount(1);
  await assertFrozenSea(page);
  await mapDesign(page).selectOption("classic");
  await expect(winterPlay(page)).toHaveCount(0);
  await expect(seaBackdrop(page)).toHaveCSS("background-image", /\/sea-v4\.jpg/);
  const standardPaint = await paint();
  await mapDesign(page).selectOption("");
  await expect(winterPlay(page)).toHaveCount(1);
  await assertFrozenSea(page);
  const winterPaint = await paint();
  for (const [index, label] of ["status bar", "overview menu", "settings menu", "navigation"].entries()) {
    assert.notDeepEqual(winterPaint[index], standardPaint[index], `Winter changes the ${label} palette.`);
  }
  await expect(snow).toHaveCount(0);
  await closeMenu.click();
  await assertView(page, "map", true, false);
  await assertWinterMap(page);
  await page.screenshot({ path: `${output}winter-${width}x${height}.png` });

  if (width === 1440) {
    const [map, water] = await page.evaluate(() => [window.qaMapDraws, window.qaWaterDraws]);
    await expect.poll(() => page.evaluate(() => window.qaMapDraws)).toBeGreaterThan(map);
    assert.equal(await page.evaluate(() => window.qaWaterDraws), water, "Winter scenery moves while the sea stays still.");
    await page.screenshot({ path: `${output}winter-${width}x${height}-chimney.png` });
  }
  await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await qa(page, () => page.getByLabel("Text 200%", { exact: true }).check());
  await openSettings(page);
  await expect(mapDesign(page)).toHaveValue("");
  await mapDesign(page).scrollIntoViewIfNeeded();
  await expect(mapDesign(page)).toBeInViewport({ ratio: 1 });
  await assertMapPaused(page, "Opening the menu pauses the winter map.");
  await closeMenu.click();
  await expect(winterPlay(page)).toHaveClass(/is-board-expanded/);
  await assertFrozenSea(page);
  await assertWinterMap(page);
  await expect(page.locator(".catan-hand-strip")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${output}winter-${width}x${height}-expanded-text200.png` });
}

async function winterInteractions(page) {
  const panel = settingsPanel(page);
  const board = page.locator(".catan-board");
  const snow = page.locator(".catan-winter-snow");
  const viewport = page.locator(".catan-board-viewport");
  const closeMenu = panel.getByRole("button", { name: "Menü schließen", exact: true });
  await qa(page, () => page.getByLabel("Text 200%", { exact: true }).uncheck());
  await page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true }).click();
  await assertFrozenSea(page);
  await expect(board).toHaveAttribute("data-catan-water-enabled", "false");
  await expect(mapCanvas(page)).toBeVisible();
  const frozenDraws = await page.evaluate(() => window.qaWaterDraws);
  await assertWinterMap(page);
  const point = await viewport.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const x = box.left + box.width * .5;
    const y = box.top + box.height * .4;
    return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  });
  assert.ok(point, "The winter overlay allows a pointer to reach the map.");
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, -180);
  await expect(board).not.toHaveAttribute("data-zoom", "1");
  await expect(viewport).toHaveAttribute("data-interacting", "false");
  const zoomedBox = await board.getAttribute("viewBox");
  await page.mouse.down();
  await page.mouse.move(point.x + 72, point.y + 28, { steps: 5 });
  await page.mouse.up();
  await expect(board).not.toHaveAttribute("viewBox", zoomedBox);
  const camera = await board.getAttribute("viewBox");
  const sequence = await winterPlay(page).getAttribute("data-catan-sequence");
  assert.ok(camera && sequence);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.qaWaterDraws), frozenDraws, "Frozen water performs no wave draws during camera movement or idle.");
  assert.equal(await page.evaluate(() => localStorage.getItem("catan-water-enabled")), "true", "The ice leaves the preferred water animation setting in storage.");

  await selectView(page, "battery");
  await assertView(page, "battery", false, false);
  await expect(snow).toHaveCount(0);
  await assertFrozenSea(page);
  await selectView(page, "detailed");
  await assertView(page, "detailed", true, false);
  await expect(snow).toHaveCount(0);
  await openSettings(page);
  await assertSettings(page, "detailed", "winter");
  const livingIsland = panel.getByRole("checkbox", { name: "Lebendige Insel", exact: true });
  await livingIsland.uncheck();
  assert.equal(await page.evaluate(() => localStorage.getItem("catan-water-enabled")), "true");
  await closeMenu.click();
  await assertView(page, "detailed", false, false);
  await expect(snow).toHaveCount(0);
  await selectView(page, "simple");
  await assertView(page, "simple", false, false);
  await expect(snow).toHaveCount(0);
  await openSettings(page);
  await assertSettings(page, "simple", "winter");
  await livingIsland.check();
  await closeMenu.click();
  await assertView(page, "simple", true, false);
  await expect(snow).toHaveCount(0);
  await selectView(page, "map");
  await assertView(page, "map", true, false);
  await assertFrozenSea(page);
  await assertWinterMap(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await assertFrozenSea(page);
  await expect(snow).toHaveCount(0);
  await assertMapPaused(page, "Reduced motion also pauses winter scenery.");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await assertWinterMap(page);

  const secondTab = await page.context().newPage();
  try {
    await secondTab.goto(baseURL);
    await expect(winterPlay(secondTab)).toHaveCount(1);
    await qa(secondTab, async () => {
      await secondTab.getByLabel("Lokales Spiel", { exact: true }).check();
      await secondTab.getByLabel("Prüfsituation").selectOption("map-vote");
    });
    await expect(winterPlay(secondTab)).toHaveClass(/is-map-vote/);
    await expect(mapCanvas(secondTab)).toBeVisible();
    await assertFrozenSea(secondTab);
    await qa(secondTab, () => lobbyMapDesign(secondTab).selectOption("classic"));
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await expect(winterPlay(page)).toHaveCount(1);
    await openSettings(secondTab);
    await expect(mapDesign(secondTab)).toHaveValue("");
    // Both tabs share view and animation preferences, but have different lobby themes.
    await changeViewInSettings(secondTab, "simple", "classic");
    const otherIsland = settingsPanel(secondTab).getByLabel("Lebendige Insel", { exact: true });
    const otherWater = settingsPanel(secondTab).getByLabel("Bewegtes Wasser", { exact: true });
    await otherIsland.uncheck();
    await otherWater.uncheck();
    await openSettings(page);
    await assertSettings(page, "simple", "winter");
    await expect(livingIsland).not.toBeChecked();
    await mapDesign(secondTab).selectOption("classic");
    await expect(panel.getByLabel("Bewegtes Wasser", { exact: true })).not.toBeChecked();
    await mapDesign(secondTab).selectOption("");
    await changeViewInSettings(secondTab, "map", "classic");
    await assertSettings(page, "map", "winter");
    await closeMenu.click();
    await assertView(page, "map", true, false);
    await assertWinterMap(page);
    await changeViewInSettings(secondTab, "simple", "classic");
    await otherIsland.check();
    await otherWater.check();
    await changeViewInSettings(secondTab, "map", "classic");
    await mapDesign(secondTab).selectOption("winter");
    await assertFrozenSea(secondTab);
    await mapDesign(secondTab).selectOption("");
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await assertFrozenSea(page);
    await qa(secondTab, () => lobbyMapDesign(secondTab).selectOption("winter"));
    await assertFrozenSea(secondTab);
    await openSettings(secondTab);
    await mapDesign(secondTab).selectOption("classic");
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await expect(winterPlay(page)).toHaveCount(0);
    await expect(seaBackdrop(page)).toHaveCSS("background-image", /\/sea-v4\.jpg/);
    await page.bringToFront();
    await assertView(page, "map", true, true);
    await expect.poll(() => page.evaluate(() => window.qaWaterDraws)).toBeGreaterThan(frozenDraws);
    await secondTab.reload();
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await qa(secondTab, () => lobbyMapDesign(secondTab).selectOption("classic"));
    await openSettings(secondTab);
    await expect(mapDesign(secondTab)).toHaveValue("classic");
    await mapDesign(secondTab).selectOption("");
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await expect(winterPlay(page)).toHaveAttribute("data-catan-sequence", sequence);
    await assertFrozenSea(page);
  } finally { await secondTab.close(); }
  await expect(board).toHaveAttribute("viewBox", camera);
  await page.reload();
  await expect(winterPlay(page)).toHaveCount(1);
  await assertFrozenSea(page);
  await openSettings(page);
  await assertSettings(page, "map", "winter");
  await expect(mapDesign(page)).toHaveValue("");
  await changeViewInSettings(page, "simple", "winter");
  await expect(panel.getByRole("checkbox", { name: "Lebendige Insel", exact: true })).toBeChecked();
  await mapDesign(page).selectOption("classic");
  await expect(panel.getByRole("checkbox", { name: "Bewegtes Wasser", exact: true })).toBeChecked();
  await mapDesign(page).selectOption("");
  await changeViewInSettings(page, "map", "winter");
  await closeMenu.click();
  await assertWinterMap(page);
  await winterCityPreview(page);
  await expect(mapCanvas(page)).toBeVisible();
  await page.screenshot({ path: `${output}winter-390x844-city-preview.png` });
}

async function winterCityPreview(page) {
  await page.locator('[data-catan-menu-trigger="bauen"]').click();
  const build = page.locator('[data-catan-menu-panel="bauen"]');
  await build.locator(".catan-build-choice").filter({ has: page.getByText("Stadt", { exact: true }) }).click();
  await build.getByRole("button", { name: "Stadt ausbauen", exact: true }).click();
  const targets = page.getByRole("button", { name: /^Stadt auf Kreuzung/ });
  const placement = await targets.evaluateAll((elements) => {
    for (const target of elements) {
      const bounds = target.getBoundingClientRect();
      const x = bounds.left + bounds.width / 2; const y = bounds.top + bounds.height / 2;
      if (target.contains(document.elementFromPoint(x, y))) return { x, y };
    }
    return null;
  });
  assert.ok(placement, "A winter city placement has a reachable map target.");
  await page.mouse.click(placement.x, placement.y);
  await expect(page.locator('.catan-board [data-catan-build-target][aria-pressed="true"]')).toHaveCount(1);
}

async function svgWinterArtwork(page) {
  await page.goto(baseURL);
  const board = page.locator('.catan-board-viewport[data-renderer="svg"] .catan-board');
  const harborLabels = board.locator(".catan-harbor-label text");
  const roofSnow = board.locator('[data-catan-building] [data-catan-roof-snow]');
  await expect(board).toHaveAttribute("data-catan-ambient-active", "false");
  await expect(board).toHaveAttribute("data-catan-water-enabled", "false");
  await expect(terrainAtlas(page)).toHaveAttribute("href", "/catan/terrain-atlas-winter-v1.jpg");
  await expect(board.locator('image[id$="-pasture"]')).toHaveAttribute("href", "/catan/pasture-winter-v1.jpg");
  await expect(roofSnow.first()).toBeVisible();
  await expect(harborLabels.first()).toBeVisible();
  const frozenHarbors = await harborLabels.allTextContents();
  const boats = board.locator(".catan-harbor .catan-ambient-boat");
  await expect(boats.first()).toBeVisible();
  assert.ok(await boats.evaluateAll(nodes => nodes.every(node => !node.getAnimations().some(animation => animation.playState === "running"))));
  await openSettings(page);
  await mapDesign(page).selectOption("classic");
  await expect(terrainAtlas(page)).toHaveAttribute("href", "/catan/terrain-atlas-v4.jpg");
  await expect(roofSnow).toHaveCount(0);
  assert.deepEqual(await harborLabels.allTextContents(), frozenHarbors, "Harbors retain their trade rates when the sea freezes.");
  await mapDesign(page).selectOption("");
  await settingsPanel(page).getByRole("button", { name: "Menü schließen", exact: true }).click();
  await winterCityPreview(page);
  await expect(board.locator("[data-catan-building-preview] [data-catan-roof-snow]")).toBeVisible();
}

async function winterArtworkFallback(page, missingAsset, expectedTerrain, renderer) {
  // Missing winter ground textures use the classic artwork in either renderer.
  // A missing sea texture triggers the automatic switch from WebGL to SVG.
  if (renderer === "webgl") await page.addInitScript(observeMap);
  else if (missingAsset !== frozenSeaImage) await page.addInitScript(forceSvg);
  await page.route(`**/${missingAsset}`, (route) => route.abort());
  await Promise.all([
    page.waitForEvent("requestfailed", { predicate: (request) => request.url().endsWith(`/${missingAsset}`) }),
    page.goto(baseURL),
  ]);
  await expect(winterPlay(page)).toHaveCount(1);
  await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", renderer);
  if (renderer === "webgl") {
    await expect.poll(() => page.evaluate(() => window.qaArtwork)).toMatchObject({ terrain: expectedTerrain, pasture: "/catan/pasture-v2.png" });
  } else {
    await expect(terrainAtlas(page)).toHaveAttribute("href", expectedTerrain);
  }
  await assertFrozenSea(page);
  if (missingAsset === frozenSeaImage) await expect(seaBackdrop(page)).toHaveCSS("background-color", "rgb(101, 127, 149)");
}

async function themedRoll(page, theme) {
  const url = new URL(baseURL);
  url.searchParams.set("defaultMapTheme", theme);
  url.searchParams.set("diceOverlay", "");
  await page.goto(url.href);
  await qa(page, () => page.getByLabel("Prüfsituation").selectOption("roll"));
  await page.getByRole("button", { name: "Würfeln", exact: true }).click();
  const overlay = page.locator(".catan-dice-overlay");
  await expect(overlay).toBeVisible();
  if (theme === "winter") await expect(overlay).toHaveAttribute("data-catan-theme", "winter");
  else await expect(overlay).not.toHaveAttribute("data-catan-theme", "winter");
  await expect(overlay).toHaveCSS("pointer-events", "none");
  const face = overlay.locator(".catan-die-face").first();
  await expect(face).toBeAttached();
  const faceColor = await face.evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect(overlay).toHaveCount(0);
  const status = page.getByRole("img", { name: "Würfel: 3 und 3, Summe 6", exact: true });
  await expect(status).toBeVisible();
  assert.equal(await status.locator(".catan-die-face").first().evaluate((element) => getComputedStyle(element).backgroundColor), faceColor);
  const hit = page.locator(".catan-roll-field:not(.is-blocked)").first();
  await expect(hit).toBeAttached();
  return { faceColor, highlight: await hit.evaluate((element) => getComputedStyle(element).stroke) };
}

try {
  await resetPreferences();
  for (const [width, height] of sizes) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "no-preference" });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", message => {
      if (message.type() === "warning" && /SVG-Sparansicht|WebGL context|GL_INVALID/.test(message.text())) console.warn(message.text());
    });
    await context.addInitScript(observeMap);
    await Promise.all([
      page.waitForResponse((response) => response.ok() && response.url().endsWith(`/${frozenSeaImage}`)),
      page.goto(baseURL),
    ]);
    await expect(page.locator(".catan-board")).toBeVisible();
    await assertFrozenSea(page);
    await qa(page, () => page.getByLabel("Prüfsituation").selectOption("overview-stats"));
    for (const expanded of [false, true]) {
      if (expanded) await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
      await assertViewPlacement(page);
      for (const largeText of [false, true]) {
        await qa(page, () => page.getByLabel("Text 200%", { exact: true }).setChecked(largeText));
        await openOverview(page);
        const snapshotName = `${width}x${height}-${expanded ? "expanded" : "normal"}-${largeText ? "text200" : "text100"}`;
        await assertStatColumns(page, width, snapshotName);
        await overview(page).evaluate((element) => {
          element.querySelector(".catan-screen-body").scrollTop = 0;
          element.querySelector(".catan-screen").scrollTop = 0;
          element.closest(".catan-shell-play").scrollTop = 0;
        });
        await page.screenshot({ path: `${output}${snapshotName}.png` });
        if (!largeText && !expanded) await assertPresenceUpdates(page);
        const overviewWidth = await overview(page).evaluate((panel) => getComputedStyle(panel).width);
        await overview(page).getByRole("button", { name: "Menü schließen", exact: true }).click();
        await assertSettingsLayout(page, width, snapshotName, overviewWidth);
      }
      await qa(page, () => page.getByLabel("Text 200%", { exact: true }).uncheck());
    }
    await page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true }).click();
    await openSettings(page);
    await preferences(page);
    await winterAppearance(page, width, height);
    if (width === 390) await winterInteractions(page);
    await context.close();
  }
  const landscape = await browser.newPage({ viewport: { width: 568, height: 320 }, reducedMotion: "no-preference" });
  landscape.on("pageerror", (error) => errors.push(error.message));
  await landscape.addInitScript(observeMap);
  await landscape.goto(baseURL);
  await openSettings(landscape);
  await winterAppearance(landscape, 568, 320);
  await landscape.close();
  for (const [missing, terrain] of [
    ["terrain-atlas-winter-v1.jpg", "terrain-atlas-v4.jpg"],
    ["pasture-winter-v1.jpg", "terrain-atlas-winter-v1.jpg"],
    [frozenSeaImage, "terrain-atlas-winter-v1.jpg"],
  ]) {
    for (const renderer of missing === frozenSeaImage ? ["svg"] : ["webgl", "svg"]) {
      const fallback = await browser.newPage();
      await winterArtworkFallback(fallback, missing, `/catan/${terrain}`, renderer);
      await fallback.close();
    }
  }
  const rollPage = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  rollPage.on("pageerror", (error) => errors.push(error.message));
  await rollPage.addInitScript(forceSvg);
  await svgWinterArtwork(rollPage);
  const classicRoll = await themedRoll(rollPage, "classic");
  const winterRoll = await themedRoll(rollPage, "winter");
  assert.notEqual(winterRoll.faceColor, classicRoll.faceColor, "Both flying and docked dice change to the winter design.");
  assert.notEqual(winterRoll.highlight, classicRoll.highlight, "Harvested fields use the winter highlight style.");
  await rollPage.close();
  assert.deepEqual(errors, [], "Overview changes cause no browser runtime errors.");
  console.log("Catan overview passed: aligned stats, reachable settings, persistent personal map design, lobby defaults, winter artwork, frozen sea, themed rolls, and map controls.");
} finally { await browser.close(); }
