import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { createBoard, legalSettlements } from "../lib/catan.ts";

const require = createRequire(import.meta.url);
const { Box3, Color, Vector3, Vector4 } = require("three");
const { outputFiles } = await build({
  stdin: { contents: `
    export { chimneyTop, makeBuildingPreview, makePieces } from "./components/catan/three/pieces";
    export { buildingTarget } from "./components/catan/three/building-layout";
    export { makeTimeScenery } from "./components/catan/three/time-scenery";
  `, resolveDir: resolve(import.meta.dirname, "..") },
  bundle: true, write: false, platform: "node", packages: "external", format: "iife", globalName: "api",
});
const { makeBuildingPreview, makePieces, buildingTarget, chimneyTop, makeTimeScenery } = runInNewContext(outputFiles[0].text + ";api", { require });

function town(...counts) {
  const board = createBoard(() => 0);
  const players = counts.map((city, i) => ({ id: "p" + i, color: i, pieces: { city } }));
  for (const player of players) {
    for (let i = 0; i < player.pieces.city; i++) {
      const id = legalSettlements({ board }, player.id, true)[0];
      Object.assign(board.vertices[id], { owner: player.id, building: "city" });
    }
  }
  return { board, players, me: players[0], robberHex: 0 };
}

function hasPaint(mesh, paint) {
  const { color } = mesh.geometry.attributes;
  const rgb = new Color(paint);
  for (let i = 0; i < color.count; i++) {
    if (Math.abs(color.getX(i) - rgb.r) + Math.abs(color.getY(i) - rgb.g) + Math.abs(color.getZ(i) - rgb.b) < .0001) return true;
  }
  return false;
}

test("Market and palace replace the classic model, match their previews and fit the existing 3D hit areas", () => {
  for (const detailed of [false, true]) for (const winter of [false, true]) {
    const game = town(1);
    const next = legalSettlements({ board: game.board }, game.me.id, true)[0];
    Object.assign(game.board.vertices[next], { owner: game.me.id, building: "settlement" });
    for (const style of ["market", "palace"]) {
      const pieces = makePieces(game, winter, detailed, new Vector4(), undefined, style);
      for (const id of [0, next]) {
        const { building } = game.board.vertices[id];
        const preview = makeBuildingPreview(game, id, building, winter, detailed, new Vector4(), undefined, style);
        const [body, rim] = pieces.getObjectByName("vertex-" + id).children;
        const { position, color } = body.geometry.attributes;
        assert.equal(body.geometry, rim.geometry);
        assert.deepEqual(position.array, preview.children[0].geometry.attributes.position.array);
        assert.deepEqual(color.array, preview.children[0].geometry.attributes.color.array);
        for (const paint of style === "market" ? ["#df2637", "#fff6df"] : ["#2454ac", "#ffc459"]) {
          assert.ok(hasPaint(body, paint), style + " " + paint);
        }
        const classic = makeBuildingPreview(game, id, building, winter, detailed, new Vector4());
        const base = classic.children[0].geometry.attributes;
        const plinth = 3 * 66 * 3; // Three octagonal prisms of 66 vertices, each with RGB paint.
        assert.deepEqual(color.array.slice(0, plinth), base.color.array.slice(0, plinth), "Preserve the player-colored plinth");
        assert.ok(hasPaint(classic.children[0], "#ffe6b4"));
        assert.ok(!hasPaint(body, "#ffe6b4"), "The classic plaster house must not remain underneath");
        assert.ok(hasPaint(body, "#f4f9ff") === winter);
        assert.ok(position.count - base.position.count <= (detailed ? 550 : 250));
        preview.position.set(0, 0, 0);
        preview.updateMatrixWorld();
        const point = new Vector3();
        for (const [pitch, yaw] of [[48, 0], [38, 0], [50, 0], [40, -5.5], [40, 5.5]]) {
          const angle = pitch * Math.PI / 180, turn = yaw * Math.PI / 180;
          const { body, tower } = buildingTarget(0, 0, building === "city", 0, angle);
          for (let i = 0; i < position.count; i++) {
            point.fromBufferAttribute(position, i).applyMatrix4(preview.matrixWorld);
            const x = point.x - point.y * Math.sin(turn) / Math.tan(angle);
            const y = point.z - point.y * Math.cos(turn) / Math.tan(angle);
            assert.ok([body, tower].some(r => r && x >= r.x && x <= r.x+r.width && y >= r.y && y <= r.y+r.height));
          }
        }
      }
    }
  }
});

test("The smoke and night beams align with the chimney, lanterns and windows of each new model", () => {
  for (const style of ["market", "palace"]) for (const kind of ["settlement", "city"]) for (const detailed of [true, false]) {
    const game = town(0);
    const preview = makeBuildingPreview(game, 0, kind, true, detailed, new Vector4(), undefined, style);
    preview.updateMatrixWorld();
    const { position, color } = preview.children[0].geometry.attributes;
    const { lights } = makeTimeScenery(game, "night", true, detailed, { id: 0, kind }, style);
    const beams = lights.filter(light => light.kind === "window");
    assert.equal(beams.length, 2);
    function checkAnchor(center, paint) {
      const bounds = new Box3();
      const vertex = new Vector3(), sample = new Color();
      for (let i = 0; i < position.count; i++) {
        if (sample.fromBufferAttribute(color, i).getHex() !== paint) continue;
        vertex.fromBufferAttribute(position, i).applyMatrix4(preview.matrixWorld);
        if (center.distanceTo(vertex) < 4) bounds.expandByPoint(vertex);
      }
      assert.ok(!bounds.isEmpty() && bounds.getCenter(vertex).distanceTo(center) < .001);
    }
    checkAnchor(chimneyTop(kind).add(preview.position), 0x271524);
    for (const beam of beams) checkAnchor(new Vector3(...beam.point), 0xffdb58);
  }
});

test("City squares add stock, shoppers and night lanterns per owner in three draws across the island", () => {
  for (const detailed of [false, true]) {
    const sizes = [];
    for (const count of [0, 1, 2, 3, 4]) {
      const pieces = makePieces(town(count), false, detailed, new Vector4());
      const squares = pieces.getObjectByName("city-squares");
      if (!count) {
        assert.equal(squares, undefined);
        pieces.updateCities(1);
        continue;
      }
      sizes.push(squares.geometry.attributes.position.count / count);
      assert.equal(hasPaint(squares, "#bb703e"), count >= 2, "Additional goods");
      assert.equal(hasPaint(squares, "#ffdb58"), count >= 3, "The lantern uses the same emissive paint as windows");
      assert.equal(squares.material, pieces.getObjectByName("vertex-0").children[0].material);
      assert.equal(pieces.getObjectByName("city-shoppers").count, count === 1 ? 1 : 2 * count);
      assert.equal(pieces.children.filter(mesh => mesh.name.startsWith("city-")).length, 3);
    }
    assert.ok(sizes[0] < sizes[1] && sizes[1] < sizes[2] && sizes[2] === sizes[3]);
    assert.ok(sizes[2] <= (detailed ? 960 : 850));
    const mixed = makePieces(town(1, 3), false, detailed, new Vector4());
    assert.equal(mixed.getObjectByName("city-shoppers").count, 7);
    assert.equal(mixed.getObjectByName("city-squares").geometry.attributes.position.count, sizes[0] + 3 * sizes[2]);
  }
});

test("Pedestrians move independently with alternating steps, reuse instance buffers and return to rest", () => {
  const game = town(2, 3);
  const before = structuredClone(game);
  const pieces = makePieces(game, true, true, new Vector4(), { value: 1 }, "palace");
  const body = pieces.getObjectByName("city-shoppers");
  const legs = pieces.getObjectByName("city-steps");
  assert.equal(legs.count, body.count * 2);
  const still = [body, legs].map(mesh => mesh.instanceMatrix.array.slice());
  const buffers = [body.instanceMatrix.array, legs.instanceMatrix.array];
  for (let frame = 0; frame < 60; frame++) {
    pieces.updateCities(frame / 30);
    assert.ok(buffers.every(buffer => buffer.every(Number.isFinite)));
  }
  assert.notEqual(buffers[0][12], still[0][12]);
  assert.notEqual(buffers[0][12] - still[0][12], buffers[0][28] - still[0][28]);
  assert.ok(buffers[1][1] * buffers[1][17] < 0);
  pieces.updateCities(null);
  const version = body.instanceMatrix.version;
  pieces.updateCities(null);
  assert.equal(body.instanceMatrix.version, version);
  assert.equal(buffers[0], body.instanceMatrix.array);
  assert.equal(buffers[1], legs.instanceMatrix.array);
  assert.deepEqual(buffers, still);
  assert.deepEqual(game, before);
});
