import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, `.wrangler/test-artifacts/catan-animation-preferences-${process.pid}.cjs`);
await mkdir(resolve(root, ".wrangler/test-artifacts"), { recursive: true });
await build({ stdin: { contents: `
  export { useAmbientPreference } from "./components/catan/use-ambient-preference";
  export { useWaterPreference } from "./components/catan/use-water-preference";
  export { useMapThemePreference } from "./components/catan/use-map-theme-preference";
  export { useTimeOfDayPreference } from "./components/catan/use-time-of-day-preference";
  export { useIslandView } from "./components/catan/island-view";
`, resolveDir: root, loader: "ts" }, absWorkingDir: root, bundle: true, packages: "external", platform: "node", format: "cjs", outfile: output, logLevel: "silent" });
after(() => rm(output, { force: true }));
const require = createRequire(import.meta.url); const React = require("react");
const { useAmbientPreference, useWaterPreference, useMapThemePreference, useTimeOfDayPreference, useIslandView } = require(output);

function PreferenceEnvironment(t) {
  const stored = new Map(); const listeners = new Map(); const stores = [];
  let blocked = false;
  const window = {
    localStorage: {
      getItem(key) { if (blocked) throw new Error("Storage blocked"); return stored.get(key) ?? null; },
      setItem(key, value) { if (blocked) throw new Error("Storage blocked"); stored.set(key, value); },
      removeItem(key) { if (blocked) throw new Error("Storage blocked"); stored.delete(key); },
    },
    addEventListener(type, listener) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(listener); },
    removeEventListener(type, listener) { listeners.get(type)?.delete(listener); },
    dispatchEvent(event) { for (const listener of listeners.get(event.type) ?? []) listener(event); },
  };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: window });
  t.mock.method(React, "useCallback", (callback) => callback);
  t.mock.method(React, "useSyncExternalStore", (subscribe, snapshot, serverSnapshot) => { stores.push({ subscribe, snapshot, serverSnapshot }); return snapshot(); });
  const ambient = useAmbientPreference(); const ambientStore = stores[0];
  const water = useWaterPreference(); const waterStore = stores[1];
  const mapTheme = useMapThemePreference(); const mapThemeStore = stores[2];
  const time = useTimeOfDayPreference(); const timeStore = stores[3];
  t.after(() => {
    blocked = false; ambient.setEnabled(true); water.setEnabled(true); mapTheme.setOverride(null); time.setOverride(null);
    if (previous) Object.defineProperty(globalThis, "window", previous); else delete globalThis.window;
  });
  return { stored, window, stores, ambient, water, mapTheme, time, ambientStore, waterStore, mapThemeStore, timeStore, blockStorage(value) { blocked = value; } };
}

test("only explicit view choices become the default for later matches", (t) => {
  const env = PreferenceEnvironment(t);
  t.mock.method(React, "useState", (value) => [value, () => {}]);
  t.mock.method(React, "useEffect", () => {});
  const key = "catan-island-view";
  const first = useIslandView("first");
  assert.equal(first.view, "detailed");
  assert.equal(env.stored.has(key), false);
  env.stored.set(key, "unknown");
  assert.equal(useIslandView("second").view, "detailed");
  first.choose("simple");
  first.fallback(false);
  assert.equal(useIslandView("first").view, "map", "A local handoff keeps the fallback");
  assert.equal(env.stored.get(key), "simple");
  assert.equal(useIslandView("second").view, "simple");
  first.choose("map");
  assert.equal(useIslandView("second").view, "map", "Choosing 2D during fallback saves it");
  env.blockStorage(true);
  first.choose("battery");
  assert.equal(useIslandView("third").view, "battery");
  env.blockStorage(false);
  first.choose("detailed");
  assert.equal(useIslandView("fourth").view, "detailed");
  assert.equal(env.stored.get(key), "detailed");
});

test("reset clears manual choices and restores defaults even when storage is blocked", (t) => {
  const env = PreferenceEnvironment(t);
  t.mock.method(React, "useState", (value) => [value, () => {}]);
  t.mock.method(React, "useEffect", () => {});
  const view = useIslandView("match");
  const viewStore = env.stores.at(-1);
  env.stored.set("other", "keep");
  view.choose("simple");
  view.fallback(false);
  env.ambient.setEnabled(false);
  env.water.setEnabled(false);
  env.mapTheme.setOverride("classic");
  env.time.setOverride("night");
  for (const blocked of [true, false]) {
    env.blockStorage(blocked);
    for (const reset of [view.choose, env.ambient.setEnabled, env.water.setEnabled, env.mapTheme.setOverride, env.time.setOverride]) {
      assert.equal(reset(null), !blocked);
    }
    assert.equal(viewStore.snapshot(), "detailed");
    assert.equal(env.ambientStore.snapshot(), true);
    assert.equal(env.waterStore.snapshot(), true);
    assert.equal(env.mapThemeStore.snapshot(), null);
    assert.equal(env.timeStore.snapshot(), null);
  }
  assert.deepEqual([...env.stored], [["other", "keep"]]);
});

test("3D time distinguishes an explicit clock from inheritance and survives disabled storage", (t) => {
  const env = PreferenceEnvironment(t);
  const key = "catan-3d-time-of-day";
  assert.equal(env.time.override, null);
  assert.equal(env.timeStore.serverSnapshot(), null);
  const seen = [];
  const unsubscribe = env.timeStore.subscribe(() => seen.push(env.timeStore.snapshot()));
  env.mapTheme.setOverride("winter");
  env.ambient.setEnabled(false);
  env.water.setEnabled(false);
  env.time.setOverride("auto");
  assert.equal(env.stored.get(key), "auto");
  assert.equal(useTimeOfDayPreference().override, "auto");
  env.stored.set(key, "evening");
  env.window.dispatchEvent({ type: "storage", key });
  env.stored.set(key, "invalid");
  env.window.dispatchEvent({ type: "storage", key });
  env.blockStorage(true);
  env.time.setOverride("night");
  assert.equal(useTimeOfDayPreference().override, "night");
  env.blockStorage(false);
  env.time.setOverride(null);
  assert.equal(env.stored.has(key), false);
  assert.deepEqual(seen, ["auto", "evening", null, "night", null]);
  assert.equal(env.mapThemeStore.snapshot(), "winter");
  assert.equal(env.ambientStore.snapshot(), false);
  assert.equal(env.waterStore.snapshot(), false);
  unsubscribe();
});

test("island life and moving water preferences persist independently and default to enabled", (t) => {
  const env = PreferenceEnvironment(t);
  assert.equal(env.ambient.enabled, true); assert.equal(env.water.enabled, true);
  assert.equal(env.ambientStore.serverSnapshot(), true); assert.equal(env.waterStore.serverSnapshot(), true);
  env.water.setEnabled(false);
  assert.equal(env.stored.get("catan-water-enabled"), "false");
  assert.equal(env.waterStore.snapshot(), false); assert.equal(env.ambientStore.snapshot(), true);
  env.ambient.setEnabled(false); env.water.setEnabled(true);
  assert.equal(env.stored.get("catan-ambient-enabled"), "false");
  assert.equal(env.ambientStore.snapshot(), false); assert.equal(env.waterStore.snapshot(), true);
  env.stored.set("catan-water-enabled", "false");
  assert.equal(useWaterPreference().enabled, false, "A newly mounted menu reads the saved water preference.");
});

test("animation preferences notify their own subscribers and synchronize external storage changes", (t) => {
  const env = PreferenceEnvironment(t); let ambientUpdates = 0; let waterUpdates = 0;
  const disposeAmbient = env.ambientStore.subscribe(() => ambientUpdates++);
  const disposeWater = env.waterStore.subscribe(() => waterUpdates++);
  env.water.setEnabled(false);
  assert.equal(waterUpdates, 1); assert.equal(ambientUpdates, 0);
  env.ambient.setEnabled(false);
  assert.equal(waterUpdates, 1); assert.equal(ambientUpdates, 1);
  env.stored.set("catan-water-enabled", "true");
  env.window.dispatchEvent({ type: "storage", key: "catan-water-enabled" });
  assert.equal(waterUpdates, 2); assert.equal(ambientUpdates, 1); assert.equal(env.waterStore.snapshot(), true);
  env.window.dispatchEvent({ type: "storage", key: "unrelated" });
  assert.equal(waterUpdates, 2); assert.equal(ambientUpdates, 1);
  env.window.dispatchEvent({ type: "storage", key: null });
  assert.equal(waterUpdates, 3); assert.equal(ambientUpdates, 2);
  disposeAmbient(); disposeWater(); env.water.setEnabled(false); env.ambient.setEnabled(true);
  assert.equal(waterUpdates, 3); assert.equal(ambientUpdates, 2);
});

test("disabled storage retains water preference in memory and recovers when storage is available", (t) => {
  const env = PreferenceEnvironment(t); env.blockStorage(true);
  env.water.setEnabled(false);
  assert.equal(env.waterStore.snapshot(), false); assert.equal(useWaterPreference().enabled, false);
  assert.equal(env.ambientStore.snapshot(), true, "Water's memory fallback cannot disable island life.");
  env.water.setEnabled(true); assert.equal(env.waterStore.snapshot(), true);
  env.blockStorage(false); env.water.setEnabled(false);
  assert.equal(env.stored.get("catan-water-enabled"), "false"); assert.equal(env.waterStore.snapshot(), false);
  env.stored.set("catan-water-enabled", "true"); assert.equal(env.waterStore.snapshot(), true);
});

test("map theme follows the lobby by default and synchronizes independently of animation preferences", (t) => {
  const env = PreferenceEnvironment(t);
  const key = "catan-winter-enabled";
  const snapshots = [];
  const dispose = env.mapThemeStore.subscribe(() => snapshots.push(env.mapThemeStore.snapshot()));
  assert.equal(env.mapTheme.override, null);
  assert.equal(env.mapThemeStore.serverSnapshot(), null);
  env.ambient.setEnabled(false);
  env.water.setEnabled(false);
  assert.deepEqual(snapshots, []);
  env.mapTheme.setOverride("winter");
  assert.equal(env.stored.get(key), "true");
  assert.equal(useMapThemePreference().override, "winter");
  assert.equal(env.ambientStore.snapshot(), false);
  assert.equal(env.waterStore.snapshot(), false);
  env.stored.set(key, "false");
  env.window.dispatchEvent({ type: "storage", key });
  assert.equal(useMapThemePreference().override, "classic");
  env.mapTheme.setOverride(null);
  assert.equal(env.stored.has(key), false);
  env.stored.set(key, "true");
  env.window.dispatchEvent({ type: "storage", key });
  env.stored.clear();
  env.window.dispatchEvent({ type: "storage", key: null });
  assert.deepEqual(snapshots, ["winter", "classic", null, "winter", null]);
  dispose();
});

test("map theme choices and the return to the lobby default work with blocked storage", (t) => {
  const env = PreferenceEnvironment(t);
  env.blockStorage(true);
  env.mapTheme.setOverride("winter");
  assert.equal(useMapThemePreference().override, "winter");
  env.mapTheme.setOverride(null);
  assert.equal(useMapThemePreference().override, null);
  env.blockStorage(false);
  env.mapTheme.setOverride("classic");
  assert.equal(env.stored.get("catan-winter-enabled"), "false");
  assert.equal(useMapThemePreference().override, "classic");
});
