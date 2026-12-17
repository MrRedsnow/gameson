import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, `.wrangler/test-artifacts/catan-field-lights-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: `
    export { makeTerrain } from "./components/catan/three/terrain";
    export { makeFieldLights } from "./components/catan/three/field-lights";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "cjs", outfile: output,
});
after(() => rm(output, { force: true }));
const { makeTerrain, makeFieldLights } = createRequire(import.meta.url)(output);

test("Kilns and harvest lanterns mirror with their terrain and leave number discs clear", async t => {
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
  const hexes = ["brick", "brick", "wood", "grain", "grain", "desert"].map((resource, q) =>
    ({ resource, q, r: 0, id: q, x: (q - 2) * 108, y: -81 }));
  const game = { id: "field-lights", board: { hexes }, robberHex: 0 };
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const { fieldSites } = await makeTerrain(game, winter, detailed);
    assert.deepEqual(fieldSites.map(site => site.id).sort(), [0, 1, 3, 4]);
    const { group, lights, update } = makeFieldLights(fieldSites, winter, detailed);
    assert.equal(lights.length, fieldSites.length);
    for (const site of fieldSites) {
      const hex = hexes[site.id], brick = hex.resource === "brick";
      assert.equal(site.kind, hex.resource);
      assert.equal(site.side, hex.q % 3 === 0 ? 1 : -1);
      assert.equal(Math.sign(site.x - hex.x), brick ? site.side : -site.side);
      const local = lights.filter(({ point: [x,,z] }) => Math.hypot(x - site.x, z - site.z) < 14);
      assert.equal(local.length, 1);
      assert.equal(local[0].kind, brick ? "kiln" : "harvest");
      const [x, y, z] = local[0].point;
      assert.ok(y > 0 && z > hex.y && Math.hypot(x - hex.x, z - hex.y) > 20);
    }
    function pose() {
      group.updateMatrixWorld(true);
      const values = [];
      group.traverse(object => {
        if (object.isMesh) values.push(...object.matrixWorld.elements);
        if (object.isInstancedMesh) values.push(...object.instanceMatrix.array);
      });
      assert.ok(values.every(Number.isFinite));
      return values;
    }
    const initial = pose();
    update(1);
    assert.notDeepEqual(pose(), initial);
    update(0);
    assert.deepEqual(pose(), initial);
  }
});

test("Boards without clay or grain need no field lights", () => {
  const { group, lights, update } = makeFieldLights([], false, true);
  update(1);
  assert.deepEqual(lights, []);
  assert.equal(group.getObjectsByProperty("isMesh", true).length, 0);
});
