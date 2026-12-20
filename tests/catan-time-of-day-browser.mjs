// Run with tests/catan-ux-preview.mjs after building.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { openSettings, selectView, settingsPanel } from "./catan-settings-helpers.mjs";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
function luminance(fill) {
  const [r, g, b] = fill.match(/\d+/g).map(channel => {
    const c = Number(channel) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, reducedMotion: "reduce", timezoneId: "America/Los_Angeles",
  });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", e => { if (e.type() === "error") errors.push(e.text()); });
  let samples = 0;
  await page.route("**/api/catan?clock=1", route => {
    samples++;
    return route.fulfill({ json: { serverNow: Date.parse("2026-01-10T02:25:00Z") } });
  });
  await page.clock.install({ time: new Date("2026-01-10T06:00:00Z") });
  const view = page.locator("[data-catan-view]");
  const board = page.locator(".catan-board-viewport");
  const active = time => expect(board).toHaveAttribute("data-catan-time-of-day", time, { timeout: 20000 });
  const tokenStyle = () => board.evaluate(root => {
    const style = selector => getComputedStyle(root.querySelector(".catan-token:not([data-blocked]) " + selector));
    return {
      glow: style(".catan-token-glow").display,
      colors: {
        face: style(".catan-token-face").fill, edge: style(".catan-token-face").stroke,
        rim: style(".catan-token-rim").stroke,
        normal: style(".catan-number-label[data-catan-number-hot=false]").fill,
        hot: style(".catan-number-label[data-catan-number-hot=true]").fill,
      },
    };
  });
  const menu = settingsPanel(page);
  const picker = menu.getByRole("combobox", { name: "Tageszeit in 3D" });
  const close = () => menu.getByRole("button", { name: "Menü schließen" }).click();
  await page.goto(baseURL + "?mapSeed=island&defaultMapTheme=classic&defaultTimeOfDay=morning&serverNow=2026-01-10T15:59:00Z");
  await expect(view).toHaveAttribute("data-catan-view", "detailed");
  await active("morning");
  const day = await tokenStyle();
  const canvas = await page.locator(".catan-scene canvas").elementHandle();
  await openSettings(page);
  await expect(picker).toHaveValue("");
  await picker.selectOption("auto");
  await active("noon");
  await close();
  await page.clock.fastForward(65_000);
  await active("evening");
  await openSettings(page);
  await picker.selectOption("night");
  await active("night");
  const night = await tokenStyle();
  const face = luminance(night.colors.face);
  assert.equal(day.glow, "none");
  assert.notEqual(night.glow, "none");
  assert.deepEqual(night.colors, day.colors, "Night must retain the original disc, rim and numeral colors");
  assert.notEqual(night.colors.normal, night.colors.hot, "Six and eight must remain distinct");
  for (const ink of [night.colors.normal, night.colors.hot].map(luminance)) {
    assert.ok((Math.max(face, ink) + .05) / (Math.min(face, ink) + .05) >= 4.5, "Night numbers must remain legible");
  }
  await picker.selectOption("");
  await active("morning");
  assert.deepEqual(await tokenStyle(), day);
  await close();
  assert.ok(await canvas.evaluate(node => node.isConnected), "A time change must retain the camera and WebGL canvas");
  assert.equal(samples, 0, "A lobby snapshot already supplies the time");
  await selectView(page, "simple");
  await expect(view).toHaveAttribute("data-catan-view", "simple");
  await expect(view).toHaveAttribute("aria-busy", "false", { timeout: 20000 });
  await active("morning");
  await selectView(page, "map");
  await expect(view).toHaveAttribute("data-catan-view", "map");
  await expect(board).not.toHaveAttribute("data-catan-time-of-day", /.+/);
  await expect(board.locator(".catan-token")).toHaveCount(0);
  await page.goto(baseURL + "?mapSeed=island&defaultMapTheme=winter");
  await expect(view).toHaveAttribute("data-catan-view", "map");
  assert.equal(samples, 0, "2D must never query the clock");
  await selectView(page, "battery");
  await expect(view).toHaveAttribute("data-catan-view", "battery");
  await selectView(page, "detailed");
  await expect(view).toHaveAttribute("data-catan-view", "detailed");
  await active("night");
  assert.deepEqual(await tokenStyle(), night, "Automatic winter night uses the same token colors");
  assert.equal(samples, 1);
  assert.deepEqual(errors, []);
  console.log("Lobby, persönliche Tageszeit, automatischer Wechsel, lokale Serverzeit und 2D geprüft.");
} finally {
  await browser.close();
}
