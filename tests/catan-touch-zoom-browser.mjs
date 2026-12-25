// Run against node tests/catan-ux-preview.mjs after building.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const browser = await chromium.launch();
const errors = [];

async function check(viewport, view, renderer) {
  const page = await browser.newPage({ viewport, hasTouch: true, isMobile: true });
  page.on("pageerror", error => errors.push(error.message));
  if (renderer === "svg") await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type === "webgl2" ? null : getContext.call(this, type, ...args);
    };
  });
  await page.addInitScript(view => localStorage.setItem("catan-island-view", view), view);
  await page.goto(baseURL);
  await fixture(page, "setup");
  await page.locator(".qa-controls summary").click();
  await page.getByLabel("Lokales Spiel").check();
  await page.locator(".qa-controls summary").click();
  const map = page.locator(".catan-board-viewport");
  const board = page.locator(".catan-board");
  await expect(map).toHaveAttribute("data-renderer", renderer, { timeout: 20000 });
  const settings = page.locator("[data-catan-view]");
  await expect(settings).toHaveAttribute("data-catan-view", view);
  await expect(settings).toHaveAttribute("aria-busy", "false");
  if (renderer === "3d") await expect(page.locator(".catan-scene canvas")).toBeVisible();
  await expect(board).toHaveAttribute("data-zoom", "1");
  // Start directly on a settlement target so a leaked tap would select it.
  const spots = page.locator("[data-catan-build-target] > circle:first-child");
  const point = await spots.evaluateAll(nodes => nodes.map((node, id) => {
    const box = node.getBoundingClientRect();
    return { id, x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  }).sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2))
    .find(({ x, y }) => document.elementFromPoint(x, y)?.closest("[data-catan-build-target]")));
  assert.ok(point, "Expected a reachable settlement spot");
  const { x, y, id } = point;
  const cdp = await page.context().newCDPSession(page);
  const send = (type, dy = 0) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x, y: y + dy }],
  });
  const zoom = async () => Number(await board.getAttribute("data-zoom"));
  const ping = page.locator(".catan-map-ping-toggle");
  for (const dy of [70, -70]) {
    if (dy < 0) await ping.tap();
    const before = await zoom();
    await page.touchscreen.tap(x - 3, y);
    await send("touchStart");
    await send("touchMove", dy);
    await expect(map).toHaveAttribute("data-interacting", "true");
    await send("touchEnd");
    await expect(map).toHaveAttribute("data-interacting", "false");
    if (dy > 0) await expect.poll(zoom).toBeGreaterThan(before);
    else await expect.poll(zoom).toBeLessThan(before);
    const box = await spots.nth(id).boundingBox();
    assert.ok(Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y) < 2, "Zoom moved the anchor");
    // Let the single-tap delay expire before ruling out a stray selection.
    await page.waitForTimeout(400);
    await expect(page.locator('[data-catan-build-target][aria-pressed="true"]')).toHaveCount(0);
    if (dy < 0) {
      await expect(ping).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator(".catan-map-ping")).toHaveCount(0);
      await page.touchscreen.tap(x, y);
      await expect(page.locator(".catan-map-ping")).toHaveCount(1);
    }
  }
  await page.touchscreen.tap(x, y);
  await expect(page.locator('[data-catan-build-target][aria-pressed="true"]')).toHaveCount(1);
  await page.close();
  console.log(view, renderer, viewport, "double-tap drag passed");
}

try {
  await check({ width: 390, height: 844 }, "map", "webgl");
  await check({ width: 1024, height: 768 }, "battery", "svg");
  await check({ width: 390, height: 844 }, "simple", "3d");
  await check({ width: 1024, height: 768 }, "detailed", "3d");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
