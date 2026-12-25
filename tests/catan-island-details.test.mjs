import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";
import { Color } from "three";
import { createBoard } from "../lib/catan.ts";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, `.wrangler/test-artifacts/catan-island-details-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: 'export * from "./lib/catan-weather"; export { harborGeometry } from "./components/catan/three/pieces-harbors";', resolveDir: root, loader: "ts" },
  bundle: true, packages: "external", platform: "node", format: "cjs", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const { islandWeatherAt, WEATHER_CYCLE_MS, weatherParticles, harborGeometry } = createRequire(import.meta.url)(output);

test("the island gets one 45-second shower every ten minutes on a shared game clock", () => {
  const offset = 1_798_650_000_000;
  assert.equal(WEATHER_CYCLE_MS, 600_000);
  assert.notDeepEqual(islandWeatherAt("harbor", offset), islandWeatherAt("bay", offset));
  for (const id of ["harbor", "bay", "rain"]) {
    const at = time => islandWeatherAt(id, time);
    const initial = at(offset);
    const start = offset - initial.elapsed + (initial.kind === "clear" ? initial.duration : 0);
    const shower = at(start);
    assert.deepEqual(shower, { kind: "rain", duration: 45_000, elapsed: 0, mirror: shower.mirror });
    assert.deepEqual(at(start + 44_999), { ...shower, elapsed: 44_999 });
    const dry = at(start + 45_000);
    assert.deepEqual(dry, { kind: "clear", duration: 555_000, elapsed: 0, mirror: shower.mirror });
    assert.deepEqual(at(start + WEATHER_CYCLE_MS - 1), { ...dry, elapsed: 554_999 });
    assert.deepEqual(at(start + WEATHER_CYCLE_MS), { ...shower, mirror: !shower.mirror });
    assert.deepEqual(at(offset), initial);
  }
});

test("rain tiles have no cut-off streaks along the repeat seams", () => {
  for (const near of [true, false]) {
    const { width, height, drops } = weatherParticles(near);
    assert.ok(drops.length > 0 && drops.length <= 20);
    for (const { x, y, radius, length, opacity } of drops) {
      assert.ok(x > radius && x + radius < width && y > radius && y + length < height);
      assert.ok(opacity > 0 && opacity < 1);
    }
  }
});

test("alternate 3D fleets preserve the resource markings, fixed piers and winter moorings", () => {
  const board = createBoard(() => 0);
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const classic = harborGeometry(board, winter, detailed);
    const explicit = harborGeometry(board, winter, detailed, "classic");
    assert.deepEqual(classic.attributes.position.array, explicit.attributes.position.array);
    assert.deepEqual(classic.attributes.color.array, explicit.attributes.color.array);
    for (const [style, paint] of [["merchant", "a82921"], ["royal", "173b92"]]) {
      const vessel = harborGeometry(board, winter, detailed, style);
      const { position, color } = vessel.attributes;
      assert.equal(position.count, color.count);
      assert.ok(position.array.every(Number.isFinite));
      const colors = new Set();
      const sample = new Color();
      for (let i = 0; i < color.count; i++) colors.add(sample.fromBufferAttribute(color, i).getHexString());
      for (const expected of [paint, "0e8a52", "82bb16", "e24318", "3943be", "ff9300", "ee1833"]) assert.ok(colors.has(expected));
      assert.equal(vessel.morphAttributes.position?.length ?? 0, winter ? 0 : 2);
      for (const motion of vessel.morphAttributes.position ?? []) {
        assert.equal(motion.count, position.count);
        assert.ok(motion.array.every(Number.isFinite));
        assert.ok(motion.array.slice(0, 3 * 36).every(n => n === 0));
        assert.ok(motion.array.some(n => Math.abs(n) > 1));
      }
      vessel.dispose();
    }
    classic.dispose();
    explicit.dispose();
  }
});
