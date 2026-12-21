// Run against CATAN_QA_FIXTURE=catan-resource-gains.tsx node tests/catan-ux-preview.mjs.
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

const url = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const browser = await chromium.launch();
const errors = [];

// Read the actual WebGL outline on both 6 tiles, independent of the SVG hit areas.
async function outlines(page) {
  return page.locator(".catan-map-canvas").evaluate(canvas => {
    const gl = canvas.getContext("webgl2");
    const bounds = canvas.getBoundingClientRect();
    const scale = canvas.width / bounds.width;
    const winter = !!canvas.closest('[data-catan-theme="winter"]');
    return [1, 9].map(id => {
      const field = document.querySelectorAll(".catan-hex-border")[id];
      const rect = field.getBoundingClientRect();
      const blocked = field.parentElement.querySelector("title").textContent.includes("blockiert");
      const [r, g, b] = blocked ? [243, 184, 162] : winter ? [233, 249, 255] : [255, 240, 166];
      const w = Math.round(rect.width * scale), h = Math.round(rect.height * scale);
      const data = new Uint8Array(w * h * 4);
      gl.readPixels(Math.round((rect.left - bounds.left) * scale), Math.round((bounds.bottom - rect.bottom) * scale),
        w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
      let hits = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 6) hits++;
      }
      return hits;
    });
  });
}

async function roll(view, scenario, reduced = false) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: reduced ? "reduce" : "no-preference" });
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(classic => {
    if (classic) localStorage.setItem("catan-winter-enabled", "false");
    // Permit reading the completed frame while Playwright's clock is paused.
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, options) {
      if (type === "webgl2" && this.classList.contains("catan-map-canvas")) options = { ...options, preserveDrawingBuffer: true };
      return original.call(this, type, options);
    };
  }, view === "battery");
  await page.goto(url + "?initialView=" + view);
  if (scenario !== "production") {
    await page.locator(".qa-controls summary").click();
    await page.getByLabel("Szenario").selectOption(scenario);
    await page.locator(".qa-controls summary").click();
  }
  await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", "webgl");
  await expect(page.locator("[data-catan-view]")).toHaveAttribute("data-catan-view", view);
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 700));
  const flights = page.locator(".catan-resource-flight svg");
  const total = page.locator(".catan-hand-total b");
  const expected = scenario === "blocked" ? ["wool"] : ["wood", "wool", "wood"];
  const before = await outlines(page);
  await page.getByRole("button", { name: "Würfeln", exact: true }).evaluate(button => button.click());
  await page.clock.fastForward(reduced ? 710 : 1680);
  await expect(page.locator(".catan-dice-overlay")).toHaveCount(1);
  await expect(flights).toHaveCount(0);
  if (view === "battery") await page.locator(".catan-board-viewport").press("+");
  await page.clock.fastForward(reduced ? 200 : 710);
  await expect(page.locator(".catan-dice-overlay")).toHaveCount(0);
  await page.clock.fastForward(20);
  if (!reduced) {
    const distance = await flights.first().evaluate(icon => {
      const start = icon.getBoundingClientRect();
      const field = document.querySelectorAll(".catan-hex-border")[icon.dataset.resource === "wood" ? 1 : 9].getBoundingClientRect();
      return Math.hypot(start.x + start.width / 2 - field.x - field.width / 2, start.y + start.height / 2 - field.y - field.height / 2);
    });
    assert.ok(distance < 4, `First receipt launched ${distance}px from its field`);
  }
  await page.clock.fastForward(245);
  const lit = await outlines(page);
  assert.ok(lit.every((count, i) => count > before[i] + 50), `Missing ${view} outlines: ${before} → ${lit}`);
  assert.deepEqual(await flights.evaluateAll(nodes => nodes.map(node => node.dataset.resource)), reduced ? [] : expected);
  if (!reduced) await expect(total).toHaveText("25");
  await page.clock.fastForward(1000);
  await expect(total).toHaveText(String(25 + expected.length));
  await expect(flights).toHaveCount(0);
  const after = await outlines(page);
  assert.ok(after.every((count, i) => count < lit[i] - 50));
  await page.close();
  console.log(view, scenario, reduced ? "reduced motion" : "flights", { before, lit, after });
}

try {
  await roll("map", "production");
  await roll("battery", "blocked");
  await roll("map", "production", true);
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
