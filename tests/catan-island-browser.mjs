// Run against the local Catan UX preview after building the application.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";
import { openSettings, selectView } from "./catan-settings-helpers.mjs";

const url = new URL("?initialView=map", process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002").href;
const output = new URL("../.wrangler/catan-island/", import.meta.url).pathname;
await mkdir(output, { recursive: true });
const browser = await chromium.launch();
const errors = [];

async function checkRain() {
  const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
  page.on("pageerror", error => errors.push(error.message));
  // The "rain" game is six seconds into its shower at this instant.
  await page.clock.install({ time: new Date("2026-01-10T10:00:00Z") });
  await page.goto(url + "&mapSeed=rain&defaultMapTheme=winter&defaultTimeOfDay=night");
  const weather = page.locator(".catan-weather");
  await expect(weather).toHaveAttribute("data-weather", "rain");
  await expect(weather.locator(".catan-weather-sky")).toHaveCSS("animation-duration", "45s");
  await expect(weather.locator(".catan-weather-rain svg")).toHaveCount(2);
  await expect(weather).toHaveCSS("pointer-events", "none");
  await expect(weather).toHaveCSS("opacity", "1");
  await page.screenshot({ path: output + "rain-winter.png", style: ".qa-controls{visibility:hidden!important}" });
  await page.clock.fastForward(45_000);
  await expect(weather).toHaveCount(0);
  await page.clock.fastForward(8 * 60_000);
  await expect(weather).toHaveCount(0);
  await page.clock.fastForward(75_000);
  await expect(weather).toHaveAttribute("data-weather", "rain");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(weather).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(weather).toHaveAttribute("data-weather", "rain");
  await selectView(page, "battery");
  await expect(weather).toHaveCount(0);
  await selectView(page, "simple");
  await expect(weather).toHaveAttribute("data-night", "true");
  await expect(weather).toHaveAttribute("data-weather", "rain");
  await expect(page.locator(".catan-winter-snow")).toHaveCount(0);
  const panel = await openSettings(page);
  await panel.getByLabel("Regen", { exact: true }).uncheck();
  await panel.getByRole("button", { name: "Menü schließen" }).click();
  await expect(weather).toHaveCount(0);
  await page.close();
  console.log("Rain timing, winter, reduced motion, battery, 3D night and opt-out passed");
}

async function buildFirstCity() {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  page.on("pageerror", error => errors.push(error.message));
  // Storage may be disabled on a shared device. Handoffs must still preserve
  // this player's choice without giving the next seat the same rewards.
  await page.addInitScript(() => {
    localStorage.setItem("catan-island-view", "map");
    Storage.prototype.setItem = () => { throw new DOMException("Storage blocked", "SecurityError"); };
  });
  await page.goto(url);
  const panel = await openSettings(page);
  const market = panel.getByRole("button", { name: /Markthaus/ });
  await expect(market).toBeDisabled();
  await selectView(page, "map");
  await page.locator('[data-catan-menu-trigger="bauen"]').click();
  const build = page.locator('[data-catan-menu-panel="bauen"]');
  await build.locator(".catan-build-choice").filter({ has: page.getByText("Stadt", { exact: true }) }).click();
  await build.getByRole("button", { name: "Stadt ausbauen", exact: true }).click();
  await page.getByRole("button", { name: /^Stadt auf Kreuzung/ }).first().press("Enter");
  await page.getByRole("button", { name: "Bauen bestätigen", exact: true }).click();
  await expect(page.locator(".catan-unlock")).toHaveText(/^1/);
  await expect(page.getByRole("button", { name: /^Besitzer ansehen: Stadt/ })).toHaveCount(1);
  await expect(page.locator(".catan-town-life, .catan-town-walker")).toHaveCount(0);
  await openSettings(page);
  await expect(market).toHaveAttribute("data-new", "true");
  await expect(panel.getByRole("button", { name: /Residenz/ })).toBeDisabled();
  await market.click();
  const perspective = page.getByLabel("Perspektive");
  const selectPlayer = async (index) => {
    await panel.getByRole("button", { name: "Menü schließen" }).click();
    await page.locator(".qa-controls summary").click();
    await perspective.selectOption({ index });
    await page.locator(".qa-controls summary").click();
    await openSettings(page);
  };
  await selectPlayer(1);
  await expect(market).toBeDisabled();
  await selectPlayer(0);
  await expect(market).toHaveAttribute("aria-pressed", "true");
  await expect(market).not.toHaveAttribute("data-new");
  await page.close();
}

async function exercise(view, width, height, reduce = false) {
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: reduce ? "reduce" : "no-preference" });
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(7500);
  const shot = name => page.screenshot({ path: output + view + "-" + width + "-" + name + ".png", style: ".qa-controls{visibility:hidden!important}" });
  if (view === "svg") {
    await page.addInitScript(() => {
      if (!localStorage.getItem("catan-island-designs")) {
        localStorage.setItem("catan-island-designs", JSON.stringify({ earned: ["merchant"], ship: "merchant" }));
      }
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(type, options) {
        return type === "webgl2" ? null : original.call(this, type, options);
      };
    });
  }
  const gameUrl = url + "&designGame=first" + (view === "svg" ? "&defaultMapTheme=classic" : "");
  await page.goto(gameUrl);
  const unlock = page.locator(".catan-unlock");
  await expect(unlock).toHaveText(/^2/);
  const panel = await openSettings(page);
  await expect(unlock).toHaveCount(0);
  const design = name => panel.getByRole("button", { name: new RegExp(name) });
  const mode = name => panel.getByRole("button", { name, exact: true });
  const ships = panel.getByRole("group", { name: "Schiffe" });
  await expect(panel.locator(".catan-design-badge")).toHaveCount(2);
  await expect(panel.locator(".catan-design-notice")).toHaveText(/Markthaus · Residenz$/);
  await expect(ships).toHaveCount(0);
  await panel.locator(".catan-design-notice").click();
  await expect(design("Markthaus")).toBeFocused();
  await expect(panel.locator('.catan-design-buildings image[href="/catan/building-designs-v1.png"]')).toHaveCount(4);
  if (view === "svg") await expect(mode("3D")).toHaveCount(0);
  else {
    await mode("3D").click();
    await expect(panel.locator('.catan-design-buildings image[href="/catan/building-previews-3d-v1.png"]')).toHaveCount(6);
    await design("Markthaus").click();
    await mode("2D").click();
    await expect(design("Markthaus")).toHaveAttribute("aria-pressed", "false");
  }
  await design("Residenz").click();
  await expect(design("Residenz")).toHaveAttribute("aria-pressed", "true");
  await panel.locator(".catan-designs").scrollIntoViewIfNeeded();
  assert.ok(await panel.locator(".catan-screen-body").evaluate(body => body.scrollWidth <= body.clientWidth + 1));
  await shot("designs");
  await panel.getByLabel("Regen").uncheck();
  if (view === "simple") {
    await panel.locator('[data-catan-view-option="simple"]').click();
    await expect(design("Kaufmann")).toHaveAttribute("data-new", "true");
    await expect(design("Königsflotte")).toBeDisabled();
    await design("Kaufmann").click();
    await panel.locator('[data-catan-view-option="map"]').click();
    await expect(ships).toHaveCount(0);
    await expect(panel.locator(".catan-design-notice")).not.toContainText("Kaufmann");
  }
  await selectView(page, view === "svg" ? "map" : view);
  const viewport = page.locator(".catan-board-viewport");
  await expect(viewport).toHaveAttribute("data-renderer", view === "simple" ? "3d" : view === "svg" ? "svg" : "webgl", { timeout: 15000 });
  await expect(page.locator("[data-catan-route-edge]")).toHaveCount(6);
  const motion = reduce || view === "battery" ? "none" : "catan-route-glint";
  await expect(page.locator(".catan-route-glint").first()).toHaveCSS("animation-name", motion);
  if (view === "svg") {
    await expect(page.locator('.catan-building-piece[data-design="palace"][data-building="city"]')).toHaveCount(3);
    await expect(page.locator('.catan-building-piece[data-design="palace"][data-building="settlement"]')).toHaveCount(1);
    await expect(page.locator('image[id$="-buildings-atlas"]')).toHaveAttribute("href", "/catan/building-designs-v1.png");
    await expect(page.locator("[data-catan-cargo]")).toHaveCount(0);
    const harbors = page.locator(".catan-harbor-illustration");
    assert.ok(await harbors.count() > 0);
    await expect(harbors.locator('.catan-ambient-boat image[href="/catan/boats-directions-v1.png"]')).toHaveCount(await harbors.count());
  }
  if (view !== "simple") {
    await expect(page.getByRole("button", { name: /^Besitzer ansehen: Stadt/ })).toHaveCount(3);
    await expect(page.locator(".catan-town-life, .catan-town-walker")).toHaveCount(0);
  }
  await expect(page.locator(".catan-weather")).toHaveCount(0);
  const svg = page.locator(".catan-board");
  // Opening the result frees space occupied by turn actions. The viewport
  // height can change while the center and zoom stay the same.
  const camera = () => svg.evaluate(node => {
    const { x, y, width, height } = node.viewBox.baseVal;
    return [x + width / 2, y + height / 2, Number(node.dataset.zoom)].map(n => n.toFixed(3));
  });
  const before = await camera();
  await shot("board");
  await page.locator(".qa-controls summary").click();
  await page.getByRole("button", { name: "Sieg auslösen" }).click();
  const skip = page.getByRole("button", { name: "Zum Ergebnis" });
  if (reduce || view === "battery") {
    await expect(skip).toHaveCount(0);
  } else {
    await expect(skip).toBeVisible();
    await expect.poll(camera).not.toEqual(before);
    await page.waitForTimeout(1450);
    await shot("tour");
    if (view === "simple") await skip.click();
  }
  await expect(page.locator('[data-catan-menu-panel="uebersicht"]')).toBeVisible();
  await expect.poll(camera).toEqual(before);
  if (view === "simple") await expect(unlock).toHaveText(/^1/);
  else await expect(unlock).toHaveCount(0);
  await page.reload();
  await openSettings(page);
  await expect(panel.locator(".catan-design-badge")).toHaveCount(view === "simple" ? 1 : 0);
  if (view === "simple") {
    await expect(design("Königsflotte")).toHaveAttribute("data-new", "true");
    await expect(design("Kaufmann")).toHaveAttribute("aria-pressed", "true");
    await expect(design("Königsflotte")).toBeEnabled();
  } else await expect(ships).toHaveCount(0);
  if (view !== "svg") {
    await mode("3D").click();
    await expect(design("Markthaus")).toHaveAttribute("aria-pressed", "true");
    await mode("2D").click();
  }
  await expect(design("Residenz")).toHaveAttribute("aria-pressed", "true");
  if (view === "battery") {
    await expect(panel.getByLabel("Regen")).toHaveCount(0);
    await panel.locator('[data-catan-view-option="map"]').click();
  }
  await expect(panel.getByLabel("Regen")).not.toBeChecked();
  await panel.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
  if (view === "svg") await expect(ships).toHaveCount(0);
  else {
    await expect(design("Königsflotte")).toBeEnabled();
    if (view !== "simple") await expect(design("Königsflotte")).toHaveAttribute("data-new", "true");
  }
  await expect(design("Residenz")).toBeEnabled();
  await expect(design("Residenz")).toHaveAttribute("aria-pressed", "false");
  await expect(panel.getByLabel("Regen")).toBeChecked();
  await mode("Menü schließen").click();
  await openSettings(page);
  await expect(panel.locator(".catan-design-badge, .catan-design-notice")).toHaveCount(0);
  await mode("Menü schließen").click();
  await fixture(page, "rich");
  await openSettings(page);
  await expect(design("Markthaus")).toBeDisabled();
  await expect(design("Residenz")).toBeDisabled();
  if (view === "svg") await expect(ships).toHaveCount(0);
  else await expect(design("Königsflotte")).toBeEnabled();
  await page.goto(gameUrl.replace("designGame=first", "designGame=next"));
  await expect(unlock).toHaveText(/^2/);
  await page.close();
  console.log(view, width, height, reduce ? "reduced motion" : "normal", "passed");
}

try {
  await checkRain();
  await buildFirstCity();
  await exercise("map", 1280, 900);
  await exercise("simple", 390, 844);
  await exercise("map", 320, 568, true);
  await exercise("battery", 390, 844);
  await exercise("svg", 960, 720);
  assert.deepEqual(errors, []);
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
