// Run with tests/catan-ux-preview.mjs after building.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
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
  const menu = page.locator('[data-catan-menu-panel="uebersicht"]');
  const picker = menu.getByRole("combobox", { name: "Tageszeit in 3D" });
  const open = () => page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  const close = () => menu.getByRole("button", { name: "Menü schließen" }).click();
  await page.goto(baseURL + "?mapSeed=island&defaultMapTheme=classic&defaultTimeOfDay=morning&serverNow=2026-01-10T15:59:00Z");
  await expect(board).not.toHaveAttribute("data-catan-time-of-day", /.+/);
  await view.click();
  await view.click();
  await active("morning");
  const canvas = await page.locator(".catan-scene canvas").elementHandle();
  await open();
  await expect(picker).toHaveValue("");
  await picker.selectOption("auto");
  await active("noon");
  await close();
  await page.clock.fastForward(65_000);
  await active("evening");
  await open();
  await picker.selectOption("night");
  await active("night");
  await picker.selectOption("");
  await active("morning");
  await close();
  assert.ok(await canvas.evaluate(node => node.isConnected), "A time change must retain the camera and WebGL canvas");
  assert.equal(samples, 0, "A lobby snapshot already supplies the time");
  await view.click();
  await active("morning");
  await view.click();
  await expect(board).not.toHaveAttribute("data-catan-time-of-day", /.+/);
  await page.goto(baseURL + "?mapSeed=island&defaultMapTheme=winter");
  await expect(view).toHaveAttribute("data-catan-view", "map");
  assert.equal(samples, 0, "2D must never query the clock");
  await view.click();
  await view.click();
  await active("night");
  assert.equal(samples, 1);
  assert.deepEqual(errors, []);
  console.log("Lobby, persönliche Tageszeit, automatischer Wechsel, lokale Serverzeit und 2D geprüft.");
} finally {
  await browser.close();
}
