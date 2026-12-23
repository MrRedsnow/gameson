import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { Group } from "three";
import { createBoard } from "../lib/catan.ts";

const { outputFiles } = await build({
  stdin: { resolveDir: new URL("../", import.meta.url).pathname, contents: `
    export { cargoRoutes, cargoFrame } from "./lib/catan-cargo";
    export { harborLayouts } from "./lib/catan-harbor";
    export { cargoVoyages } from "./components/catan/three/cargo";
    export { MapCargo } from "./components/catan/map/cargo";
  ` },
  bundle: true, packages: "external", platform: "node", format: "cjs", write: false,
});
const { cargoRoutes, cargoFrame, harborLayouts, cargoVoyages, MapCargo } = runInNewContext(outputFiles[0].text + ";module.exports", {
  require: createRequire(import.meta.url), module: { exports: {} },
  document: { createElement: () => ({ getContext: () => ({ scale() {}, translate() {}, fill() {} }) }) }, Path2D: class {},
});

test("cargo moves between distinct piers clear of shore, boats and labels on every island size", () => {
  let seed = 794;
  const random = n => (seed = Math.imul(seed, 16807) >>> 0) % n;
  for (const tier of ["3-4", "5-6", "7-8"]) for (let i = 0; i < 10; i++) {
    const board = createBoard(i ? random : () => 0, tier);
    for (const view of ["2d", "3d"]) {
      const routes = cargoRoutes(board, view);
      const ports = harborLayouts(board, view);
      assert.ok(routes.length > 0);
      for (const route of routes) {
        const { from, to, duration } = route;
        assert.notEqual(from.edge, to.edge);
        assert.deepEqual(cargoFrame([route], .4).parcel, from.pier);
        assert.deepEqual(cargoFrame([route], duration + 3.8).parcel, to.pier);
        assert.equal(cargoFrame([route], duration + 5), null);
        for (let k = 0; k <= 60; k++) {
          const { point, yaw, wake } = cargoFrame([route], 2 + duration * k / 60);
          const { x, y } = point;
          assert.ok(Number.isFinite(yaw) && wake >= 0 && wake <= 1);
          // Independent distance check to the convex hull along the radial normal.
          const radius = Math.hypot(x, y);
          assert.ok(board.vertices.every(v => radius - (v.x * x + v.y * y) / radius >= 21));
          for (const { coast, boat } of ports) {
            assert.ok(Math.hypot(x - boat.x, y - boat.y) >= 42);
            assert.ok(Math.hypot(x - 1.29 * coast.x, y - 1.29 * coast.y) >= 42);
          }
        }
      }
    }
  }
  assert.equal(cargoFrame([], 1), null);
});

test("3D cargo transfers the load, pauses through menus and leaves blade marks on ice", () => {
  const board = createBoard(() => 0);
  for (const winter of [true, false]) for (const style of ["classic", "merchant", "royal"]) {
    const group = new Group();
    const update = cargoVoyages(group, board, style, winter, true);
    const boat = group.getObjectByName(winter ? "cargo-ice-boat" : "cargo-boat");
    const crate = group.getObjectByName("cargo-crate");
    const [trail] = boat.children;
    update(0, false, true);
    update(.4, false, true);
    assert.ok(boat.visible && boat.position.distanceTo(crate.position) > 10);
    update(5, false, true);
    assert.ok(boat.position.distanceTo(crate.position) < 10 && trail.visible);
    const position = boat.position.clone();
    update(9, true, true);
    update(250, false, true);
    assert.deepEqual(boat.position, position);
    update(251, false, false);
    assert.notDeepEqual(boat.position, position);
    assert.equal(trail.visible, winter);
    group.traverse(object => {
      if (!object.isMesh) return;
      assert.ok(object.geometry.attributes.position.array.every(Number.isFinite));
      object.geometry.dispose();
      object.material.dispose();
    });
  }
});

test("the WebGL map uses the shared motion and releases textures after a style change", () => {
  const board = createBoard(() => 0);
  const state = { game: { board }, winter: false, water: true, shipStyle: "classic" };
  const sprites = new Set(), drawn = [];
  let mask;
  const renderer = new MapCargo({
    texture(canvas) { sprites.add(canvas); return canvas; },
    release(texture) { assert.ok(sprites.delete(texture)); },
    land(value) { mask = value; },
    sprite(texture, x, y) { assert.equal(mask, false); drawn.push({ texture, x, y }); },
  });
  renderer.draw(state, 5);
  assert.equal(drawn.length, 3);
  assert.equal(mask, null);
  const { point } = cargoFrame(cargoRoutes(board), 5);
  assert.equal(drawn[1].x, point.x);
  assert.equal(drawn[1].y, point.y);
  renderer.draw({ ...state, shipStyle: "royal", water: false }, 6);
  assert.equal(drawn.length, 5);
  assert.ok(!sprites.has(drawn[1].texture));
  renderer.dispose();
  assert.equal(sprites.size, 0);
});
