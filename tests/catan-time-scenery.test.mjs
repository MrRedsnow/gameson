import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test, { after } from "node:test";
import { build } from "esbuild";
import { createBoard } from "../lib/catan.ts";

const root = resolve(import.meta.dirname, "..");
const output = resolve(root, `.wrangler/test-artifacts/catan-time-scenery-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: `
    export { makeTimeScenery } from "./components/catan/three/time-scenery";
    export { ambientHarborExclusions, ambientRandom, segmentDistance } from "./lib/catan-ambient";
  `, resolveDir: root, loader: "ts" },
  bundle: true, platform: "node", format: "cjs", outfile: output,
});
after(() => rm(output, { force: true }));
const { makeTimeScenery, ambientHarborExclusions, ambientRandom, segmentDistance } = createRequire(import.meta.url)(output);

test("Noon stays unchanged, gulls fly at dawn, and the coastal bats and beacon animate with the island clock", () => {
  const board = createBoard(() => 0);
  const original = structuredClone(board);
  for (const winter of [true, false]) for (const detailed of [true, false]) {
    const make = time => makeTimeScenery({ board }, time, winter, detailed);
    assert.equal(make("noon").group.children.length, 0);
    const morning = make("morning");
    const gulls = morning.group.getObjectByName("dawn-gulls");
    const start = gulls.position.clone();
    morning.update(2);
    assert.ok(gulls.position.distanceTo(start) > 10);
    assert.equal(morning.group.getObjectByName("twilight-lights"), undefined);
    const evening = make("evening");
    assert.equal(evening.group.getObjectByName("lighthouse-beam"), undefined);
    const night = make("night");
    const beam = night.group.getObjectByName("lighthouse-beam");
    const bats = night.group.getObjectsByProperty("name", "coastal-bat");
    assert.equal(bats.length, 2);
    const pose = () => [beam.rotation.y, bats[0].position.x, bats[0].children[0].rotation.x];
    const initial = pose();
    night.update(1);
    pose().forEach((value, i) => assert.notEqual(value, initial[i]));
    night.update(0);
    assert.deepEqual(pose(), initial);
    night.group.updateMatrixWorld();
    night.group.traverse(object => assert.ok(object.matrixWorld.elements.every(Number.isFinite)));
  }
  assert.deepEqual(board, original);
});

test("Evening lanterns follow settlement and city previews without duplicating an existing lamp", () => {
  const board = createBoard(() => 0);
  const lamps = preview => {
    const { group, lights } = makeTimeScenery({ board }, "evening", false, true, preview);
    const mesh = group.getObjectByName("door-lanterns");
    assert.deepEqual(lights.map(light => light.kind), mesh ? ["house"] : []);
    return { geometry: mesh?.geometry.attributes.position.array, source: lights[0]?.point };
  };
  assert.equal(lamps().geometry, undefined);
  const house = lamps({ id: 0, kind: "settlement" });
  Object.assign(board.vertices[0], { owner: "guest", building: "settlement" });
  assert.deepEqual(lamps(), house);
  const upgrade = lamps({ id: 0, kind: "city" });
  assert.equal(upgrade.geometry.length, house.geometry.length);
  assert.notDeepEqual(upgrade.geometry, house.geometry);
  assert.notDeepEqual(upgrade.source, house.source);
  board.vertices[0].building = "city";
  assert.deepEqual(lamps(), upgrade);
  const night = makeTimeScenery({ board }, "night", false, true);
  assert.deepEqual(night.lights.filter(light => light.kind === "house"), [{ kind: "house", point: upgrade.source }]);
});

test("House lights leave each modeled pane along the wall normal, including a previewed town tower", () => {
  const board = createBoard(() => 0);
  const vertex = board.vertices[0];
  Object.assign(vertex, { owner: "guest", building: "settlement" });
  for (const detailed of [true, false]) for (const winter of [true, false]) {
    function windows(time, preview = null) {
      const { group, lights } = makeTimeScenery({ board }, time, winter, detailed, preview);
      const panes = lights.filter(light => light.kind === "window");
      const shafts = group.getObjectByName("window-beams");
      assert.equal(shafts?.geometry.attributes.position.count ?? 0, panes.length * 6);
      return panes;
    }
    for (const time of ["morning", "noon", "evening"]) assert.deepEqual(windows(time), []);
    const panes = windows("night");
    const city = windows("night", { id: vertex.id, kind: "city" });
    assert.equal(panes.length, detailed ? 4 : 2);
    assert.equal(city.length, panes.length + 1);
    assert.ok(city.at(-1).point[1] > city[0].point[1]);
    for (const { point: [x, y, z], direction: [dx, dz] } of [...panes, ...city]) {
      assert.ok(y > 0 && Math.abs(Math.hypot(dx, dz) - 1) < 1e-6);
      assert.ok((x - vertex.x) * dx + (z - vertex.y) * dz > 7, "Light must travel out of the building");
    }
    if (detailed) {
      const [x, z] = panes[0].direction, [u, v] = panes[1].direction;
      assert.ok(Math.abs(x * u + z * v) < 1e-6, "Front and side windows illuminate perpendicular paths");
    }
  }
});

test("The tower clears the shoreline, upright harbor labels and tilted boat masts across all island sizes", () => {
  for (const tier of ["3-4", "5-6", "7-8"]) for (let seed = 0; seed < 10; seed++) {
    const random = ambientRandom("lighthouse-" + seed);
    const board = createBoard(seed ? n => Math.floor(random() * n) : () => 0, tier);
    const tower = makeTimeScenery({ board }, "night", false, false).group.getObjectByName("lighthouse");
    assert.ok(tower);
    const base = { x: tower.position.x, y: tower.position.z };
    const tip = { x: base.x, y: base.y - 48 };
    for (const edge of board.edges.filter(e => e.hexes.length === 1)) {
      assert.ok(segmentDistance(base, board.vertices[edge.a], board.vertices[edge.b]) > 25);
    }
    for (const port of ambientHarborExclusions(board, "3d")) {
      const bottom = port.kind === "boat" ? { x: base.x, y: base.y + 42 } : base;
      assert.ok(segmentDistance(port.point, tip, bottom) >= port.radius);
    }
  }
});

test("Every owned road gets exactly one facing pair at night, with depth-tested light sources at both lenses", () => {
  for (const tier of ["3-4", "5-6", "7-8"]) {
    const board = createBoard(() => 0, tier);
    const original = structuredClone(board);
    const game = { id: "lanterns", board, robberHex: -1 };
    const roads = board.edges.filter(edge => edge.id % 3 !== 1);
    for (const road of roads) road.owner = road.id % 2 ? "red" : "white";
    const afterBuilding = structuredClone(board);
    for (const winter of [false, true]) for (const detailed of [false, true]) {
      const scene = makeTimeScenery(game, "night", winter, detailed);
      const posts = scene.group.getObjectByName("outdoor-lanterns");
      const halos = scene.group.getObjectByName("outdoor-halos");
      const lights = scene.lights.filter(light => light.kind === "road");
      assert.equal(lights.length, 2 * roads.length);
      assert.equal(posts.count, scene.lights.filter(({ kind }) => kind === "road" || kind === "pasture").length);
      assert.equal(halos.count, posts.count);
      assert.ok(posts.castShadow && posts.material.depthTest && halos.material.depthTest);
      const matrix = posts.matrix.clone();
      for (const [i, road] of roads.entries()) {
        const a = board.vertices[road.a], b = board.vertices[road.b];
        const [left, right] = lights.slice(2 * i, 2 * i + 2).map(light => light.point);
        assert.ok(Math.abs(left[0] + right[0] - a.x - b.x) < 1e-6);
        assert.ok(Math.abs(left[2] + right[2] - a.y - b.y) < 1e-6);
        assert.ok(Math.abs((left[0] - right[0]) * (a.x - b.x) + (left[2] - right[2]) * (a.y - b.y)) < 1e-6);
        for (const [j, point] of [left, right].entries()) {
          assert.ok(segmentDistance({ x: point[0], y: point[2] }, a, b) > 3.75 + 2.02);
          posts.getMatrixAt(2 * i + j, matrix);
          assert.ok(posts.position.clone().set(0, 8.5, 0).applyMatrix4(matrix).distanceTo(posts.position.clone().fromArray(point)) < .001);
          halos.getMatrixAt(2 * i + j, matrix);
          assert.ok(halos.position.clone().setFromMatrixPosition(matrix).distanceTo(halos.position.clone().fromArray(point)) < .001);
        }
      }
    }
    assert.deepEqual(board, afterBuilding);
    for (const time of ["morning", "noon", "evening"]) {
      assert.equal(makeTimeScenery(game, time, false, false).group.getObjectByName("outdoor-lanterns"), undefined);
    }
    const empty = makeTimeScenery({ ...game, board: original }, "night", false, false);
    assert.ok(!empty.lights.some(light => light.kind === "road"));
  }
});

test("Only numbered fields cast a centered diffuse light, exclusively at night", () => {
  const board = createBoard(() => 0, "7-8");
  const numbered = board.hexes.filter(hex => hex.number);
  const game = { id: "discs", board, robberHex: numbered[0].id };
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const discs = time => makeTimeScenery(game, time, winter, detailed).lights
      .filter(light => light.kind === "token").map(light => light.point);
    for (const time of ["morning", "noon", "evening"]) assert.deepEqual(discs(time), []);
    assert.deepEqual(discs("night"), numbered.map(hex => [hex.x, 0, hex.y]));
  }
});

test("Night pasture posts are sparse and stable, clear the animals and give way to the robber", () => {
  const board = createBoard(() => 0, "7-8");
  const fields = board.hexes.filter(hex => hex.resource === "wool");
  const lamps = (id, winter, detailed, robberHex = -1) =>
    makeTimeScenery({ board, id, robberHex }, "night", winter, detailed).lights.filter(light => light.kind === "pasture");
  const fixed = lamps("quiet", true, true);
  assert.equal(fixed.length, Math.ceil(fields.length / 2));
  assert.deepEqual(fixed, lamps("quiet", false, false));
  assert.notDeepEqual(fixed, lamps("other", true, true));
  for (const { point: [x, y, z] } of fixed) {
    const field = fields.find(hex => Math.hypot(x - hex.x, z - hex.y) < 31);
    assert.ok(field && y > 0);
    assert.ok(Math.abs(x - field.x) <= 6 && field.y - z >= 27);
    assert.equal(lamps("quiet", true, true, field.id).length, fixed.length - 1);
  }
});

test("Night fireflies glow more strongly than the evening motes in either season", () => {
  const board = createBoard(() => 0);
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const lit = time => makeTimeScenery({ board }, time, winter, detailed).group.getObjectByName("twilight-lights");
    const dusk = lit("evening"), night = lit("night");
    // The first glow at night is the fixed lighthouse lens.
    const sizes = mesh => Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.getX(i));
    const motes = sizes(night).slice(1);
    assert.equal(motes.length - dusk.count, board.hexes.filter(hex => hex.resource === "wood").length);
    assert.ok(Math.max(...motes) > Math.max(...sizes(dusk)));
  }
});
