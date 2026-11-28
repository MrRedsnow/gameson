import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-resource-animation-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: 'export { playResourceGain, playResourceLoss } from "./components/catan/resource-hand"; export { RESOURCES, emptyResources, resourceCount } from "./lib/catan";', resolveDir: root, loader: "tsx" },
  absWorkingDir: root, bundle: true, packages: "external", platform: "node", format: "cjs", jsx: "automatic", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const { playResourceGain, playResourceLoss, RESOURCES, emptyResources, resourceCount } = createRequire(import.meta.url)(output);

class Classes {
  values = new Set();
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
}
class Listeners {
  listeners = new Map();
  addEventListener(type, callback) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(callback);
  }
  removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); }
  emit(type) { this.listeners.get(type)?.forEach((callback) => callback()); }
  get size() { return [...this.listeners.values()].reduce((count, listeners) => count + listeners.size, 0); }
}
class Node {
  classList = new Classes();
  queries = new Map();
  hidden = false;
  textContent = "";
  animations = [];
  querySelector(selector) { return this.queries.get(selector) ?? null; }
  animate() { const animation = { cancelled: false, cancel() { this.cancelled = true; } }; this.animations.push(animation); return animation; }
}

/** Small DOM boundary fake; the bundled production controller owns all scheduling. */
function environment(t, { reducedMotion = false } = {}) {
  let now = 0; let nextId = 0;
  const frames = new Map(); const timers = new Map();
  const motion = Object.assign(new Listeners(), { matches: reducedMotion });
  const document = Object.assign(new Listeners(), {
    hidden: false,
    documentElement: new Node(),
    createElement: () => assert.fail("Updating resource counts must not create flight elements."),
  });
  const raf = (callback) => { const id = ++nextId; frames.set(id, callback); return id; };
  const setTimer = (callback, delay = 0) => { const id = ++nextId; timers.set(id, { callback, due: now + delay }); return id; };
  const clearTimer = (id) => timers.delete(id);
  const globals = { document, window: { matchMedia: () => motion, setTimeout: setTimer, clearTimeout: clearTimer }, requestAnimationFrame: raf, cancelAnimationFrame: (id) => frames.delete(id), setTimeout: setTimer, clearTimeout: clearTimer };
  const original = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  t.after(() => { for (const [key, descriptor] of Object.entries(original)) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });

  const hand = new Node(); const total = new Node(); const announcement = new Node();
  const cells = Object.fromEntries(RESOURCES.map((resource) => {
    const cell = new Node();
    cell.queries.set("b", new Node());
    const badge = new Node(); badge.hidden = true; cell.queries.set(".catan-hand-gain", badge);
    const loss = new Node(); loss.hidden = true; cell.queries.set(".catan-hand-loss", loss);
    hand.queries.set(`[data-catan-resource="${resource}"]`, cell);
    return [resource, cell];
  }));
  total.queries.set("b", new Node());
  hand.queries.set(".catan-hand-total", total);
  hand.queries.set("[data-catan-gain-announcement]", announcement);
  hand.queries.set("[data-catan-loss-announcement]", new Node());

  function advanceTo(time) {
    assert.ok(time >= now, "Fake clock must move forwards.");
    let due;
    while ((due = [...timers.entries()].filter(([, timer]) => timer.due <= time).sort((a, b) => a[1].due - b[1].due)[0])) {
      now = due[1].due; timers.delete(due[0]); due[1].callback();
    }
    now = time;
  }
  return {
    hand, cells, total, announcement, document, motion, frames, timers,
    advanceTo,
    frameAt(time) { advanceTo(time); const callbacks = [...frames.values()]; frames.clear(); callbacks.forEach((callback) => callback(time)); },
    count(resource) { return Number((resource === "total" ? total : cells[resource]).querySelector("b").textContent); },
    gain(resource) { const badge = cells[resource].querySelector(".catan-hand-gain"); return badge.hidden ? null : badge.textContent; },
    loss(resource) { const badge = cells[resource].querySelector(".catan-hand-loss"); return badge.hidden ? null : badge.textContent; },
  };
}

function start(env, { before = emptyResources(5), gains = { wood: 3 }, losses = {}, origins = {}, trade } = {}) {
  const received = { ...emptyResources(), ...gains };
  const resources = Object.fromEntries(RESOURCES.map((resource) => [resource, before[resource] + received[resource] - (losses[resource] ?? 0)]));
  const steps = RESOURCES.flatMap((resource) => Array.from({ length: received[resource] }, (_, index) => ({ id: `${resource}:${index}`, resource, hexId: origins[resource]?.[index] ?? null, ...(trade && { trade }) })));
  const previous = { me: { id: "a", resources: before } };
  const current = { me: { id: "a", resources } };
  const playback = playResourceGain(env.hand, previous, current, { id: "qa", gains: received, steps });
  return { playback, resources };
}

test("loss feedback stays on the individual resource while the total reflects the net change", (t) => {
  const env = environment(t);
  const gain = start(env, { gains: { ore: 1 }, losses: { wood: 3 } });
  const loss = playResourceLoss(env.hand, { id: "loss", losses: { ...emptyResources(), wood: 3 } });
  assert.equal(env.loss("wood"), "−3");
  assert.equal(env.total.classList.contains("is-losing"), false);
  env.frameAt(0); env.frameAt(120);
  assert.equal(env.gain("ore"), "+1"); assert.equal(env.loss("wood"), "−3");
  assert.equal(env.count("wood"), 2); assert.equal(env.count("ore"), 6);
  assert.equal(env.count("total"), 23);
  env.advanceTo(4000);
  assert.equal(env.loss("wood"), null);
  assert.equal(env.cells.wood.classList.contains("is-losing"), false);
  loss.dispose(); gain.playback.dispose();
  assert.equal(env.document.size, 0); assert.equal(env.timers.size, 0);
});

test("hiding the document clears private loss feedback immediately", (t) => {
  const env = environment(t);
  const playback = playResourceLoss(env.hand, { id: "loss", losses: { ...emptyResources(), wood: 4 } });
  env.document.hidden = true; env.document.emit("visibilitychange");
  assert.equal(env.loss("wood"), null); assert.equal(env.document.size, 0); assert.equal(env.timers.size, 0);
  playback.dispose();
});

test("gains increment every 120ms with cumulative badges only on individual resources", (t) => {
  const env = environment(t); start(env);
  env.frameAt(0); env.frameAt(119);
  assert.equal(env.count("wood"), 5); assert.equal(env.gain("wood"), null);
  for (let unit = 1; unit <= 3; unit++) {
    env.frameAt(unit * 120);
    assert.equal(env.count("wood"), 5 + unit); assert.equal(env.gain("wood"), `+${unit}`);
    assert.equal(env.count("total"), 25 + unit);
    assert.equal(env.total.classList.contains("is-gaining"), false);
    if (unit < 3) { env.frameAt((unit + 1) * 120 - 1); assert.equal(env.count("wood"), 5 + unit); }
  }
  assert.equal(env.frames.size, 0);
  assert.equal(env.total.querySelector("b").animations.length, 0);
  assert.match(env.announcement.textContent, /Erhalten: 3 Holz/);
});

test("board receipts wait for the dice lifecycle and update the hand without flights", (t) => {
  const env = environment(t);
  env.document.documentElement.classList.add("catan-dice-rolling");
  start(env, { gains: { wood: 1 }, origins: { wood: [0] } });
  env.frameAt(0); env.frameAt(2200);
  assert.equal(env.count("wood"), 5); assert.equal(env.count("total"), 25);
  env.document.documentElement.classList.remove("catan-dice-rolling");
  env.frameAt(2210);
  env.frameAt(2329); assert.equal(env.count("wood"), 5);
  env.frameAt(2330); assert.equal(env.count("wood"), 6); assert.equal(env.gain("wood"), "+1");
  assert.equal(env.count("total"), 26);
});

test("reduced motion immediately displays final counts and resource badges without a pop", (t) => {
  const env = environment(t, { reducedMotion: true });
  const { resources } = start(env, { origins: { wood: [0, 0, 0] } });
  for (const resource of RESOURCES) assert.equal(env.count(resource), resources[resource]);
  assert.equal(env.count("total"), resourceCount(resources));
  assert.equal(env.gain("wood"), "+3");
  assert.equal(env.frames.size, 0);
  assert.equal(env.cells.wood.querySelector("b").animations.length, 0);
});

test("gain badges hold four seconds after the last arrival, then fade and clean up", (t) => {
  const env = environment(t); start(env);
  env.frameAt(0); env.frameAt(120); env.frameAt(240); env.frameAt(360);
  env.advanceTo(4359); assert.equal(env.gain("wood"), "+3"); assert.equal(env.hand.classList.contains("is-fading"), false);
  env.advanceTo(4360); assert.equal(env.hand.classList.contains("is-fading"), true); assert.equal(env.gain("wood"), "+3");
  env.advanceTo(4559); assert.equal(env.gain("wood"), "+3");
  env.advanceTo(4560);
  assert.equal(env.gain("wood"), null);
  assert.equal(env.count("wood"), 8); assert.equal(env.count("total"), 28);
  assert.equal(env.hand.classList.contains("is-fading"), false);
  assert.equal(env.document.size, 0); assert.equal(env.motion.size, 0); assert.equal(env.timers.size, 0);
});

test("dispose cancels pending frames, settles counts and removes listeners", (t) => {
  const env = environment(t); const { playback } = start(env, { gains: { wood: 2 }, origins: { wood: [0, 0] } });
  env.frameAt(0); assert.equal(env.frames.size, 1);
  playback.dispose(); playback.dispose();
  assert.equal(env.count("wood"), 7); assert.equal(env.count("total"), 27);
  assert.equal(env.frames.size, 0); assert.equal(env.timers.size, 0);
  assert.equal(env.gain("wood"), null); assert.equal(env.document.size, 0); assert.equal(env.motion.size, 0);
  env.frameAt(10000); assert.equal(env.count("wood"), 7); assert.equal(env.gain("wood"), null);
});

test("dispose also cancels a pending fade timer and every outstanding counter pop", (t) => {
  const env = environment(t); const { playback } = start(env, { gains: { wood: 1 } });
  env.frameAt(0); env.frameAt(120); env.advanceTo(4120);
  assert.equal(env.hand.classList.contains("is-fading"), true); assert.equal(env.timers.size, 1);
  const animations = env.cells.wood.querySelector("b").animations;
  assert.equal(animations.length, 1);
  playback.dispose();
  assert.equal(env.timers.size, 0); assert.equal(env.hand.classList.contains("is-fading"), false);
  assert.ok(animations.every((animation) => animation.cancelled));
  assert.equal(env.gain("wood"), null); assert.equal(env.announcement.textContent, "");
});

test("bank trade updates the hand without a flight and the total reflects the payment", (t) => {
  const env = environment(t); start(env, { gains: { ore: 1 }, losses: { wood: 4 }, trade: { type: "bank" } });
  assert.equal(env.count("wood"), 1); assert.equal(env.count("total"), 21);
  env.frameAt(0); env.frameAt(120);
  assert.equal(env.count("ore"), 6); assert.equal(env.gain("ore"), "+1");
  assert.equal(env.count("total"), 22);
  assert.equal(env.total.classList.contains("is-gaining"), false);
  assert.doesNotMatch(env.announcement.textContent, /Insgesamt \+/);
});
