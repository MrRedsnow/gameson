import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-sea-rendering-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({ stdin: { contents: 'export { seaRenderBudget, seaPanPadding } from "./lib/catan-render-budget"; export { CatanSeaBackground } from "./components/catan/sea-background"; export { MapSea } from "./components/catan/map/sea";', resolveDir: root, loader: "tsx" }, absWorkingDir: root, bundle: true, packages: "external", platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent" });
after(() => rm(output, { force: true }));
const require = createRequire(import.meta.url);
const React = require("react");
const { seaRenderBudget, seaPanPadding, CatanSeaBackground, MapSea } = require(output);

class Listeners {
  handlers = new Map();
  addEventListener(type, callback) { if (!this.handlers.has(type)) this.handlers.set(type, new Set()); this.handlers.get(type).add(callback); }
  removeEventListener(type, callback) { this.handlers.get(type)?.delete(callback); }
  emit(type, event = {}) { this.handlers.get(type)?.forEach((callback) => callback(event)); }
  get size() { return [...this.handlers.values()].reduce((sum, callbacks) => sum + callbacks.size, 0); }
}
const defaults = { width: 412, height: 892, size: 940, x: 8, y: -5, active: true, interacting: false, ambientEnabled: true, waterEnabled: true };

function environment(t, { reducedMotion = false, handheld = true, contextAvailable = true, waterEnabled = true } = {}) {
  const frames = new Map(); const images = []; const hooks = [];
  const uniforms = new Map(); const draws = []; const shaderSources = []; const deleted = { textures: 0, buffers: 0, programs: 0, shaders: 0 };
  let nextFrame = 0; let hookIndex = 0; let renders = 0; let contextLost = false; let disposed = false;
  let pendingLayout = []; let pendingEffects = []; let props = { ...defaults, waterEnabled };
  const handle = { current: null };
  const viewport = { attributes: new Map(), style: { values: new Map(), setProperty(name, value) { this.values.set(name, value); } }, setAttribute(name, value) { this.attributes.set(name, value); } };
  const gl = {
    isContextLost: () => contextLost, createShader: () => ({}), getShaderParameter: () => true,
    shaderSource: (_shader, source) => shaderSources.push(source),
    getShaderPrecisionFormat: () => ({ precision: 23 }), createProgram: () => ({}), getProgramParameter: () => true,
    getUniformLocation: (_program, name) => name, createBuffer: () => ({}), createTexture: () => ({}), getAttribLocation: () => 0,
    uniform1i: (name, value) => uniforms.set(name, value), uniform1f: (name, value) => uniforms.set(name, value),
    uniform2f: (name, ...values) => uniforms.set(name, values), uniform3f: (name, ...values) => uniforms.set(name, values),
    drawArrays: () => draws.push({ time: uniforms.get("u_time"), ambient: uniforms.get("u_ambient"), sea: [...uniforms.get("u_sea")], pixels: [canvas.width, canvas.height] }),
    deleteTexture: () => deleted.textures++, deleteBuffer: () => deleted.buffers++, deleteProgram: () => deleted.programs++, deleteShader: () => deleted.shaders++,
  };
  for (const name of ["compileShader", "attachShader", "linkProgram", "useProgram", "bindBuffer", "bufferData", "enableVertexAttribArray", "vertexAttribPointer", "activeTexture", "bindTexture", "texParameteri", "texImage2D", "viewport"]) gl[name] = () => {};
  for (const [index, name] of ["VERTEX_SHADER", "FRAGMENT_SHADER", "HIGH_FLOAT", "COMPILE_STATUS", "LINK_STATUS", "ARRAY_BUFFER", "STATIC_DRAW", "FLOAT", "TEXTURE0", "TEXTURE_2D", "TEXTURE_MIN_FILTER", "TEXTURE_MAG_FILTER", "LINEAR", "TEXTURE_WRAP_S", "TEXTURE_WRAP_T", "CLAMP_TO_EDGE", "RGBA", "UNSIGNED_BYTE", "TRIANGLES"].entries()) gl[name] = index + 1;
  const canvas = Object.assign(new Listeners(), { width: 300, height: 150, style: { opacity: "" }, parentElement: viewport, getContext: () => contextAvailable ? gl : null });
  const still = { style: {} };
  const document = Object.assign(new Listeners(), { hidden: false });
  const motion = Object.assign(new Listeners(), { matches: reducedMotion });
  const device = Object.assign(new Listeners(), { matches: handheld });
  const globals = {
    document, window: { devicePixelRatio: 3, matchMedia: (query) => query.includes("reduced-motion") ? motion : device },
    requestAnimationFrame: (callback) => { const id = ++nextFrame; frames.set(id, callback); return id; }, cancelAnimationFrame: (id) => frames.delete(id),
    Image: class { naturalWidth = 0; naturalHeight = 0; complete = false; onload = null; onerror = null; constructor() { images.push(this); } },
  };
  const originals = Object.fromEntries(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  const effect = (callback, dependencies, queue) => {
    const index = hookIndex++; const old = hooks[index];
    if (!old || !dependencies || dependencies.some((value, offset) => !Object.is(value, old.dependencies[offset]))) {
      const hook = { dependencies, cleanup: old?.cleanup }; hooks[index] = hook;
      queue.push(() => { hook.cleanup?.(); hook.cleanup = callback(); });
    }
  };
  t.mock.method(React, "useRef", (initial) => { const index = hookIndex++; return hooks[index] ??= { current: initial }; });
  t.mock.method(React, "useLayoutEffect", (callback, dependencies) => effect(callback, dependencies, pendingLayout));
  t.mock.method(React, "useEffect", (callback, dependencies) => effect(callback, dependencies, pendingEffects));
  t.mock.method(React, "useImperativeHandle", (ref, create, dependencies) => effect(() => { ref.current = create(); return () => { ref.current = null; }; }, dependencies, pendingLayout));
  const render = (changes = {}) => {
    props = { ...props, ...changes }; hookIndex = 0; pendingLayout = []; pendingEffects = []; renders++;
    const [image, surface] = CatanSeaBackground({ ...props, ref: handle }).props.children;
    image.props.ref.current = still; surface.props.ref.current = canvas;
    pendingLayout.forEach((callback) => callback()); pendingEffects.forEach((callback) => callback());
  };
  const dispose = () => { if (disposed) return; disposed = true; for (const hook of [...hooks].reverse()) hook?.cleanup?.(); };
  t.after(() => { dispose(); for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; } });
  render();
  return {
    canvas, still, viewport, gl, uniforms, draws, shaderSources, deleted, frames, images, document, motion, device, handle, render, dispose, get renders() { return renders; },
    load() { const image = images.at(-1); assert.ok(image); image.complete = true; image.naturalWidth = image.naturalHeight = 1536; image.onload?.(); },
    frameAt(now) { const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach((callback) => callback(now)); },
    loseContext() { contextLost = true; let prevented = false; canvas.emit("webglcontextlost", { preventDefault() { prevented = true; } }); assert.equal(prevented, true); },
    restoreContext() { contextLost = false; canvas.emit("webglcontextrestored"); },
  };
}

function mapEnvironment(t) {
  const { gl, uniforms, frames, document, deleted } = environment(t, { waterEnabled: false });
  const waves = [], copies = [], allocations = [], released = [];
  let target = null;
  for (const name of ["bindVertexArray", "bindSampler", "samplerParameteri", "framebufferTexture2D", "disable",
    "deleteVertexArray", "deleteSampler", "deleteFramebuffer"]) gl[name] = () => {};
  Object.assign(gl, {
    drawingBufferWidth: 1170, drawingBufferHeight: 2532,
    createVertexArray: () => ({}), createFramebuffer: () => ({}), createSampler: () => ({}),
    checkFramebufferStatus: () => 1, FRAMEBUFFER_COMPLETE: 1,
    bindFramebuffer: (_, next) => { target = next; },
    texImage2D: (_target, _level, _format, width, height) => allocations.push([width, height]),
    uniform4f: (name, ...values) => uniforms.set(name, values),
    drawArrays: () => target ? waves.push(uniforms.get("u_time")) : copies.push(uniforms.get("u_rect")),
  });
  const sea = new MapSea(gl, {
    image: async src => ({ src, width: 1254, height: 1254 }),
    texture: source => ({ ...source, texture: gl.createTexture() }),
    release: sprite => released.push(sprite.src),
  });
  const state = { visible: true, ambient: true, water: true, winter: false, menuOpen: false, bounds: { x: -400, y: -300, width: 800, height: 600 } };
  const frame = { now: 0, screenWidth: 390, screenHeight: 844, interacting: false, reduced: false, camera: { x: 0, y: 0, zoom: 2 } };
  return { sea, state, frame, waves, copies, allocations, released, frames, document, deleted };
}

test("the WebGL2 sea shares the map clock and reuses a bounded patch from the very first touch", async t => {
  const { sea, state, frame, waves, copies, allocations, released, frames, document, deleted } = mapEnvironment(t);
  await sea.prepare(state);
  frame.camera.x = -200;
  for (let i = 0; i <= 120; i++) {
    frame.now = i * 1000 / 120;
    sea.draw(state, frame);
  }
  assert.equal(waves.length, 31);
  assert.equal(copies.length, 121);
  assert.equal(frames.size, 0, "The sea has no animation loop of its own.");
  const [[width, height]] = allocations;
  assert.ok(width > 390 && height > 844 && width * height <= 450_000);
  const idle = copies.at(-1);
  frame.interacting = true;
  for (let i = 1; i <= 60; i++) {
    frame.now += 16;
    frame.camera.x = -200 + i;
    sea.draw(state, frame);
  }
  const panned = copies.at(-1);
  assert.ok(panned[0] > idle[0] && panned[1] === idle[1] && panned[3] < 0);
  frame.camera.zoom = 3;
  sea.draw(state, frame);
  assert.ok(copies.at(-1)[2] < panned[2], "Pinching zooms the frozen patch.");
  assert.equal(waves.length, 31, "No new wave draw for the initial drag or pinch.");
  frame.camera.x = 400;
  sea.draw(state, frame);
  assert.equal(waves.length, 32, "Long drags refresh the border when necessary.");
  assert.equal(waves.at(-1), waves.at(-2));
  assert.equal(allocations.length, 1, "Touching the board must not resize the water framebuffer.");
  frame.interacting = false;
  frame.now += 1000;
  sea.draw(state, frame);
  assert.equal(waves.at(-1), waves.at(-2), "The paused clock does not jump.");
  state.menuOpen = true;
  frame.now += 100;
  sea.draw(state, frame);
  assert.equal(waves.length, 33, "Board updates behind an open menu reuse the frozen water.");
  const count = copies.length;
  document.hidden = true;
  sea.draw(state, frame);
  assert.equal(copies.length, count);
  sea.dispose();
  assert.deepEqual(released, ["/catan/sea-v4.jpg"]);
  assert.deepEqual(deleted, { textures: 1, buffers: 1, programs: 2, shaders: 4 });
});

test("WebGL2 battery mode and ice skip wave resources and preserve the original background alignment", async t => {
  const { sea, state, frame, waves, copies, allocations, frames, released } = mapEnvironment(t);
  state.ambient = state.water = false;
  await sea.prepare(state);
  sea.draw(state, frame);
  const cover = copies.at(-1);
  assert.deepEqual(cover, [.5 - 195 / 844, 0, 390 / 844, 1]);
  frame.camera = { x: 60, y: 40, zoom: 4 };
  sea.draw(state, frame);
  assert.deepEqual(copies.at(-1), cover);
  state.winter = state.ambient = true;
  await sea.prepare(state);
  sea.draw(state, frame);
  assert.notDeepEqual(copies.at(-1), cover, "Ice retains parallax in the animated view.");
  frame.reduced = true;
  sea.draw(state, frame);
  assert.deepEqual(copies.at(-1), cover);
  assert.equal(allocations.length + waves.length + frames.size, 0);
  sea.dispose();
  assert.deepEqual(released, ["/catan/sea-v4.jpg", "/catan/sea-ice-v1.jpg"]);
});

test("high-density phone and fullscreen sea buffers stay within the decorative pixel budget", () => {
  for (const handheld of [true, false]) for (const viewport of [
    { width: 412, height: 892 }, { width: 384, height: 854 }, { width: 1440, height: 3200 },
    { width: 1920, height: 1080 }, { width: 3840, height: 2160 }, { width: 100000, height: 100000 },
  ]) for (const density of [1, 2, 3, 4]) {
    const budget = seaRenderBudget(viewport, density, handheld);
    const pad = seaPanPadding(budget, handheld);
    assert.ok(Number.isInteger(pad) && pad >= 0);
    assert.ok((budget.width + 2 * pad) * (budget.height + 2 * pad) <= (handheld ? 450000 : 1000000));
    assert.ok(Math.max(budget.width, budget.height) + 2 * pad <= 4096);
    assert.ok(budget.width * budget.height <= (handheld ? 450000 : 1000000));
    assert.ok(budget.width <= viewport.width * (handheld ? 1 : 1.5));
    assert.ok(budget.height <= viewport.height * (handheld ? 1 : 1.5));
    assert.ok(budget.width <= 4096 && budget.height <= 4096);
    assert.equal(budget.interval, 1000 / 30);
  }
  for (const size of [{ width: Number.NaN, height: Number.POSITIVE_INFINITY }, { width: 0, height: -12 }]) {
    for (const density of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) assert.deepEqual(seaRenderBudget(size, density, true), { width: 1, height: 1, interval: 1000 / 30 });
  }
});

test("120Hz animation callbacks draw the sea at 30fps with a bounded phone backing buffer", (t) => {
  const env = environment(t); env.load(); env.draws.length = 0;
  for (let frame = 0; frame <= 120; frame++) env.frameAt(frame * 1000 / 120);
  assert.equal(env.draws.length, 31, "One initial frame and 30 subsequent frames are painted during one second.");
  assert.ok(env.draws.every((draw) => draw.pixels[0] * draw.pixels[1] <= 450000));
  assert.ok(Math.abs(env.draws.at(-1).time - 1) < 1e-8);
  assert.equal(env.frames.size, 1);
});

test("broad sea light stays positive and gentle, drifts spatially and crosses the clock wrap smoothly", (t) => {
  const env = environment(t);
  const fragment = env.shaderSources.find((source) => source.includes("gl_FragColor"));
  const reflectionMath = fragment.slice(fragment.indexOf("float reflectionPhase"), fragment.indexOf("gl_FragColor"));
  // Sample the exact scalar GLSL sent to the renderer, rather than a second copy
  // of its equations. These statements use only ordinary scalar arithmetic.
  const sample = new Function("u_time", "u_ambient", "p", `const sin = Math.sin, cos = Math.cos; ${reflectionMath.replace(/\bfloat\b/g, "const")} return reflection;`);
  const values = [];
  for (const x of [0, 128, 512, 1024, 1536]) for (const y of [0, 384, 768, 1536]) for (const time of [0, 5, 15, 30, 44.999]) {
    const point = { x, y }; const value = sample(time, 1, point); values.push(value);
    assert.ok(value >= 1 && value <= 1.03, "Reflections only brighten the painted sea, by at most three percent.");
    assert.equal(sample(time, 0, point), 1, "The ambient preference removes all added light.");
    assert.ok(Math.abs(sample(time + 45, 1, point) - value) < 1e-10);
    assert.ok(Math.abs(sample(89.999, 1, point) - sample(0, 1, point)) < .00001, "The modulo-90 clock has no visible reflection seam.");
  }
  assert.ok(Math.max(...values) - Math.min(...values) > .015, "The broad light remains visible across the sea and over time.");
  assert.ok(Math.abs(sample(0, 1, { x: 512, y: 384 }) - sample(15, 1, { x: 512, y: 384 })) > .002, "Light moves while the camera remains still.");
});

test("the ambient toggle removes sea reflections without restarting its clock or renderer", (t) => {
  const env = environment(t); env.load(); env.frameAt(0); env.frameAt(500);
  const phase = env.draws.at(-1).time; const shaders = env.shaderSources.length;
  env.render({ ambientEnabled: false });
  assert.equal(env.draws.at(-1).ambient, 0); assert.equal(env.draws.at(-1).time, phase);
  assert.equal(env.frames.size, 1); env.frameAt(1000);
  assert.ok(env.draws.at(-1).time > phase, "Base water motion continues with scenery disabled.");
  const resumedPhase = env.draws.at(-1).time;
  env.render({ ambientEnabled: true });
  assert.equal(env.draws.at(-1).ambient, 1); assert.equal(env.draws.at(-1).time, resumedPhase);
  assert.equal(env.shaderSources.length, shaders); assert.equal(env.images.length, 1); assert.equal(env.frames.size, 1);
});

test("disabling water cancels its renderer loop and keeps the static sea aligned during navigation", (t) => {
  const env = environment(t); env.load(); env.frameAt(0); env.frameAt(500);
  const phase = env.draws.at(-1).time; const shaders = env.shaderSources.length;
  env.render({ waterEnabled: false });
  const count = env.draws.length;
  assert.equal(env.frames.size, 0); assert.equal(env.canvas.style.opacity, "0");
  assert.equal(env.viewport.attributes.get("data-catan-sea-ready"), "false");
  env.handle.current.setCameraLayout({ size: 1060, x: 27, y: -31 });
  env.render({ waterEnabled: false, ambientEnabled: false, size: 1060, x: 27, y: -31 });
  env.frameAt(10_000);
  assert.equal(env.draws.length, count, "Neither camera updates nor island settings can restart disabled water draws.");
  assert.equal(env.frames.size, 0);
  assert.equal(env.viewport.style.values.get("--catan-sea-size"), "1060px");
  assert.equal(env.viewport.style.values.get("--catan-sea-x"), "27px"); assert.equal(env.viewport.style.values.get("--catan-sea-y"), "-31px");
  env.render({ waterEnabled: true });
  assert.equal(env.canvas.style.opacity, "1"); assert.equal(env.frames.size, 1);
  assert.equal(env.shaderSources.length, shaders); assert.equal(env.images.length, 1);
  assert.equal(env.draws.at(-1).ambient, 0, "Water and island animation settings remain independent.");
  env.frameAt(20_000); assert.equal(env.draws.at(-1).time, phase, "Disabled time cannot accumulate into a phase jump.");
  env.frameAt(20_034); assert.ok(Math.abs(env.draws.at(-1).time - phase - .034) < 1e-8);
});

test("initially disabled water avoids WebGL setup and loading an unused texture", (t) => {
  const env = environment(t, { waterEnabled: false });
  assert.equal(env.shaderSources.length, 0); assert.equal(env.images.length, 0); assert.equal(env.frames.size, 0);
  assert.equal(env.canvas.style.opacity, "0");
  env.render({ waterEnabled: true }); env.load();
  assert.equal(env.images.length, 1); assert.equal(env.frames.size, 1); assert.equal(env.canvas.style.opacity, "1");
});

test("panning reuses the frozen sea buffer and redraws only when its margin is exhausted", (t) => {
  const env = environment(t); env.load(); env.frameAt(0); env.frameAt(500);
  const idle = env.draws.at(-1);
  env.render({ interacting: true });
  const count = env.draws.length;
  assert.ok(env.canvas.width > idle.pixels[0] && env.canvas.height > idle.pixels[1]);
  assert.ok(env.canvas.width * env.canvas.height <= 450000);
  for (let i = 1; i <= 90; i++) env.handle.current.setCameraLayout({ size: 940, x: 8 + i / 5, y: -5 + i / 10 });
  env.render();
  assert.equal(env.frames.size, 0);
  assert.equal(env.draws.length, count);
  assert.equal(env.canvas.style.transform, "translate3d(18px,9px,0)");
  env.handle.current.setCameraLayout({ size: 940, x: 65, y: 4 });
  assert.equal(env.draws.length, count + 1);
  assert.equal(env.draws.at(-1).time, idle.time);
  assert.equal(env.canvas.style.transform, "");
  env.render({ interacting: false, x: 65, y: 4 });
  assert.deepEqual(env.draws.at(-1).pixels, idle.pixels);
  assert.deepEqual(env.draws.at(-1).sea, [940, 65, 4]);
  assert.equal(env.canvas.style.width, "");
  assert.equal(env.frames.size, 1);
});

test("releasing a pan before the water texture loads leaves the fallback in place", (t) => {
  const env = environment(t);
  env.render({ interacting: true });
  env.handle.current.setCameraLayout({ size: 940, x: 17, y: 6 });
  env.render({ interacting: false, x: 17, y: 6 });
  assert.equal(env.still.style.display, "");
  assert.equal(env.viewport.style.values.get("--catan-sea-x"), "17px");
  assert.equal(env.viewport.style.values.get("--catan-sea-y"), "6px");
  assert.equal(env.frames.size, 0);
  env.load();
  assert.deepEqual(env.draws.at(-1).sea, [940, 17, 6]);
  assert.equal(env.frames.size, 1);
});

test("ice uses a moving background layer only during navigation, with no WebGL work", (t) => {
  const env = environment(t, { waterEnabled: false });
  env.render({ interacting: true });
  env.handle.current.setCameraLayout({ size: 940, x: 17, y: 6 });
  assert.equal(env.still.style.display, "block");
  assert.equal(env.still.style.transform, "translate3d(17px,6px,0)");
  assert.equal(env.viewport.style.values.get("--catan-sea-x"), "8px");
  env.render({ interacting: false, x: 17, y: 6 });
  assert.equal(env.still.style.display, "");
  assert.equal(env.viewport.style.values.get("--catan-sea-x"), "17px");
  assert.equal(env.frames.size, 0);
  assert.equal(env.draws.length, 0);
});

test("zooming keeps the sea visible and paints imperative camera changes at the frozen wave phase", (t) => {
  const env = environment(t); env.load(); env.frameAt(0); env.frameAt(500);
  const phase = env.draws.at(-1).time;
  env.render({ interacting: true });
  assert.equal(env.frames.size, 0); assert.equal(env.canvas.style.opacity, "1");
  assert.equal(env.viewport.attributes.get("data-catan-sea-ready"), "true");
  const renderCount = env.renders; const previousDraws = env.draws.length;
  env.handle.current.setCameraLayout({ size: 1100, x: 24, y: -18 });
  assert.equal(env.renders, renderCount, "The camera update must not require React reconciliation.");
  assert.equal(env.draws.length, previousDraws + 1); assert.deepEqual(env.draws.at(-1).sea, [1100, 24, -18]);
  assert.equal(env.draws.at(-1).time, phase); assert.equal(env.frames.size, 0);
  env.render({ interacting: false, size: 1100, x: 24, y: -18 });
  env.frameAt(10000); assert.equal(env.draws.at(-1).time, phase, "Resuming after a long drag cannot jump ahead through the suspended time.");
  env.frameAt(10034); assert.ok(Math.abs(env.draws.at(-1).time - phase - .034) < 1e-8);
});

test("hidden, inactive and reduced-motion states stop draws and restore the aligned static fallback", (t) => {
  const env = environment(t); env.load(); env.frameAt(0); env.frameAt(250);
  const phase = env.draws.at(-1).time;
  for (const [disable, enable] of [
    [() => { env.document.hidden = true; env.document.emit("visibilitychange"); }, () => { env.document.hidden = false; env.document.emit("visibilitychange"); }],
    [() => env.render({ active: false }), () => env.render({ active: true, size: 1010, x: 33, y: 12 })],
    [() => { env.motion.matches = true; env.motion.emit("change"); }, () => { env.motion.matches = false; env.motion.emit("change"); }],
  ]) {
    disable(); const count = env.draws.length;
    assert.equal(env.frames.size, 0); assert.equal(env.canvas.style.opacity, "0");
    env.handle.current.setCameraLayout({ size: 1010, x: 33, y: 12 }); env.frameAt(5000);
    assert.equal(env.draws.length, count);
    assert.equal(env.viewport.style.values.get("--catan-sea-size"), "1010px");
    assert.equal(env.viewport.style.values.get("--catan-sea-x"), "33px"); assert.equal(env.viewport.style.values.get("--catan-sea-y"), "12px");
    enable(); assert.equal(env.canvas.style.opacity, "1"); assert.equal(env.frames.size, 1);
    env.frameAt(10000); assert.equal(env.draws.at(-1).time, phase);
  }
});

test("context loss uses the fallback, restores one animation loop and frees all resources and listeners", (t) => {
  const env = environment(t); env.load(); env.frameAt(0); env.frameAt(400);
  const phase = env.draws.at(-1).time; const image = env.images[0];
  env.loseContext(); assert.equal(env.canvas.style.opacity, "0"); assert.equal(env.frames.size, 0);
  assert.deepEqual(env.deleted, { textures: 1, buffers: 1, programs: 1, shaders: 2 });
  env.handle.current.setCameraLayout({ size: 1040, x: -14, y: 25 });
  assert.equal(env.viewport.style.values.get("--catan-sea-x"), "-14px");
  env.restoreContext(); assert.equal(env.images.length, 1, "The already loaded sea texture is reused.");
  assert.equal(env.canvas.style.opacity, "1"); assert.equal(env.frames.size, 1); assert.equal(env.draws.at(-1).time, phase);
  env.dispose(); assert.equal(env.frames.size, 0); assert.equal(env.handle.current, null);
  assert.deepEqual(env.deleted, { textures: 2, buffers: 2, programs: 2, shaders: 4 });
  assert.equal(env.canvas.size + env.document.size + env.motion.size + env.device.size, 0);
  assert.equal(image.onload, null); assert.equal(image.onerror, null);
});

test("failed texture loading leaves no live frames and retains the aligned camera fallback", (t) => {
  const env = environment(t); const image = env.images[0]; image.onerror();
  assert.equal(env.frames.size, 0); assert.equal(env.canvas.style.opacity, "0");
  assert.deepEqual(env.deleted, { textures: 1, buffers: 1, programs: 1, shaders: 2 });
  env.handle.current.setCameraLayout({ size: 980, x: 20, y: 30 });
  assert.equal(env.viewport.style.values.get("--catan-sea-y"), "30px");
});

test("unavailable WebGL immediately keeps the static image aligned without loading an unused texture", (t) => {
  const env = environment(t, { contextAvailable: false });
  assert.equal(env.images.length, 0); assert.equal(env.frames.size, 0); assert.equal(env.canvas.style.opacity, "0");
  env.handle.current.setCameraLayout({ size: 980, x: 20, y: 30 });
  assert.equal(env.viewport.style.values.get("--catan-sea-y"), "30px");
});
