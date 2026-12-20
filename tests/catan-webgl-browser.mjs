// Run against tests/catan-ux-preview.mjs. CATAN_QA_BROWSER=webkit also exercises WebKit.
import assert from "node:assert/strict";
import { chromium, expect, webkit } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";
import { selectView } from "./catan-settings-helpers.mjs";

const url = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const engine = process.env.CATAN_QA_BROWSER ?? "chromium";
const browser = await ({ chromium, webkit })[engine].launch();
const errors = [];
const renderer = (page, name) => expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", name, { timeout: 15000 });
const board = page => page.locator(".catan-board");
const view = page => page.locator("[data-catan-view]");
const canvas = page => page.locator(".catan-map-canvas");

async function open(theme = "classic") {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.counts = { drawArrays: 0, texImage2D: 0, bufferSubData: 0, compileShader: 0 };
    const api = WebGL2RenderingContext.prototype;
    for (const name in window.counts) {
      const original = api[name];
      api[name] = function (...args) {
        if (this.canvas.classList.contains("catan-map-canvas")) window.counts[name]++;
        return original.apply(this, args);
      };
    }
  });
  await page.goto(url + "?initialView=map&defaultMapTheme=" + theme + "&islandTier=7-8&mapSeed=pan");
  await renderer(page, "webgl");
  return page;
}

// Read only in the test, synchronously before the browser discards the frame.
// Compare a visible patch of the island at two known finger positions. This
// checks actual pixels and the upload budget, not physical display latency.
function movement(surface) {
  const gl = surface.getContext("webgl2");
  const viewport = surface.closest(".catan-board-viewport");
  const before = { ...window.counts };
  const rect = surface.getBoundingClientRect();
  const pixelRatio = surface.width / rect.width;
  const x = Math.round(surface.width / 2), y = Math.round(surface.height / 2);
  const read = shift => {
    const data = new Uint8Array(128 * 128 * 4);
    gl.readPixels(x - 64 + shift, y - 64, 128, 128, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return data;
  };
  const touch = (type, dx) => viewport.dispatchEvent(new PointerEvent("pointer" + type, {
    bubbles: true, pointerId: 7, pointerType: "touch", isPrimary: true,
    clientX: 160 + dx, clientY: 320, buttons: type === "up" ? 0 : 1,
  }));
  touch("down", 0);
  touch("move", 1);
  const jitter = window.counts.drawArrays - before.drawArrays;
  touch("move", 2);
  const preview = window.counts.drawArrays - before.drawArrays;
  const a = read(0);
  touch("move", 12);
  const drag = window.counts.drawArrays - before.drawArrays - preview;
  const b = read(Math.round(pixelRatio * 10));
  const c = read(0);
  let translated = 0, unmoved = 0;
  for (let i = 0; i < a.length; i++) {
    translated += Math.abs(a[i] - b[i]);
    unmoved += Math.abs(a[i] - c[i]);
  }
  const changes = Object.fromEntries(["texImage2D", "compileShader", "bufferSubData"].map(k => [k, window.counts[k] - before[k]]));
  touch("up", 12);
  return { jitter, preview, drag, changes, translated: translated / a.length, unmoved: unmoved / a.length, error: gl.getError() };
}

// Timing is a separate pass without synchronous pixel reads. These are
// animation-frame intervals on the current graphics device, not display FPS.
async function measurePan(viewport) {
  const wait = () => new Promise(requestAnimationFrame);
  const event = (type, x, y) => viewport.dispatchEvent(new PointerEvent("pointer" + type, {
    bubbles: true, pointerId: 5, pointerType: "touch", isPrimary: true,
    clientX: x, clientY: y, buttons: type === "up" ? 0 : 1,
  }));
  await new Promise(resolve => setTimeout(resolve, 750));
  const gl = viewport.querySelector(".catan-map-canvas").getContext("webgl2");
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  event("down", 185, 345);
  const start = performance.now();
  event("move", 188, 345);
  const dispatch = performance.now() - start;
  event("move", 195, 345);
  const times = [await wait()];
  for (let i = 0; i < 120; i++) {
    event("move", 185 + 65 * Math.sin(i / 10), 345 + 52 * Math.cos(i / 12));
    times.push(await wait());
  }
  event("up", 185, 345);
  const intervals = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  return { renderer, dispatch, median: intervals[59], p95: intervals[113], hz: 120000 / (times.at(-1) - times[0]) };
}

async function gestures(theme) {
  const page = await open(theme);
  await expect(board(page).locator(".catan-hex-border")).toHaveCount(43);
  await expect(board(page).locator("image, use, defs")).toHaveCount(0);
  await canvas(page).evaluate(node => { window.surface = node; });
  for (const mode of ["map", "battery"]) {
    if (mode === "battery") {
      await page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren" }).click();
      await selectView(page, mode);
      assert.ok(await canvas(page).evaluate(node => node === window.surface));
      await page.waitForTimeout(300);
      const count = await page.evaluate(() => window.counts.drawArrays);
      await page.waitForTimeout(450);
      assert.equal(await page.evaluate(() => window.counts.drawArrays), count, "battery idle redraws");
    }
    await expect(view(page)).toHaveAttribute("data-catan-view", mode);
    await renderer(page, "webgl");
    for (const zoom of [1, 6]) {
      if (zoom === 6) {
        await page.locator(".catan-board-viewport").focus();
        for (let i = 0; i < 6; i++) await page.keyboard.press("+");
        await expect.poll(async () => Number(await board(page).getAttribute("data-zoom"))).toBeCloseTo(6, 5);
      }
      const result = await canvas(page).evaluate(movement);
      console.log(engine, theme, mode, zoom, JSON.stringify(result));
      assert.equal(result.error, 0);
      assert.equal(result.jitter, 0);
      assert.ok(result.preview > 0 && result.drag > 0);
      assert.deepEqual(result.changes, { texImage2D: 0, compileShader: 0, bufferSubData: 0 });
      assert.ok(result.unmoved > 3 && result.translated < result.unmoved * .25);
      await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-interacting", "false");
      await expect(page.locator(".catan-map-layer")).toHaveCSS("transform", "none");
    }
    if (process.argv.includes("--measure")) {
      console.log("Timing", theme, mode, JSON.stringify(await page.locator(".catan-board-viewport").evaluate(measurePan)));
    }
  }
  await page.close();
}

async function lose(page) {
  await canvas(page).evaluate(node => {
    window.lose = node.getContext("webgl2").getExtension("WEBGL_lose_context");
    window.lose.loseContext();
  });
  await renderer(page, "svg");
  await expect(board(page).locator(".catan-landscape").first()).toBeVisible();
  await expect(board(page)).toHaveAttribute("data-catan-ambient-active", "false");
}
async function recover(page) {
  await canvas(page).evaluate(node => new Promise(resolve => {
    node.addEventListener("webglcontextrestored", () => resolve(), { once: true });
    window.lose.restoreContext();
  }));
}
async function pointer(page, type, dx) {
  await page.locator(".catan-board-viewport").dispatchEvent("pointer" + type, {
    pointerId: 5, pointerType: "touch", buttons: type === "up" ? 0 : 1,
    clientX: 185 + dx, clientY: 320, bubbles: true,
  });
}

async function recovery(mode) {
  const page = await open();
  await fixture(page, "setup");
  await renderer(page, "webgl");
  if (mode === "battery") await selectView(page, mode);
  await page.getByRole("button", { name: "Insel im Vollbild öffnen" }).click();
  const viewport = page.locator(".catan-board-viewport");
  await viewport.focus();
  for (let i = 0; i < 6; i++) await page.keyboard.press("+");
  await expect.poll(async () => Number(await board(page).getAttribute("data-zoom"))).toBeCloseTo(6, 5);
  const choices = page.locator("[data-catan-build-target]");
  const point = await choices.evaluateAll(nodes => nodes.map((node, id) => {
    const rect = node.firstElementChild.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    return { x, y, id };
  }).find(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-catan-build-target]")));
  assert.ok(point);
  await page.touchscreen.tap(point.x, point.y);
  const picked = choices.nth(point.id);
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  const before = await board(page).getAttribute("viewBox");
  await pointer(page, "down", 0);
  await pointer(page, "move", 29);
  await expect(viewport).toHaveAttribute("data-interacting", "true");
  await lose(page);
  await expect(viewport).toHaveAttribute("data-interacting", "false");
  await expect(board(page)).not.toHaveAttribute("viewBox", before);
  await expect.poll(async () => Number(await board(page).getAttribute("data-zoom"))).toBeCloseTo(6, 5);
  await expect(view(page)).toHaveAttribute("data-catan-view", mode);
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  await pointer(page, "up", 29);
  await choices.nth((point.id + 1) % await choices.count()).dispatchEvent("click", { detail: 1 });
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  await page.locator(".catan-placement-actions .catan-primary").click();
  await expect(page.locator("[data-catan-building-target]")).toHaveCount(1);
  const road = page.getByRole("button", { name: /^Straße auf Weg/ }).first();
  await road.press("Enter");
  await expect(road).toHaveAttribute("aria-pressed", "true");
  const camera = await board(page).getAttribute("viewBox");
  await pointer(page, "down", 0);
  await pointer(page, "move", 3);
  await recover(page);
  await page.waitForTimeout(300);
  await renderer(page, "svg");
  await pointer(page, "up", 3);
  await renderer(page, "webgl");
  await expect(board(page)).toHaveAttribute("viewBox", camera);
  await expect(road).toHaveAttribute("aria-pressed", "true");
  await expect(view(page)).toHaveAttribute("data-catan-view", mode);
  await expect(page.locator("[data-catan-building-target]")).toHaveCount(1);
  await expect(page.locator(".catan-play")).toHaveClass(/is-board-expanded/);
  await lose(page);
  await recover(page);
  await page.waitForTimeout(700);
  await renderer(page, "svg");
  await expect(road).toHaveAttribute("aria-pressed", "true");
  await page.locator(".qa-controls summary").click();
  await page.getByLabel("Perspektive").selectOption("qa-1");
  await page.locator(".qa-controls summary").click();
  await page.waitForTimeout(600);
  await renderer(page, "svg");
  await expect(view(page)).toHaveAttribute("data-catan-view", mode);
  await page.close();
  console.log(engine, mode, "loss, fallback build, restore, second loss and handoff passed");
}
async function failedRetry() {
  const page = await open();
  await lose(page);
  await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await expect(page.locator(".catan-play")).toHaveClass(/is-menu-open/);
  await canvas(page).evaluate(node => {
    window.retryCount = 0;
    node.getContext = () => { window.retryCount++; return null; };
  });
  await recover(page);
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.retryCount), 0, "No restoration under an open menu");
  await page.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.retryCount)).toBe(1);
  await canvas(page).dispatchEvent("webglcontextrestored");
  await selectView(page, "battery");
  await page.waitForTimeout(500);
  await renderer(page, "svg");
  assert.equal(await page.evaluate(() => window.retryCount), 1, "Failed restoration must not poll or retry");
  await page.close();
}

try {
  for (const theme of ["classic", "winter"]) await gestures(theme);
  for (const mode of ["map", "battery"]) await recovery(mode);
  await failedRetry();
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
