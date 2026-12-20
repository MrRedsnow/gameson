// Run against node tests/catan-ux-preview.mjs. Set CATAN_QA_BROWSER=webkit for WebKit.
import assert from "node:assert/strict";
import { chromium, expect, webkit } from "@playwright/test";
import { selectView } from "./catan-settings-helpers.mjs";

const baseURL = process.env.CATAN_QA_URL ?? "http://127.0.0.1:3002";
const engine = process.env.CATAN_QA_BROWSER ?? "chromium";
const browser = await ({ chromium, webkit })[engine].launch();
const errors = [];

// Keep the full set of SVG pan/clip checks for the automatic spare map.
function countWaterDraws() {
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...options) {
    return type === "webgl2" ? null : getContext.call(this, type, ...options);
  };
  window.qaWaterDraws = 0;
  const gl = window.WebGLRenderingContext?.prototype;
  if (!gl) return;
  const draw = gl.drawArrays;
  gl.drawArrays = function (...args) {
    if (this.canvas.classList.contains("catan-sea-surface")) window.qaWaterDraws++;
    return draw.apply(this, args);
  };
}

// Synthetic touch pointers let the same two-finger gesture run in both engines.
async function exerciseCamera(svg) {
  const initialDraws = window.qaWaterDraws;
  const viewport = svg.closest(".catan-board-viewport");
  const layer = svg.parentElement;
  const prepared = () => layer.style.willChange === "transform";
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
  function send(type, dx, dy, pointerId = 1) {
    viewport.dispatchEvent(new PointerEvent("pointer" + type, {
      bubbles: true, pointerType: "touch", pointerId, isPrimary: pointerId === 1,
      clientX: Math.round(start.x) + dx, clientY: Math.round(start.y) + dy,
      buttons: type === "down" || type === "move" ? 1 : 0,
    }));
  }
  async function touch(type, dx, dy, pointerId = 1) {
    send(type, dx, dy, pointerId);
    await frame();
  }
  const samples = [];
  function check(label, dx, dy, zoom, active) {
    const actual = measure();
    samples.push({ label, active, interacting: viewport.dataset.interacting,
      offsetError: Math.hypot(actual.x - start.x - dx, actual.y - start.y - dy),
      widthError: Math.abs(actual.width - start.width * zoom) });
  }

  // The first movement must already be applied when dispatch returns, even
  // if the next animation frame is still a full refresh interval away.
  const idleView = svg.getAttribute("viewBox");
  const idleSea = document.querySelector(".catan-sea-surface");
  const buffer = () => [idleSea.width, idleSea.height].join("x");
  const idleBuffer = buffer();
  send("down", 0, 0);
  const warm = { down: prepared() };
  send("move", 1, 0);
  check("finger jitter", 0, 0, 1, false);
  send("move", 2, 0);
  check("first touch delta", 2, 0, 1, false);
  await touch("move", 4, -3);
  check("possible tap", 4, -3, 1, false);
  const unchanged = svg.getAttribute("viewBox") === idleView && buffer() === idleBuffer;
  send("up", 4, -3);
  check("tap", 0, 0, 1, false);
  warm.tap = prepared();
  await touch("down", 0, 0);
  send("move", 5, 0);
  send("cancel", 5, 0);
  check("cancel preview", 0, 0, 1, false);
  warm.cancel = prepared();
  send("down", 0, 0);
  send("move", 3, 0);
  window.dispatchEvent(new Event("blur"));
  check("blur during preview", 0, 0, 1, false);
  warm.blur = prepared();

  await touch("down", 0, 0);
  send("move", 12, 6);
  const immediateDrag = Boolean(layer.style.transform);
  await frame();
  check("fast drag", 12, 6, 1, true);
  const beforeDrag = window.qaWaterDraws;
  // Both viewBox and CSS transforms on the SVG root can repaint the entire map.
  let writes = 0;
  const observer = new MutationObserver(records => { writes += records.length; });
  observer.observe(svg, { attributes: true, attributeFilter: ["viewBox", "style"] });
  for (let dx = 16; dx <= 40; dx += 4) {
    await touch("move", dx, dx / 2);
    check("drag " + dx, dx, dx / 2, 1, true);
  }
  observer.disconnect();
  const dragDraws = window.qaWaterDraws - beforeDrag;
  await touch("move", 400, 20);
  const limit = measure().x - start.x;
  await touch("move", 440, 20);
  check("clamped drag", limit, 20, 1, true);
  await touch("move", 40, 20);
  check("back from limit", 40, 20, 1, true);
  await touch("up", 40, 20);
  check("release", 40, 20, 1, false);
  warm.drag = prepared();

  // Pan back, then hold the first finger on the tile while spreading the second.
  await touch("down", 40, 20);
  await new Promise(resolve => setTimeout(resolve, 260));
  warm.retouch = prepared();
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

  // Inspect the temporary high-zoom clip on a short drag, a long drag and
  // a pinch out. No unpainted edge may enter the visible viewport.
  viewport.focus();
  for (let i = 0; i < 5; i++) {
    viewport.dispatchEvent(new KeyboardEvent("keydown", { key: "+", bubbles: true }));
    await frame();
  }
  const clipped = () => Boolean(layer.style.clipPath);
  const zoom = Number(svg.dataset.zoom);
  await touch("down", 0, 0);
  await touch("move", 40, 20);
  const short = clipped();
  await touch("move", 260, 20);
  const long = clipped();
  await touch("up", 260, 20);
  await touch("down", 0, 0);
  await touch("down", 80, 0, 2);
  await touch("move", 40, 0, 2);
  const pinch = clipped();
  await touch("up", 40, 0, 2);
  await touch("up", 0, 0);
  await new Promise(resolve => setTimeout(resolve, 260));
  warm.idle = prepared();
  const clip = { zoom, short, long, pinch, released: clipped() };
  return { writes, samples, unchanged, immediateDrag, warm, clip, dragDraws, totalDraws: window.qaWaterDraws - initialDraws };
}

try {
  for (const theme of ["classic", "winter"]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(countWaterDraws);
    await page.goto(baseURL + "?mapSeed=island&islandTier=7-8&defaultMapTheme=" + theme);
    const board = page.locator(".catan-board");
    const view = page.locator("[data-catan-view]");
    await expect(board.locator(".catan-hex-border")).toHaveCount(43);
    assert.equal(await board.getAttribute("data-catan-frozen"), theme === "winter" ? "true" : null);
    for (const mode of ["map", "battery"]) {
      if (mode === "battery") {
        await page.getByRole("button", { name: "Ganze Insel anzeigen und zentrieren" }).click();
        await selectView(page, mode);
      }
      await expect(view).toHaveAttribute("data-catan-view", mode);
      await expect(board).toHaveAttribute("data-zoom", "1");
      const { writes, samples, unchanged, immediateDrag, warm, clip, dragDraws, totalDraws } = await board.evaluate(exerciseCamera);
      const name = `${engine} ${theme} ${mode}`;
      assert.equal(writes, 0, name + " changed the SVG root during dragging");
      assert.ok(unchanged, name + " resized the water or changed the SVG camera during tap preview");
      assert.ok(immediateDrag, name + " deferred the first fast movement");
      assert.deepEqual(warm, { down: true, tap: false, cancel: false, blur: false, drag: true, retouch: true, idle: false }, name);
      assert.deepEqual(clip, { zoom: 6, short: true, long: false, pinch: false, released: false }, name);
      await expect(page.locator(".catan-board-viewport")).toHaveAttribute("data-renderer", "svg");
      await expect(board.locator("[data-atmosphere-kind], [data-ambient-scene]")).toHaveCount(0);
      assert.ok(await board.locator(".catan-ambient-standing-sheep").count() > 0, name + " lost the stationary sheep");
      assert.equal(totalDraws, 0, name + " drew disabled water");
      assert.equal(dragDraws, 0);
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
