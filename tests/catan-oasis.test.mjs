import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, `.wrangler/test-artifacts/catan-oasis-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: `
    export { makeTerrain } from "./components/catan/three/terrain";
    export { makeOasis } from "./components/catan/three/oasis";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "cjs", outfile: output,
});
after(() => rm(output, { force: true }));
const { makeTerrain, makeOasis } = createRequire(import.meta.url)(output);

test("Only the desert reserves a pool, mirrored with the dunes in both seasons and quality levels", async t => {
  const context = {
    drawImage() {}, save() {}, restore() {}, setTransform() {}, fillRect() {}, translate() {}, scale() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const original = { document: globalThis.document, Image: globalThis.Image };
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  globalThis.Image = class { async decode() {} };
  const hex = { id: 0, q: 0, r: 0, x: -67, y: 81, resource: "desert" };
  const terrainFor = (tile, winter, detailed) =>
    makeTerrain({ id: "oasis", board: { hexes: [tile] }, robberHex: 0 }, winter, detailed);
  assert.equal((await terrainFor({ ...hex, resource: "brick" }, false, true)).oasis, undefined);
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    for (const [q, side] of [[0, 1], [1, -1]]) {
      const terrain = await terrainFor({ ...hex, q }, winter, detailed);
      const site = { x: hex.x + 25 * side, z: hex.y - 10, side };
      assert.deepEqual(terrain.oasis, site);
      terrain.setRobber(-1);
      assert.deepEqual(terrain.oasis, site);
      const { group } = makeOasis(terrain.oasis, winter, detailed);
      assert.deepEqual(group.position.toArray(), [site.x, 0, site.z]);
      assert.equal(group.scale.x, -side);
    }
  }
});

test("The oasis casts local turquoise light and its animation resets to a stable still frame", () => {
  const site = { x: 82, z: -37, side: -1 };
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const { group, update } = makeOasis(site, winter, detailed);
    const [light] = group.getObjectsByProperty("isPointLight", true);
    assert.ok(light && light.intensity > 0 && light.distance > 0 && light.distance < 54);
    assert.ok(light.color.g > light.color.r && light.color.b > light.color.r);
    assert.ok(light.position.y > 0 && Math.hypot(light.position.x, light.position.z) < 10);
    group.traverse(object => {
      if (object.isMesh) assert.ok(object.geometry.attributes.position.array.every(Number.isFinite));
    });
    const initial = light.intensity;
    update(1);
    assert.ok(Number.isFinite(light.intensity) && light.intensity > 0);
    assert.notEqual(light.intensity, initial);
    update(0);
    assert.equal(light.intensity, initial);
  }
});
