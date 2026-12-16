// Run against node tests/catan-ux-preview.mjs. Set CATAN_QA_BROWSER=webkit for WebKit.
import assert from "node:assert/strict";
import { chromium, expect, webkit } from "@playwright/test";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const engine = process.env.CATAN_QA_BROWSER ?? "chromium";
const browser = await ({ chromium, webkit })[engine].launch();
const errors = [];

// Synthetic touch pointers let the same two-finger gesture run in both engines.
async function exerciseCamera(svg) {
  const viewport = svg.closest(".catan-board-viewport");
  const tiles = svg.querySelectorAll(".catan-hex-border");
  const tile = tiles[Math.floor(tiles.length / 2)];
  const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await document.fonts.ready;
  await frame();
  const measure = () => {
    const rect = tile.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, width: rect.width };
  };
  const start = measure();
  async function touch(type, dx, dy, pointerId = 1) {
    viewport.dispatchEvent(new PointerEvent("pointer" + type, {
      bubbles: true, pointerType: "touch", pointerId, isPrimary: pointerId === 1,
      clientX: Math.round(start.x) + dx, clientY: Math.round(start.y) + dy,
      buttons: type === "down" || type === "move" ? 1 : 0,
    }));
    await frame();
  }
  const samples = [];
  function check(label, dx, dy, zoom, active) {
    const actual = measure();
    samples.push({ label, active, interacting: viewport.dataset.interacting,
      offsetError: Math.hypot(actual.x - start.x - dx, actual.y - start.y - dy),
      widthError: Math.abs(actual.width - start.width * zoom) });
  }

  await touch("down", 0, 0);
  await touch("move", 12, 6);
  // Both viewBox and CSS transforms on the SVG root can repaint the entire map.
  let writes = 0;
  const observer = new MutationObserver(records => { writes += records.length; });
  observer.observe(svg, { attributes: true, attributeFilter: ["viewBox", "style"] });
  for (let dx = 16; dx <= 40; dx += 4) {
    await touch("move", dx, dx / 2);
    check("drag " + dx, dx, dx / 2, 1, true);
  }
  observer.disconnect();
  await touch("up", 40, 20);
  check("release", 40, 20, 1, false);

  // Pan back, then hold the first finger on the tile while spreading the second.
  await touch("down", 40, 20);
  await touch("move", 24, 12);
  await touch("move", 0, 0);
  await touch("down", 64, 0, 2);
  check("second finger joins", 0, 0, 1, true);
  await touch("move", 96, 0, 2);
  check("pinch", 0, 0, 1.5, true);
  await touch("up", 96, 0, 2);
  check("second finger lifts", 0, 0, 1.5, true);
  await touch("move", -18, 12);
  check("continue pan", -18, 12, 1.5, true);
  await touch("cancel", -18, 12);
  check("cancel", -18, 12, 1.5, false);
  await touch("down", -18, 12);
  await touch("move", 12, -6);
  await touch("up", 12, -6);
  check("drag after cancel", 12, -6, 1.5, false);
  return { writes, samples };
}

try {
  for (const theme of ["classic", "winter"]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(baseURL + "?mapSeed=island&islandTier=7-8&defaultMapTheme=" + theme);
    const board = page.locator(".catan-board");
    const view = page.locator("[data-catan-view]");
    await expect(board.locator(".catan-hex-border")).toHaveCount(43);
    assert.equal(await board.getAttribute("data-catan-frozen"), theme === "winter" ? "true" : null);
    for (const mode of ["map", "battery"]) {
      if (mode === "battery") {
        await page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren" }).click();
        await view.click();
      }
      await expect(view).toHaveAttribute("data-catan-view", mode);
      await expect(board).toHaveAttribute("data-zoom", "1");
      const { writes, samples } = await board.evaluate(exerciseCamera);
      const name = `${engine} ${theme} ${mode}`;
      assert.equal(writes, 0, name + " changed the SVG root during dragging");
      for (const sample of samples) {
        const label = name + " " + sample.label;
        assert.equal(sample.interacting, String(sample.active), label);
        assert.ok(sample.offsetError < 1, `${label} moved the tile off target by ${sample.offsetError}px`);
        assert.ok(sample.widthError < 1, `${label} missed the expected tile width by ${sample.widthError}px`);
      }
      console.log(name + " passed");
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
