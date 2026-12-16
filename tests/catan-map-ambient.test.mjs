import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";

// Use the real scheduler and render path, replacing only image/canvas IO and
// recording the world-space sprites submitted to WebGL before batching.
const { outputFiles } = await build({
  stdin: { contents: 'export { MapAmbient } from "./components/catan/map/ambient"; export { createBoard } from "./lib/catan"; export { ambientSheep, pointInPolygon } from "./lib/catan-ambient";', resolveDir: fileURLToPath(new URL("../", import.meta.url)) },
  bundle: true, write: false, format: "iife", globalName: "api",
});
const gradient = () => ({ addColorStop() {} });
const ctx = {
  save() {}, restore() {}, translate() {}, scale() {}, drawImage() {}, fillRect() {}, beginPath() {}, arc() {}, ellipse() {}, fill() {}, stroke() {},
  createLinearGradient: gradient, createRadialGradient: gradient,
};
const viewport = { x: -420, y: -370, width: 840, height: 740 };

async function recording(t, { mobile = true, winter = false, ambient = true, missing = [], pending } = {}) {
  const { MapAmbient, createBoard, ambientSheep, pointInPolygon } = runInNewContext(outputFiles[0].text + ";api", {
    window: { matchMedia: () => ({ matches: mobile }) }, Path2D: class {},
    document: { createElement: () => ({ getContext: () => ctx }) },
  });
  const board = createBoard(() => 0);
  board.edges[0].owner = "owner";
  Object.assign(board.vertices[board.edges[0].a], { owner: "owner", building: "settlement" });
  const state = { game: { id: "atmosphere-preview", board, robberHex: -1 }, bounds: viewport, winter, water: !winter, ambient, visible: true, previewAtmosphere: true };
  const assets = [], uploaded = new Set();
  let calls, mask = null, layer;
  const renderer = new MapAmbient({
    async image(src) {
      const file = src.split("/").pop();
      assets.push(file);
      if (pending && assets.length > 1) return new Promise((_, reject) => pending.push(reject));
      if (missing.includes(file)) throw new Error(file);
      return { file, width: 1200, height: 1200, naturalWidth: 1200, naturalHeight: 1200 };
    },
    texture({ file, width, height }) {
      const texture = { file, width, height };
      uploaded.add(texture);
      return texture;
    },
    release(texture) { assert.ok(uploaded.delete(texture)); },
    land(value) { mask = value; },
    sprite(texture, x, y, w, h, angle = 0, opacity = 1, crop) {
      assert.ok(uploaded.has(texture));
      assert.ok([x, y, w, h, angle, opacity].every(Number.isFinite));
      if (opacity > 0) calls.push({ file: texture.file, x, y, w: Math.abs(w), h: Math.abs(h), crop, mask, layer, opacity });
    },
    circle(x, y, r, color, opacity) { if (opacity > 0) calls.push({ x, y, r, color, layer }); },
    line() { calls.push({ line: true, layer }); },
  });
  await renderer.prepare(state);
  t.after(() => { renderer.dispose(); assert.equal(uploaded.size, 0); });
  function draw(now, options = {}) {
    calls = [];
    const frame = { now, viewport, scale: 1, screenWidth: mobile ? 390 : 1440, screenHeight: 844, ...options };
    for (layer of ["draw", "pedestrians", "snow"]) renderer[layer](state, frame);
    assert.equal(mask, null, "Sea/land stencil cannot leak into board artwork");
    return calls;
  }
  const inLand = ({ x, y }) => board.hexes.some(hex => pointInPolygon({ x, y }, hex.vertices.map(id => board.vertices[id])));
  return { draw, state, assets, uploaded, inLand, sheep: ambientSheep(board).length, dispose: () => renderer.dispose() };
}

test("WebGL pairs bounded clouds with land shadows and freezes the whole active scene across gestures", async t => {
  for (const mobile of [true, false]) {
    const { draw, state, sheep } = await recording(t, { mobile });
    state.previewKind = "gull";
    draw(0);
    for (const scale of [.1, 1, 6]) {
      const frame = draw(500, { scale });
      const sky = frame.filter(c => c.file?.includes("clouds"));
      const clouds = sky.filter(c => c.mask === null);
      const shadows = sky.filter(c => c.mask === true);
      assert.equal(clouds.length, mobile ? 1 : 2);
      assert.equal(shadows.length, clouds.length);
      assert.equal(sky.filter(c => c.mask === false).length, 1, "Offshore fog");
      for (const [i, c] of clouds.entries()) {
        assert.ok(c.w * scale >= 89.99 && c.w * scale <= (mobile ? 140 : 220) + .01);
        assert.equal(shadows[i].x, c.x + 10);
        assert.equal(shadows[i].y, c.y + 12);
      }
      assert.equal(frame.filter(c => c.w === 28).length, mobile ? 2 : 3);
    }
    const before = draw(850);
    assert.deepEqual(draw(9_000, { interacting: true }), before);
    state.menuOpen = true;
    assert.deepEqual(draw(19_000), before);
    state.menuOpen = false;
    assert.deepEqual(draw(91_000), before);
    assert.notDeepEqual(draw(91_100), before);
    assert.equal(draw(91_200, { reduced: true }).length, sheep);
  }
});

test("Battery starts with only the resting flock, defers uploads during a gesture and reuses live art", async t => {
  const { draw, state, assets, uploaded, sheep } = await recording(t, { ambient: false });
  assert.deepEqual(assets, ["ambient-atlas-v1.png"]);
  const still = draw(0);
  assert.equal(still.length, sheep);
  assert.deepEqual(draw(20_000), still);
  state.ambient = true;
  draw(21_000);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(draw(22_000, { interacting: true }), still);
  assert.equal(uploaded.size, 1);
  assert.ok(draw(23_000).length > sheep);
  const loaded = assets.slice();
  state.ambient = false;
  assert.deepEqual(draw(24_000), still);
  state.ambient = true;
  assert.ok(draw(25_000).length > sheep);
  assert.deepEqual(assets, loaded);
  assert.equal(assets.filter(f => f.startsWith("ambient-atlas")).length, 1);
});

test("Abandoning a cold start during live artwork loading does not upload or request fallbacks", async t => {
  const pending = [];
  const { draw, state, assets, uploaded, dispose } = await recording(t, { ambient: false, winter: true, pending });
  state.ambient = true;
  draw(0);
  assert.ok(pending.length > 0);
  const requested = assets.slice();
  dispose();
  for (const reject of pending) reject(new DOMException("Aborted", "AbortError"));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(assets, requested);
  assert.equal(uploaded.size, 0);
});

test("Ships, creatures and ice actors move offshore in the right season, with wakes and tracks", async t => {
  for (const winter of [false, true]) {
    const { draw, state, inLand } = await recording(t, { winter });
    const actors = winter ? { ice_skater: 27, dog_sled: 54, ice_sailboat: 46 }
      : { sailboat: 44, pirate_ship: 88, leviathan: 108, sea_serpent: 108, dolphin: 40 };
    state.previewKind = winter ? "sailboat" : "ice_skater";
    draw(0);
    const start = draw(450);
    assert.equal(start.some(c => c.w === (winter ? 44 : 27)), false);
    assert.equal(start.some(c => c.layer === "snow"), winter);
    let time = 500;
    for (const [kind, size] of Object.entries(actors)) {
      state.previewKind = kind;
      draw(time);
      time += size === 108 ? 2800 : 500;
      const frame = draw(time);
      const actor = frame.find(c => c.w === size && c.mask === false);
      assert.ok(actor, kind);
      assert.ok(!inLand(actor), kind);
      for (const x of [actor.x - size / 2, actor.x + size / 2]) {
        for (const y of [actor.y - actor.h / 2, actor.y + actor.h / 2]) {
          assert.ok(!inLand({ x, y }), kind + " stays offshore");
          assert.ok(x >= viewport.x && x <= viewport.x + viewport.width && y >= viewport.y && y <= viewport.y + viewport.height,
            kind + " fits inside the camera");
        }
      }
      const next = draw(time + 100).find(c => c.w === size && c.mask === false);
      assert.ok(next && Math.hypot(next.x - actor.x, next.y - actor.y) > 0, kind);
      if (winter) assert.equal(frame.filter(c => c.line).length, 2);
      if (["sailboat", "pirate_ship"].includes(kind)) assert.ok(frame.some(c => c.w === size * 18 / 44));
      time += 200;
    }
  }
});

test("Pedestrians use the road layer and walking sheep replace exactly one resting sprite", async t => {
  const { draw, state, sheep } = await recording(t);
  state.previewKind = "pedestrian";
  draw(0);
  assert.equal(draw(500).filter(c => c.layer === "pedestrians").length, 1);
  state.previewKind = "sheep";
  draw(600);
  const flock = draw(1500).filter(c => c.w === 18);
  assert.equal(flock.length, sheep);
  assert.equal(flock.filter(c => c.crop.x > 0).length, 1);
});

test("Optional atlas failures retain surf and the winter flock falls back independently of ice actors", async t => {
  const classic = await recording(t, { missing: ["clouds-atlas-v1.png"] });
  classic.draw(0);
  assert.ok(classic.draw(3200).some(c => c.w === 42 && c.mask === false));
  const winter = await recording(t, { winter: true, missing: ["ambient-atlas-winter-v1.png", "ice-actors-v1.png"] });
  winter.state.previewKind = "ice_sailboat";
  winter.draw(0);
  const frame = winter.draw(500);
  assert.ok(!frame.some(c => c.w === 46));
  assert.equal(frame.filter(c => c.file === "ambient-atlas-v1.png").length, winter.sheep);
});
