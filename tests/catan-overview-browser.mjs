// Run against `node tests/catan-ux-preview.mjs` after building the application.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const output = new URL("../.wrangler/catan-overview/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const errors = [];
const sizes = [[320, 568], [390, 844], [1440, 1000]];
const overview = (page) => page.locator('[data-catan-menu-panel="uebersicht"]');
const viewButton = (page) => page.locator("[data-catan-view]");
const centerMap = (page) => page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren", exact: true });
const mapDesign = (page) => overview(page).getByRole("combobox", { name: "Kartendesign", exact: true });
const lobbyMapDesign = (page) => page.getByLabel("Kartendesign der Lobby", { exact: true });
const winterPlay = (page) => page.locator('.catan-play[data-catan-theme="winter"]');
const terrainAtlas = (page) => page.locator('.catan-board image[id$="-terrain-atlas"]');
const frozenSeaImage = "sea-ice-v1.jpg";
const seaBackdrop = (page) => page.locator(".catan-world-sea");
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
  }
  await expect(board).toHaveAttribute("data-catan-ambient-active", String(ambient));
  await expect(board).toHaveAttribute("data-catan-water-enabled", String(water));
}
async function assertViewPlacement(page) {
  const saver = viewButton(page);
  const center = centerMap(page);
  await expect(saver).toBeInViewport({ ratio: 1 });
  await expect(center).toBeInViewport({ ratio: 1 });
  const [saverBox, centerBox, toolbarBox] = await Promise.all([
    saver.boundingBox(), center.boundingBox(), page.locator(".catan-island-toolbar").boundingBox(),
  ]);
  assert.ok(saverBox && centerBox && toolbarBox, "Both map controls fit in the visible toolbar.");
  assert.ok(saverBox.y + saverBox.height <= centerBox.y, "The view switch with battery mode sits above the center button.");
  assert.ok(Math.abs(saverBox.x - centerBox.x) < 1, "The two buttons share a column.");
  assert.ok(saverBox.x >= toolbarBox.x && saverBox.x - toolbarBox.x <= 12, "The column sits at the left edge of the map toolbar.");
}
async function assertStatColumns(page, width, snapshotName) {
  const panel = overview(page);
  const players = panel.getByRole("heading", { name: "Spieler", exact: true });
  const settings = panel.getByRole("heading", { name: "Verlauf und Einstellungen", exact: true });
  await expect(players).toBeVisible();
  await expect(settings).toBeAttached();
  const cards = panel.locator(".catan-player-card");
  await expect(cards).toHaveCount(4);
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
  await panel.getByLabel("Bewegtes Wasser", { exact: true }).scrollIntoViewIfNeeded();
  await expect(panel.getByLabel("Bewegtes Wasser", { exact: true })).toBeVisible();
  assert.ok(await panel.getByLabel("Bewegtes Wasser", { exact: true }).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
  }), `The water checkbox can actually be reached inside the menu at ${width}px.`);
  await expect(panel.getByLabel("Lebendige Insel", { exact: true })).toBeVisible();
  await mapDesign(page).scrollIntoViewIfNeeded();
  await expect(mapDesign(page)).toBeInViewport({ ratio: 1 });
  const groups = await panel.locator(".catan-overview-section").all();
  assert.equal(groups.length, 2);
  for (const name of ["Spielverlauf", "Deine Meldungen", "Spielregeln & Baukosten"]) await expect(groups[1].getByRole("button", { name: name === "Deine Meldungen" ? /^Deine Meldungen/ : name, exact: true })).toBeAttached();
}

async function preferences(page) {
  const panel = overview(page);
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
  await island.scrollIntoViewIfNeeded();
  await expect(island).toBeChecked();
  await expect(water).toBeChecked();
  await island.uncheck();
  await expect(water).toBeChecked();
  await closeMenu.click();
  await assertView(page, "map", true, true);
  await expect(control).toHaveAccessibleName(/Wechseln zu Batteriesparen in 2D/);
  const preferred = await stored();
  await control.click();
  await assertView(page, "battery", false, false);
  await assertViewPlacement(page);
  await expect(page.locator(".catan-sea-surface")).toHaveCSS("opacity", "0");
  await expect(page.locator("[data-catan-sea-ready]")).toHaveAttribute("data-catan-sea-ready", "false");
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
  const before = await page.evaluate(() => window.qaWaterDraws);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.qaWaterDraws), before, "Disabled water performs no continuous canvas draws.");
  assert.deepEqual(await stored(), preferred, "Switching to battery mode preserves both 3D preferences.");
  await openOverview(page);
  await expect(island).not.toBeChecked();
  await expect(water).toBeChecked();
  await water.uncheck();
  await closeMenu.click();
  assert.deepEqual(await stored(), ["false", "false"]);
  // Switching local players remounts the same game. Reloading this QA fixture
  // creates an entirely new game with a fresh view and the same preferences.
  await qa(page, async () => {
    await page.getByLabel("Lokales Spiel", { exact: true }).check();
    await page.getByLabel("Perspektive").selectOption("qa-1");
  });
  await assertView(page, "battery", false, false);
  await page.reload();
  await assertView(page, "map", true, true);
  await expect(page.locator("[data-catan-sea-ready]")).toHaveAttribute("data-catan-sea-ready", "true");
  await control.press("Enter");
  await assertView(page, "battery", false, false);
  await control.press("Enter");
  await assertView(page, "detailed", false, false);
  await assertIdle();
  await openOverview(page);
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
  await openOverview(page);
  await island.check();
  await closeMenu.click();
  await assertView(page, "detailed", true, true);
  await openOverview(page);
  await water.uncheck();
  await expect(water).not.toBeChecked();
  await closeMenu.click();
  await assertView(page, "detailed", true, false);
  await control.press("Enter");
  await assertView(page, "simple", true, false);
  await openOverview(page);
  await water.check();
  await closeMenu.click();
  await assertView(page, "simple", true, true);
  await openOverview(page);
  await water.uncheck();
  await island.uncheck();
  await closeMenu.click();
  await assertView(page, "simple", false, false);
  await assertIdle();
  await openOverview(page);
  await water.check();
  await closeMenu.click();
  await assertView(page, "simple", false, true);
  assert.deepEqual(await stored(), ["false", "true"]);
  const resumed = await page.evaluate(() => window.qaWaterDraws);
  await control.press("Enter");
  await assertView(page, "map", true, true);
  await expect(page.locator("[data-catan-sea-ready]")).toHaveAttribute("data-catan-sea-ready", "true");
  await expect.poll(() => page.evaluate(() => window.qaWaterDraws)).toBeGreaterThan(resumed);
  await openOverview(page);
  await expect(island).not.toBeChecked();
  await expect(water).toBeChecked();
  await island.check();
  assert.deepEqual(await stored(), ["true", "true"]);
  await page.reload();
  await assertView(page, "map", true, true);
  await openOverview(page);
  await expect(island).toBeChecked();
  await expect(water).toBeChecked();
  await expect(mapDesign(page)).toHaveValue("classic");
  await mapDesign(page).selectOption("");
}

async function winterAppearance(page, width, height) {
  const panel = overview(page);
  const board = page.locator(".catan-board");
  const snow = page.locator(".catan-winter-snow");
  const roofSnow = board.locator('[data-catan-building] [data-catan-roof-snow]');
  const harborLabels = board.locator(".catan-harbor-label text");
  const closeMenu = panel.getByRole("button", { name: "Menü schließen", exact: true });
  const paint = () => page.locator('.catan-status-bar, .catan-nav, [data-catan-menu-panel="uebersicht"]').evaluateAll((elements) => elements.map((element) => {
    const { backgroundColor, backgroundImage, color } = getComputedStyle(element);
    return [backgroundColor, backgroundImage, color];
  }));
  await expect(mapDesign(page)).toHaveValue("");
  assert.deepEqual(await mapDesign(page).locator("option").allTextContents(), ["Vorgabe übernehmen", "Klassisch", "Winter"]);
  await expect(winterPlay(page)).toHaveCount(1);
  await assertFrozenSea(page);
  await mapDesign(page).selectOption("classic");
  await expect(winterPlay(page)).toHaveCount(0);
  await expect(terrainAtlas(page)).toHaveAttribute("href", "/catan/terrain-atlas-v4.jpg");
  await expect(seaBackdrop(page)).toHaveCSS("background-image", /\/sea-v4\.jpg/);
  const standardPaint = await paint();
  const openWaterHarbors = await harborLabels.allTextContents();
  assert.ok(openWaterHarbors.length > 0, "The fixture includes harbor trade rates.");
  await mapDesign(page).selectOption("");
  await expect(winterPlay(page)).toHaveCount(1);
  await assertFrozenSea(page);
  await expect(terrainAtlas(page)).toHaveAttribute("href", "/catan/terrain-atlas-winter-v1.jpg");
  await expect(board.locator('image[id$="-pasture"]')).toHaveAttribute("href", "/catan/pasture-winter-v1.jpg");
  const winterPaint = await paint();
  for (const [index, label] of ["status bar", "overview menu", "navigation"].entries()) {
    assert.notDeepEqual(winterPaint[index], standardPaint[index], `Winter changes the ${label} palette.`);
  }
  assert.ok(await roofSnow.count() > 0, "Confirmed buildings have snow on their roofs.");
  await expect(snow).toBeHidden();
  await closeMenu.click();
  assert.deepEqual(await harborLabels.allTextContents(), openWaterHarbors, "Harbors retain their trade rates when the sea freezes.");
  await expect(harborLabels.first()).toBeVisible();
  await expect(snow).toBeVisible();
  await expect(snow).toHaveCSS("pointer-events", "none");
  await page.screenshot({ path: `${output}winter-${width}x${height}.png` });

  if (width === 1440) {
    const smoke = board.locator('[data-ambient-kind="smoke"] .catan-ambient-smoke-puff');
    await expect.poll(async () => await smoke.evaluateAll((puffs) => puffs.some((puff) => Number(getComputedStyle(puff).opacity) > 0)), { timeout: 15000 }).toBe(true);
    await page.screenshot({ path: `${output}winter-${width}x${height}-chimney.png` });
  }
  await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
  await qa(page, () => page.getByLabel("Text 200%", { exact: true }).check());
  await openOverview(page);
  await expect(mapDesign(page)).toHaveValue("");
  await mapDesign(page).scrollIntoViewIfNeeded();
  await expect(mapDesign(page)).toBeInViewport({ ratio: 1 });
  await closeMenu.click();
  await expect(winterPlay(page)).toHaveClass(/is-board-expanded/);
  await assertFrozenSea(page);
  await expect(snow).toBeVisible();
  await expect(page.locator(".catan-hand-strip")).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${output}winter-${width}x${height}-expanded-text200.png` });
}

async function winterInteractions(page) {
  const panel = overview(page);
  const board = page.locator(".catan-board");
  const snow = page.locator(".catan-winter-snow");
  const viewport = page.locator(".catan-board-viewport");
  const closeMenu = panel.getByRole("button", { name: "Menü schließen", exact: true });
  const smoke = board.locator('[data-ambient-kind="smoke"]');
  const waterScenery = board.locator(':is([data-atmosphere-kind="surf"], [data-ambient-kind="dolphin"], [data-ambient-kind="sailboat"], [data-ambient-kind="pirate_ship"], [data-ambient-kind="leviathan"], [data-ambient-kind="sea_serpent"]):visible');
  await qa(page, () => page.getByLabel("Text 200%", { exact: true }).uncheck());
  await page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true }).click();
  await assertFrozenSea(page);
  await expect(board).toHaveAttribute("data-catan-water-enabled", "false");
  await expect(page.locator(".catan-sea-surface")).toHaveCSS("opacity", "0");
  await expect(waterScenery).toHaveCount(0);
  const harborBoats = board.locator(".catan-harbor .catan-ambient-boat");
  await expect(harborBoats.first()).toBeVisible();
  const harborScenery = board.locator(".catan-harbor :is(.catan-ambient-boat,.catan-harbor-mooring)");
  await expect.poll(() => harborScenery.evaluateAll((elements) => elements.every((element) =>
    element.getAnimations().every((animation) => animation.playState !== "running"),
  ))).toBe(true);
  const frozenDraws = await page.evaluate(() => window.qaWaterDraws);
  await expect(snow).toBeVisible();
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
  assert.equal(await page.evaluate(() => window.qaWaterDraws), frozenDraws, "Frozen water performs no canvas draws during camera movement or idle.");
  assert.equal(await page.evaluate(() => localStorage.getItem("catan-water-enabled")), "true", "The ice leaves the preferred water animation setting in storage.");

  await viewButton(page).click();
  await assertView(page, "battery", false, false);
  await expect(snow).toBeHidden();
  await expect(smoke).toHaveCount(0);
  await assertFrozenSea(page);
  await expect(terrainAtlas(page)).toHaveAttribute("href", "/catan/terrain-atlas-winter-v1.jpg");
  await viewButton(page).click();
  await assertView(page, "detailed", true, false);
  await expect(snow).toBeVisible();
  await openOverview(page);
  const livingIsland = panel.getByRole("checkbox", { name: "Lebendige Insel", exact: true });
  await livingIsland.uncheck();
  await expect(panel.getByRole("checkbox", { name: "Bewegtes Wasser", exact: true })).toBeChecked();
  await closeMenu.click();
  await assertView(page, "detailed", false, false);
  await expect(snow).toBeHidden();
  await viewButton(page).click();
  await assertView(page, "simple", false, false);
  await expect(snow).toBeHidden();
  await openOverview(page);
  await livingIsland.check();
  await closeMenu.click();
  await assertView(page, "simple", true, false);
  await expect(snow).toBeVisible();
  await viewButton(page).click();
  await assertView(page, "map", true, false);
  await assertFrozenSea(page);
  await expect(snow).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await assertFrozenSea(page);
  await expect(snow).toBeHidden();
  await expect(smoke).toHaveCount(0);
  await expect(board.locator("[data-catan-roof-snow]").first()).toBeVisible();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(snow).toBeVisible();

  const secondTab = await page.context().newPage();
  try {
    await secondTab.goto(baseURL);
    await expect(winterPlay(secondTab)).toHaveCount(1);
    await qa(secondTab, async () => {
      await secondTab.getByLabel("Lokales Spiel", { exact: true }).check();
      await secondTab.getByLabel("Prüfsituation").selectOption("map-vote");
    });
    await expect(winterPlay(secondTab)).toHaveClass(/is-map-vote/);
    await expect(terrainAtlas(secondTab)).toHaveAttribute("href", "/catan/terrain-atlas-winter-v1.jpg");
    await assertFrozenSea(secondTab);
    await qa(secondTab, () => lobbyMapDesign(secondTab).selectOption("classic"));
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await expect(winterPlay(page)).toHaveCount(1);
    await openOverview(secondTab);
    await expect(mapDesign(secondTab)).toHaveValue("");
    const otherIsland = overview(secondTab).getByLabel("Lebendige Insel", { exact: true });
    const otherWater = overview(secondTab).getByLabel("Bewegtes Wasser", { exact: true });
    await otherIsland.uncheck();
    await otherWater.uncheck();
    await openOverview(page);
    await expect(livingIsland).not.toBeChecked();
    await expect(panel.getByLabel("Bewegtes Wasser", { exact: true })).not.toBeChecked();
    await closeMenu.click();
    await assertView(page, "map", true, false);
    await expect(snow).toBeVisible();
    await otherIsland.check();
    await otherWater.check();
    await mapDesign(secondTab).selectOption("winter");
    await assertFrozenSea(secondTab);
    await mapDesign(secondTab).selectOption("");
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await assertFrozenSea(page);
    await qa(secondTab, () => lobbyMapDesign(secondTab).selectOption("winter"));
    await assertFrozenSea(secondTab);
    await openOverview(secondTab);
    await mapDesign(secondTab).selectOption("classic");
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await expect(winterPlay(page)).toHaveCount(0);
    await expect(terrainAtlas(page)).toHaveAttribute("href", "/catan/terrain-atlas-v4.jpg");
    await expect(board.locator("[data-catan-roof-snow]")).toHaveCount(0);
    await expect(seaBackdrop(page)).toHaveCSS("background-image", /\/sea-v4\.jpg/);
    await page.bringToFront();
    await expect.poll(() => page.evaluate(() => window.qaWaterDraws)).toBeGreaterThan(frozenDraws);
    await secondTab.reload();
    await expect(winterPlay(secondTab)).toHaveCount(0);
    await qa(secondTab, () => lobbyMapDesign(secondTab).selectOption("classic"));
    await openOverview(secondTab);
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
  await openOverview(page);
  await expect(mapDesign(page)).toHaveValue("");
  await expect(panel.getByRole("checkbox", { name: "Lebendige Insel", exact: true })).toBeChecked();
  await expect(panel.getByRole("checkbox", { name: "Bewegtes Wasser", exact: true })).toBeChecked();
  await closeMenu.click();

  await page.locator('[data-catan-menu-trigger="bauen"]').click();
  const build = page.locator('[data-catan-menu-panel="bauen"]');
  await build.locator(".catan-build-choice").filter({ has: page.getByText("Stadt", { exact: true }) }).click();
  await build.getByRole("button", { name: "Auswählen", exact: true }).click();
  await expect(snow).toBeVisible();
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
  await expect(board.locator("[data-catan-building-preview] [data-catan-roof-snow]")).toBeVisible();
  await page.screenshot({ path: `${output}winter-390x844-city-preview.png` });
}

async function winterArtworkFallback(page, missingAsset, expectedTerrain) {
  await page.route(`**/${missingAsset}`, (route) => route.abort());
  await Promise.all([
    page.waitForEvent("requestfailed", { predicate: (request) => request.url().endsWith(`/${missingAsset}`) }),
    page.goto(baseURL),
  ]);
  await expect(winterPlay(page)).toHaveCount(1);
  await expect(terrainAtlas(page)).toHaveAttribute("href", expectedTerrain);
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
  for (const [width, height] of sizes) {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "no-preference" });
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.qaSceneDraws = 0;
      const render = WebGL2RenderingContext.prototype.drawArrays;
      WebGL2RenderingContext.prototype.drawArrays = function (...args) {
        if (this.canvas.parentElement?.classList.contains("catan-scene")) window.qaSceneDraws++;
        return render.apply(this, args);
      };
      window.qaWaterDraws = 0;
      const original = WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays = function (...args) {
        if (this.canvas.classList.contains("catan-sea-surface")) window.qaWaterDraws++;
        return original.apply(this, args);
      };
    });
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
        await overview(page).getByRole("button", { name: "Menü schließen", exact: true }).click();
      }
      await qa(page, () => page.getByLabel("Text 200%", { exact: true }).uncheck());
    }
    await page.getByRole("button", { name: "Vollbild der Insel schließen", exact: true }).click();
    await openOverview(page);
    await preferences(page);
    await winterAppearance(page, width, height);
    if (width === 390) await winterInteractions(page);
    await context.close();
  }
  const landscape = await browser.newPage({ viewport: { width: 568, height: 320 }, reducedMotion: "no-preference" });
  landscape.on("pageerror", (error) => errors.push(error.message));
  await landscape.goto(baseURL);
  await openOverview(landscape);
  await winterAppearance(landscape, 568, 320);
  await landscape.close();
  for (const [missing, terrain] of [
    ["terrain-atlas-winter-v1.jpg", "terrain-atlas-v4.jpg"],
    ["pasture-winter-v1.jpg", "terrain-atlas-winter-v1.jpg"],
    [frozenSeaImage, "terrain-atlas-winter-v1.jpg"],
  ]) {
    const fallback = await browser.newPage();
    await winterArtworkFallback(fallback, missing, `/catan/${terrain}`);
    await fallback.close();
  }
  const rollPage = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  rollPage.on("pageerror", (error) => errors.push(error.message));
  const classicRoll = await themedRoll(rollPage, "classic");
  const winterRoll = await themedRoll(rollPage, "winter");
  assert.notEqual(winterRoll.faceColor, classicRoll.faceColor, "Both flying and docked dice change to the winter design.");
  assert.notEqual(winterRoll.highlight, classicRoll.highlight, "Harvested fields use the winter highlight style.");
  await rollPage.close();
  assert.deepEqual(errors, [], "Overview changes cause no browser runtime errors.");
  console.log("Catan overview passed: aligned stats, reachable settings, persistent personal map design, lobby defaults, winter artwork, frozen sea, themed rolls, and map controls.");
} finally { await browser.close(); }
