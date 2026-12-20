// Optional real-browser QA. Frozen builds keep before/after assets and CSS isolated.
// node tests/catan-refinement-performance.mjs freeze baseline
// node tests/catan-refinement-performance.mjs measure baseline
// node tests/catan-refinement-performance.mjs freeze final
// node tests/catan-refinement-performance.mjs measure final
// node tests/catan-refinement-performance.mjs compare baseline final
// node tests/catan-refinement-performance.mjs serve baseline [port]
// With node tests/catan-ux-preview.mjs running on CATAN_QA_PORT (default 3002):
// node tests/catan-refinement-performance.mjs measure-3d live --quick
// Omit --quick for all island sizes. Replace live with a frozen snapshot name
// for a production bundle. The separate report is measurements-3d.json.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
import { fixture } from "./catan-layout-browser.mjs";
import { openSettings, selectView } from "./catan-settings-helpers.mjs";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, ".wrangler/catan-refinement");
const detailStyles = ["resource-feedback.css", "event-notice.css", "board-effects.css", "ambient-island.css"];
const sizes = [[390, 844], [1440, 1000]];
const durationMs = 6000;
const runs = 3;
const randomSeed = 0xCA7A2026;
const quick = process.argv.includes("--quick");
const [command = "measure", name = command === "measure-3d" ? "live" : "baseline", other = "final"] = process.argv.slice(2).filter(arg => arg !== "--quick");
assert.match(name, /^[a-z0-9-]+$/, "Use a simple snapshot name.");
const dir = resolve(output, name);
const percentile = (values, fraction) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * fraction)] ?? 0;

async function freeze() {
  await mkdir(dir, { recursive: true });
  await assert.rejects(stat(resolve(dir, "frozen.json")), { code: "ENOENT" }, "A frozen snapshot must never be overwritten.");
  await cp(resolve(root, "public/catan"), resolve(dir, "catan"), { recursive: true });
  await cp(resolve(root, "app/catan/catan.css"), resolve(dir, "catan.css"));
  for (const style of detailStyles) await cp(resolve(root, "components/catan", style), resolve(dir, style));
  // The compiled global stylesheet must be identical for the comparison.
  let globalCss = "baseline/base.css";
  if (name === "baseline") {
    const cssDir = resolve(root, "dist/client/_next/static/css");
    globalCss = (await readdir(cssDir)).find((file) => file.startsWith("index."));
    assert.ok(globalCss, "Build the application once before freezing the baseline.");
    await cp(resolve(cssDir, globalCss), resolve(dir, "base.css"));
  } else await cp(resolve(output, "baseline/base.css"), resolve(dir, "base.css"));
  await build({ entryPoints: [resolve(root, "tests/fixtures/catan-ux.tsx")], outfile: resolve(dir, "app.js"), bundle: true, platform: "browser", format: "esm", jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, minify: true, logLevel: "warning" });
  await writeFile(resolve(dir, "index.html"), `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Catan refinement QA</title><link rel="stylesheet" href="/base.css"><link rel="stylesheet" href="/catan.css">${detailStyles.map((style) => `<link rel="stylesheet" href="/${style}">`).join("")}<style>.qa-controls{position:fixed;z-index:200;right:4px;top:0;color:#fff;background:#334;padding:4px;font:12px Arial}.qa-controls label{display:grid;gap:8px}.qa-controls select{background:#223;padding:8px}body{margin:0}</style></head><body><div id="root"></div><script type="module" src="/app.js"></script></body></html>`);
  await writeFile(resolve(dir, "frozen.json"), JSON.stringify({ frozenAt: new Date().toISOString(), globalCss, node: process.version }, null, 2));
  console.log(`Frozen ${name}: ${dir}`);
}

async function serve(port = 0) {
  await stat(resolve(dir, "frozen.json"));
  const server = createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, "http://127.0.0.1").pathname;
      const file = resolve(dir, pathname === "/" ? "index.html" : `.${pathname}`);
      if (!file.startsWith(`${dir}${sep}`)) { res.writeHead(403).end(); return; }
      const content = await readFile(file);
      const types = { html: "text/html", js: "text/javascript", css: "text/css", png: "image/png", jpg: "image/jpeg", webp: "image/webp", glb: "model/gltf-binary", json: "application/json" };
      res.setHeader("Content-Type", types[file.split(".").at(-1)] ?? "application/octet-stream");
      res.setHeader("Cache-Control", "no-store");
      res.end(content);
    } catch (error) { res.writeHead(error.code === "ENOENT" ? 404 : 500).end(error.message); }
  });
  await new Promise((done, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", done); });
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

async function observeFrames(page) {
  await page.evaluate(() => {
    const state = { start: performance.now(), frames: [], tasks: [], renders: [], cancelled: false };
    window.catanPerformanceSample = state;
    // Three.js can skip browser frames. Count one GL submission per browser
    // frame, coalescing shadow and main passes. This is not a GPU fence.
    const gl = document.querySelector(".catan-scene canvas")?.getContext("webgl2");
    if (gl) {
      const clear = gl.clear;
      gl.clear = function(mask) {
        if (state.rendered !== state.frames.length) {
          state.rendered = state.frames.length;
          state.renders.push(performance.now());
        }
        return clear.call(this, mask);
      };
      state.restore = () => { delete gl.clear; };
    }
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
      state.observer = new PerformanceObserver((list) => state.tasks.push(...list.getEntries().map((entry) => ({ start: entry.startTime, duration: entry.duration }))));
      state.observer.observe({ type: "longtask" });
    }
    const frame = (time) => { if (state.cancelled) return; state.frames.push(time); state.raf = requestAnimationFrame(frame); };
    state.raf = requestAnimationFrame(frame);
  });
}

async function sample(page, scenario) {
  await fixture(page, scenario === "menu" ? "history" : "rich");
  await page.waitForTimeout(800);
  await observeFrames(page);
  const began = Date.now();
  if (scenario === "pan-zoom") {
    const board = page.locator(".catan-board");
    for (let round = 0; round < 5; round++) {
      const viewport = await page.locator(".catan-board-viewport").boundingBox();
      const x = viewport.x + viewport.width * .45, y = viewport.y + viewport.height * .4;
      await page.mouse.move(x, y);
      const beforeZoomIn = await board.getAttribute("data-zoom");
      await page.mouse.wheel(0, -150);
      await expect(board).not.toHaveAttribute("data-zoom", beforeZoomIn);
      await page.mouse.down();
      await page.mouse.move(x + viewport.width * .12, y + viewport.height * .08, { steps: 16 }); await page.mouse.up();
      const beforeZoomOut = await board.getAttribute("data-zoom");
      await page.mouse.wheel(0, 150);
      await expect(board).not.toHaveAttribute("data-zoom", beforeZoomOut);
    }
  } else if (scenario === "menu") {
    for (let round = 0; round < 5; round++) {
      await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
      const panel = page.locator('[data-catan-menu-panel="uebersicht"]');
      const historyLink = panel.getByRole("button", { name: "Spielverlauf", exact: true });
      if (await historyLink.count()) await historyLink.click();
      await expect(panel.getByRole("heading", { name: "Spielverlauf", exact: true })).toBeVisible();
      const body = panel.locator(".catan-screen-body");
      assert.ok(await body.evaluate((element) => element.scrollHeight > element.clientHeight + 100), "The menu workload needs a long scrollable history.");
      await body.evaluate((element) => { element.scrollTop = 0; });
      await body.hover();
      await page.mouse.wheel(0, 500); await page.waitForTimeout(200);
      assert.ok(await body.evaluate((element) => element.scrollTop > 0), "The history must actually scroll during the workload.");
      await page.mouse.wheel(0, -500); await page.waitForTimeout(200);
      await panel.getByRole("button", { name: "Menü schließen", exact: true }).click();
    }
  }
  await page.waitForTimeout(Math.max(0, durationMs - (Date.now() - began)));
  return finishSample(page, scenario);
}

async function finishSample(page, scenario) {
  const raw = await page.evaluate(() => {
    const state = window.catanPerformanceSample;
    state.tasks.push(...(state.observer?.takeRecords() ?? []).map((entry) => ({ start: entry.startTime, duration: entry.duration })));
    state.cancelled = true; cancelAnimationFrame(state.raf); state.observer?.disconnect();
    state.restore?.();
    delete window.catanPerformanceSample;
    const intervals = state.frames.slice(1).map((time, index) => time - state.frames[index]);
    const renders = state.renders.slice(1).map((time, index) => time - state.renders[index]);
    const tasks = state.tasks.filter((task) => task.start >= state.start);
    return { intervals, renders, duration: performance.now() - state.start, tasks, gameId: window.catanQaDeterminism?.uuids.at(-2), longTasksSupported: PerformanceObserver.supportedEntryTypes.includes("longtask") };
  });
  const median = percentile(raw.intervals, .5);
  if (scenario === "3d") {
    // Slow software WebGL is itself a useful measurement. Never report
    // browser refresh cadence as scene FPS, even if a run is GPU-bound.
    assert.ok(raw.renders.length > 0 && raw.intervals.length > 0, "The scene must repaint during interaction.");
    return { durationMs: raw.duration, browserFrames: raw.intervals.length + 1, medianMs: median, p95Ms: percentile(raw.intervals, .95),
      sceneFrames: raw.renders.length + 1, sceneMedianMs: percentile(raw.renders, .5), sceneP95Ms: percentile(raw.renders, .95),
      longTaskCount: raw.tasks.length, longTaskMaxMs: Math.max(0, ...raw.tasks.map(task => task.duration)) };
  }
  assert.ok(raw.intervals.length >= 100, "At least 100 browser frames are required per run.");
  // Approximation against the browser's refresh cadence, not a GPU present counter.
  const estimatedDropped = raw.intervals.reduce((sum, interval) => sum + Math.max(0, Math.round(interval / median) - 1), 0);
  return { scenario, gameId: raw.gameId, durationMs: raw.duration, frames: raw.intervals.length, medianMs: median, p95Ms: percentile(raw.intervals, .95), estimatedDroppedFrames: estimatedDropped, estimatedDroppedPercent: 100 * estimatedDropped / (raw.intervals.length + estimatedDropped), longTaskCount: raw.tasks.length, longTaskTotalMs: raw.tasks.reduce((sum, task) => sum + task.duration, 0), longTaskMaxMs: Math.max(0, ...raw.tasks.map((task) => task.duration)), longTasksSupported: raw.longTasksSupported };
}

async function inventory(page, requests) {
  const imageRequests = requests.filter(path => path.startsWith("/catan/") && /\.(?:png|jpe?g|webp|avif|svg)$/i.test(path));
  const paths = [...new Set(imageRequests)].sort();
  const images = [];
  for (const path of paths) {
    const content = await readFile(resolve(dir, `.${path}`));
    const dimensions = await page.evaluate(async (path) => { const image = new Image(); image.src = path; await image.decode(); return { width: image.naturalWidth, height: image.naturalHeight }; }, path);
    images.push({ path, bytes: content.byteLength, sha256: createHash("sha256").update(content).digest("hex"), ...dimensions });
  }
  return { requests: requests.filter((path) => path.startsWith("/catan/")), imageRequests: imageRequests.length, uniqueImages: images.length, images, imageBytes: images.reduce((sum, image) => sum + image.bytes, 0) };
}

function seedScene(seed) {
  const state = { random: seed, uuids: [] };
  window.catanQaDeterminism = state;
  Object.defineProperty(crypto, "randomUUID", { value: () => {
    const id = `00000000-0000-4000-8000-${(state.uuids.length + 1).toString(16).padStart(12, "0")}`;
    state.uuids.push(id); return id;
  } });
  Math.random = () => { state.random = (Math.imul(1664525, state.random) + 1013904223) >>> 0; return state.random / 0x100000000; };
}

async function measure() {
  const { server, url } = await serve();
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const report = { snapshot: name, measuredAt: new Date().toISOString(), browser: browser.version(), headless: true, reducedMotion: "no-preference", deviceScaleFactor: 1, randomSeed, uuidSequence: "00000000-0000-4000-8000-000000000001", durationMs, runs, environment: {}, samples: [], inventory: {} };
    for (const [width, height] of sizes) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: width < 1024, reducedMotion: "no-preference" });
      await page.addInitScript(seedScene, randomSeed);
      const requests = [], errors = [];
      page.on("request", (request) => requests.push(new URL(request.url()).pathname));
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(url + "/?initialView=map&defaultMapTheme=classic"); await expect(page.locator(".catan-board")).toBeVisible();
      await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((image) => image.decode().catch(() => {}))); });
      await expect(page.locator(".catan-world-sea")).toHaveAttribute("data-catan-sea-ready", "true");
      await page.waitForTimeout(2000);
      const size = `${width}x${height}`;
      const environment = await page.evaluate(() => {
        const canvas = document.querySelector(".catan-sea-surface"), gl = canvas.getContext("webgl"), debug = gl.getExtension("WEBGL_debug_renderer_info");
        return { canvasCount: document.querySelectorAll(".catan-sea-surface").length, seaWidth: canvas.width, seaHeight: canvas.height, renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), userAgent: navigator.userAgent, coarsePointer: matchMedia("(pointer: coarse)").matches, deviceScaleFactor: devicePixelRatio };
      });
      assert.equal(environment.canvasCount, 1);
      assert.ok(environment.seaWidth * environment.seaHeight <= (width < 1024 ? 450000 : 1000000));
      report.environment[size] = environment;
      // Take the request inventory before dimension decoding adds cache revalidation.
      report.inventory[size] = await inventory(page, [...requests]);
      for (let run = 1; run <= runs; run++) for (const scenario of ["idle", "pan-zoom", "menu"]) {
        const result = { size, run, ...await sample(page, scenario) };
        report.samples.push(result);
        console.log(`${name} ${size} ${scenario} run ${run}: median ${result.medianMs.toFixed(2)} ms, p95 ${result.p95Ms.toFixed(2)} ms, estimated drops ${result.estimatedDroppedPercent.toFixed(2)}%, long tasks ${result.longTaskCount}`);
      }
      await fixture(page, "rich");
      for (const expanded of [false, true]) {
        if (expanded) await page.getByRole("button", { name: "Insel im Vollbild öffnen", exact: true }).click();
        for (const menu of ["insel", "bauen", "karten", "handel", "uebersicht"]) {
          if (menu !== "insel") await page.locator(`[data-catan-menu-trigger="${menu}"]`).click();
          await page.screenshot({ path: resolve(dir, `${size}-${expanded ? "expanded" : "normal"}-${menu}.png`), style: ".qa-controls { visibility:hidden!important; }" });
          if (menu !== "insel") await page.locator(`[data-catan-menu-panel="${menu}"]`).getByRole("button", { name: "Menü schließen", exact: true }).click();
        }
      }
      assert.deepEqual(errors, [], "Browser errors");
      await page.close();
    }
    await writeFile(resolve(dir, "measurements.json"), JSON.stringify(report, null, 2));
    console.log(`Saved ${dir}/measurements.json`);
  } finally { await browser?.close(); await new Promise((done) => server.close(done)); }
}

async function sceneBuffer(canvas) {
  const buffer = await canvas.evaluate(element => {
    const gl = element.getContext("webgl2");
    if (!gl || gl.isContextLost()) throw new Error("Missing WebGL2 scene context.");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight;
    const samples = gl.getParameter(gl.SAMPLES);
    const bits = [gl.RED_BITS, gl.GREEN_BITS, gl.BLUE_BITS, gl.ALPHA_BITS, gl.DEPTH_BITS, gl.STENCIL_BITS].map(key => gl.getParameter(key));
    // Estimated storage of this drawing buffer only. Textures, shadow maps,
    // driver alignment and swap-chain copies are not observable through WebGL.
    const estimatedBytes = width * height * Math.max(1, samples) * bits.reduce((a, b) => a + b) / 8;
    return { renderer, width, height, pixels: width * height, samples, rgbaDepthStencilBits: bits, estimatedBytes };
  });
  assert.ok(buffer.pixels > 0 && buffer.estimatedBytes > 0);
  return buffer;
}

async function exerciseScene(page) {
  const board = page.locator(".catan-board");
  const box = await board.boundingBox();
  const x = box.x + box.width * .45, y = box.y + box.height * .45;
  await page.mouse.move(x, y);
  await observeFrames(page);
  await page.waitForTimeout(quick ? 750 : durationMs);
  // End-to-end automation latency, including event delivery and DOM feedback.
  const start = performance.now();
  await page.mouse.wheel(0, -180);
  await expect(board).not.toHaveAttribute("data-zoom", "1");
  const zoomMs = performance.now() - start;
  const from = await board.getAttribute("viewBox");
  await page.mouse.down();
  await page.mouse.move(x + box.width * .11, y + box.height * .07, { steps: quick ? 3 : 12 });
  await page.mouse.up();
  await expect(board).not.toHaveAttribute("viewBox", from);
  await page.locator(".catan-map-overview").click();
  await expect(board).toHaveAttribute("data-zoom", "1");
  const navigationMs = performance.now() - start;
  const panel = page.locator('[data-catan-menu-panel="uebersicht"]');
  await page.locator('[data-catan-menu-trigger="uebersicht"]').click();
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Menü schließen", exact: true }).click();
  await expect(panel).toBeHidden();
  const menuMs = performance.now() - start - navigationMs;
  await expect(board).toHaveAttribute("data-catan-3d", "true");
  return { zoomMs, navigationMs, menuMs, ...await finishSample(page, "3d") };
}

async function measureScene(browser, url, width, height, tier, theme) {
  const mobile = width < 1024;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, reducedMotion: "no-preference" });
  const session = await page.context().newCDPSession(page);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const result = { width, height, deviceScaleFactor: mobile ? 2 : 1, tier, theme, modes: {} };
  const button = page.locator("[data-catan-view]");
  const canvas = page.locator(".catan-scene canvas");
  const heap = async () => {
    await session.send("HeapProfiler.collectGarbage");
    return session.send("Runtime.getHeapUsage");
  };
  try {
    await page.addInitScript(seedScene, randomSeed);
    await page.goto(url + "/?" + new URLSearchParams({ initialView: "map", defaultMapTheme: theme, islandTier: tier }));
    await expect(button).toHaveAttribute("data-catan-view", "map");
    await expect(page.locator(".catan-hex-border")).toHaveCount({ "3-4": 19, "5-6": 29, "7-8": 43 }[tier]);
    assert.equal(await page.locator(".catan-play").getAttribute("data-catan-theme"), theme === "winter" ? "winter" : null);
    result.beforeHeap = await heap();
    await selectView(page, "battery");
    await expect(button).toHaveAttribute("data-catan-view", "battery");
    for (const mode of ["detailed", "simple"]) {
      const settings = await openSettings(page);
      const start = performance.now();
      await settings.locator(`[data-catan-view-option="${mode}"]`).click();
      await expect(button).toHaveAttribute("data-catan-view", mode);
      await expect(button).toHaveAttribute("aria-busy", "false", { timeout: 30000 });
      await expect(canvas).toBeVisible();
      await expect(page.locator(".catan-board")).toHaveAttribute("data-catan-3d", "true");
      const readyMs = performance.now() - start;
      await settings.getByRole("button", { name: "Menü schließen", exact: true }).click();
      const buffer = await sceneBuffer(canvas);
      const maxPixels = mode === "detailed" ? 3400000 : 950000;
      // One pixel of rounding per axis is permitted at the dynamic resolution cap.
      assert.ok(buffer.pixels <= maxPixels + buffer.width + buffer.height, "Scene exceeded the drawing-buffer budget.");
      const samples = [];
      for (let run = 1; run <= runs; run++) {
        const sample = { run, ...await exerciseScene(page), heap: await session.send("Runtime.getHeapUsage") };
        samples.push(sample);
        console.log(`${width}x${height} ${tier} ${theme} ${mode} ${run}/${runs}: scene p50/p95 ${sample.sceneMedianMs.toFixed(1)}/${sample.sceneP95Ms.toFixed(1)} ms, ${buffer.pixels} px, heap ${(sample.heap.usedSize / 1048576).toFixed(1)} MiB`);
      }
      result.modes[mode] = { readyMs, buffer, samples, retainedHeap: await heap() };
    }
    await selectView(page, "map");
    await expect(button).toHaveAttribute("data-catan-view", "map");
    await expect(canvas).toHaveCount(0);
    result.afterHeap = await heap();
    assert.deepEqual(errors, [], "Browser errors");
    return result;
  } finally { await page.close(); }
}

async function measure3d() {
  const host = name === "live" ? { url: "http://127.0.0.1:" + Number(process.env.CATAN_QA_PORT ?? 3002) } : await serve();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ["--enable-unsafe-swiftshader"] });
    const report = { snapshot: name, measuredAt: new Date().toISOString(), browser: browser.version(), randomSeed, quick, runs, cases: [] };
    await mkdir(dir, { recursive: true });
    const path = resolve(dir, "measurements-3d.json");
    for (const [width, height] of sizes) for (const tier of quick ? ["7-8"] : ["3-4", "5-6", "7-8"]) {
      for (const theme of ["classic", "winter"]) {
        report.cases.push(await measureScene(browser, host.url, width, height, tier, theme));
        await writeFile(path, JSON.stringify(report, null, 2));
      }
    }
    console.log("Saved " + path);
  } finally {
    await browser?.close();
    if (host.server) await new Promise(done => host.server.close(done));
  }
}

async function compare() {
  assert.match(other, /^[a-z0-9-]+$/);
  const baseline = JSON.parse(await readFile(resolve(dir, "measurements.json"), "utf8"));
  const final = JSON.parse(await readFile(resolve(output, other, "measurements.json"), "utf8"));
  for (const property of ["browser", "headless", "reducedMotion", "deviceScaleFactor", "randomSeed", "uuidSequence", "durationMs", "runs"]) assert.equal(final[property], baseline[property], `Comparison environment ${property} changed.`);
  const rows = [], failures = [];
  for (const size of Object.keys(baseline.environment)) {
    assert.deepEqual(final.environment[size], baseline.environment[size], `${size}: browser/sea environment changed.`);
    assert.equal(final.inventory[size].imageRequests, baseline.inventory[size].imageRequests, `${size}: image request count increased.`);
    assert.equal(final.inventory[size].uniqueImages, baseline.inventory[size].uniqueImages, `${size}: image count changed.`);
    assert.ok(final.inventory[size].imageBytes <= baseline.inventory[size].imageBytes, `${size}: compressed image budget increased.`);
    const canonical = (path) => path.replace(/-v\d+\./, ".");
    const dimensions = (report) => report.inventory[size].images.map((image) => ({ path: canonical(image.path), width: image.width, height: image.height }));
    assert.deepEqual(dimensions(final), dimensions(baseline), `${size}: image dimensions changed.`);
    for (const scenario of ["idle", "pan-zoom", "menu"]) {
      const before = baseline.samples.filter((sample) => sample.size === size && sample.scenario === scenario);
      const after = final.samples.filter((sample) => sample.size === size && sample.scenario === scenario);
      assert.equal(before.length, runs); assert.equal(after.length, runs);
      assert.deepEqual(after.map((sample) => sample.gameId), before.map((sample) => sample.gameId), `${size} ${scenario}: seeded game/ambient identifiers changed.`);
      const row = { size, scenario, metrics: {} };
      for (const metric of ["medianMs", "p95Ms", "estimatedDroppedPercent", "longTaskCount", "longTaskTotalMs", "longTaskMaxMs"]) {
        const old = percentile(before.map((sample) => sample[metric]), .5), current = percentile(after.map((sample) => sample[metric]), .5);
        // Timing allowance is the approved max(1 ms, 5%). Discrete drop/task
        // counts have no extra absolute timing allowance.
        const allowance = metric.endsWith("Ms") ? Math.max(1, old * .05) : old * .05;
        const repeats = after.filter((sample) => sample[metric] > old + allowance).length;
        const passed = current <= old + allowance || repeats < 2;
        row.metrics[metric] = { before: old, after: current, allowance, repeats, passed };
        if (!passed) failures.push(`${size} ${scenario} ${metric}: ${old.toFixed(2)} -> ${current.toFixed(2)} (allowance ${allowance.toFixed(2)}; ${repeats}/3 regressions)`);
      }
      rows.push(row);
    }
  }
  const comparison = { baseline: name, final: other, comparedAt: new Date().toISOString(), passed: !failures.length, failures, rows };
  await writeFile(resolve(output, "comparison.json"), JSON.stringify(comparison, null, 2));
  for (const row of rows) {
    const show = (metric) => `${row.metrics[metric].before.toFixed(2)} -> ${row.metrics[metric].after.toFixed(2)}`;
    console.log(`${row.size} ${row.scenario}: median ${show("medianMs")} ms, p95 ${show("p95Ms")} ms, estimated drops ${show("estimatedDroppedPercent")}%, long tasks ${show("longTaskCount")}`);
  }
  console.log(`Saved ${output}/comparison.json: ${comparison.passed ? "passed" : "failed"}`);
  if (failures.length) console.error(failures.join("\n"));
  assert.deepEqual(failures, [], "Repeated performance regressions exceed the approved tolerance.");
}

if (command === "freeze") await freeze();
else if (command === "measure") await measure();
else if (command === "measure-3d") await measure3d();
else if (command === "compare") await compare();
else if (command === "serve") {
  const { server, url } = await serve(Number(process.argv[4] ?? 3004));
  console.log(`${name} QA ready: ${url}`);
  process.once("SIGINT", () => server.close());
} else throw new Error(`Unknown command: ${command}`);
