import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, `.wrangler/test-artifacts/catan-mines-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: `
    export { makeTerrain } from "./components/catan/three/terrain";
    export { makeMines } from "./components/catan/three/mines";
    export { Matrix4, Vector3 } from "three";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "cjs", outfile: output,
});
after(() => rm(output, { force: true }));
const { makeTerrain, makeMines, Matrix4, Vector3 } = createRequire(import.meta.url)(output);

test("Only ore tiles have mines, with stable locations in both seasons and quality levels", async t => {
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
  // Exercise all three mountain profiles, including a tile occupied by the robber.
  const hexes = ["ore", "ore", "ore", "wood", "wool", "grain", "brick", "desert"].map((resource, q) =>
    ({ resource, q, r: 0, id: q, x: (q - 1) * 108, y: 43 }));
  const game = { id: "mines", board: { hexes }, robberHex: 1 };
  const originalGame = structuredClone(game);
  let reference;
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const terrain = await makeTerrain(game, winter, detailed);
    const sites = terrain.mines;
    assert.deepEqual(sites.map(({ x, z }) => [x, z]), hexes.filter(h => h.resource === "ore").map(h => [h.x, h.y]));
    assert.deepEqual(new Set(sites.map(site => site.side)), new Set([-1, 1]));
    reference ??= structuredClone(sites);
    terrain.setRobber(0);
    assert.deepEqual(sites, reference);
    for (const child of terrain.children) {
      child.geometry.dispose();
      child.material.map?.dispose();
      child.material.dispose();
    }
  }
  assert.deepEqual(game, originalGame);

  // A near peak projected over the track should move the portal to the
  // opposite flank, regardless of the variant's usual orientation.
  for (const q of [-1, 0]) {
    const neighbor = { q, r: 1, id: 1, x: (q + .5) * 54 * Math.sqrt(3), y: 124, resource: "ore" };
    const terrain = await makeTerrain({ ...game, board: { hexes: [{ ...hexes[0], x: 0 }, neighbor] } }, false, true);
    assert.equal(terrain.mines[0].side, q === -1 ? -1 : 1);
    for (const child of terrain.children) {
      child.geometry.dispose();
      child.material.map?.dispose();
      child.material.dispose();
    }
  }
});

test("Ore carts climb and descend clear of the numbers and roads, with night lamps along each track", () => {
  const sites = [{ x: -96, z: 81, side: 1 }, { x: 97, z: -37, side: -1 }];
  const original = structuredClone(sites);
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const { group, lights, setNight, update } = makeMines(sites, winter, detailed);
    assert.ok(group.getObjectByName("mine-works").isMesh);
    const carts = group.getObjectByName("mine-carts");
    const lamps = group.getObjectByName("mine-lights");
    assert.ok(carts.isInstancedMesh);
    assert.equal(carts.count, sites.length);
    assert.equal(lamps.visible, false);
    const sources = structuredClone(lights);
    const paths = sites.map(() => []);
    const matrix = new Matrix4();
    const elevation = 48 * Math.PI / 180;
    for (let t = 0; t <= 15; t += .25) {
      update(t);
      if (t === 4 || t === 10) {
        const pose = carts.instanceMatrix.array.slice();
        setNight(t === 4);
        assert.equal(lamps.visible, t === 4);
        assert.deepEqual(carts.instanceMatrix.array, pose, "Switching light must not reset the carts");
        update(t);
        assert.deepEqual(carts.instanceMatrix.array, pose, "Repeated timestamps must not advance the carts");
      }
      sites.forEach((site, i) => {
        carts.getMatrixAt(i, matrix);
        assert.ok(matrix.elements.every(Number.isFinite));
        const position = new Vector3().setFromMatrixPosition(matrix);
        const x = Math.abs(position.x - site.x), z = position.z - site.z;
        assert.ok(x < 42 && x * .5 + Math.abs(z) * Math.sqrt(3) / 2 < 42, "Cart stays inside the road boundary");
        assert.ok(Math.hypot(x, z * Math.sin(elevation) - position.y * Math.cos(elevation)) > 15,
          "The cart clears the number at the overview angle");
        paths[i].push(position);
      });
    }
    assert.deepEqual(lights, sources);
    assert.equal(lights.length, 4 * sites.length);
    for (const [i, path] of paths.entries()) {
      const { x, z } = sites[i];
      const local = lights.filter(({ point }) => Math.hypot(point[0] - x, point[2] - z) < 46);
      assert.equal(local.length, 4);
      assert.ok(local.every(light => light.kind === "mine" && light.point[1] > 0));
      const top = path.reduce((a, b) => a.y > b.y ? a : b);
      const bottom = path.reduce((a, b) => a.y < b.y ? a : b);
      assert.ok(top.y - bottom.y > 4 && Math.hypot(top.x - bottom.x, top.z - bottom.z) > 15);
      assert.ok(path.some((p, j) => j && p.y > path[j - 1].y) && path.some((p, j) => j && p.y < path[j - 1].y));
      assert.ok(path.every(p => local.some(({ point }) => Math.hypot(point[0] - p.x, point[2] - p.z) < 16)),
        "The lamps cover the entire route from portal to lower end");
    }
  }
  assert.deepEqual(sites, original);
});

test("No ore means no mine geometry, lamps or moving parts", () => {
  const mines = makeMines([], false, true);
  mines.setNight(true);
  mines.update(1);
  assert.equal(mines.group.children.length, 0);
  assert.deepEqual(mines.lights, []);
});
