import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { RESOURCES, createBoard } from "../lib/catan.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(root, `.wrangler/test-artifacts/catan-3d-${process.pid}.cjs`);
await mkdir(dirname(output), { recursive: true });
await build({
  stdin: { contents: `
    export { groundVariant } from "./components/catan/three/terrain";
    export { makeSea } from "./components/catan/three/sea";
    export { harborLayouts } from "./lib/catan-harbor";
    export { makeAmbient } from "./components/catan/three/ambient";
    export { makePieces, makeBuildingPreview } from "./components/catan/three/pieces";
    export { buildingTarget } from "./components/catan/three/building-layout";
    export { Vector3 } from "three";
    export { animal } from "./components/catan/three/ambient-fauna";
    export { Miniature } from "./components/catan/three/ambient-model";
    export { AMBIENT_WILDLIFE_SPRITES, ambientRandom, ambientHarborExclusions, createAmbientScene, validDolphinPath, validSailboatPath } from "./lib/catan-ambient";
  `, resolveDir: root, loader: "ts" },
  absWorkingDir: root, bundle: true, platform: "node", format: "cjs", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const {
  groundVariant, makeSea, harborLayouts, makeAmbient, makePieces, makeBuildingPreview, buildingTarget, Vector3,
  animal, Miniature, AMBIENT_WILDLIFE_SPRITES,
  ambientRandom, ambientHarborExclusions, createAmbientScene, validDolphinPath, validSailboatPath,
} = createRequire(import.meta.url)(output);

test("Sea meshes follow all three coastlines, calm the water at harbors and keep crests below the board", () => {
  for (const tier of ["3-4","5-6","7-8"]) {
    const board = createBoard(() => 0, tier);
    for (const winter of [false,true]) {
      const counts = [true, false].map(detailed => {
        const { surface, phase } = makeSea(board, winter, detailed);
        const { geometry, material } = surface;
        const { coast, span, time, waves } = material.uniforms;
        assert.equal(time, phase);
        assert.equal(Boolean(material.defines.ICE), winter);
        assert.equal(Boolean(waves?.value.isDataTexture), detailed && !winter);
        assert.equal(surface.receiveShadow, detailed && !winter);
        if (waves) {
          assert.ok(waves.value.generateMipmaps);
          const pixels = waves.value.image.data;
          for (let channel = 0; channel < 4; channel++) {
            assert.ok(pixels.some((value, i) => i % 4 === channel && value > 160));
            assert.ok(pixels.some((value, i) => i % 4 === channel && value < 60));
          }
        }
        assert.ok(geometry.attributes.position.array.every(Number.isFinite));
        geometry.computeBoundingBox();
        assert.ok(geometry.boundingBox.max.y > geometry.boundingBox.min.y);
        const { width, data } = coast.value.image;
        const pixel = coord => Math.floor((coord / span.value + .5) * width);
        const sample = ({x,y}, channel) => data[(pixel(y) * width + pixel(x)) * 2 + channel];
        for (const hex of board.hexes) assert.equal(sample(hex, 0), 0);
        for (const vertex of board.vertices) assert.ok(sample(vertex, 0) <= 5);
        for (const { boat } of harborLayouts(board, "3d")) {
          assert.ok(sample(boat, 0) > 50);
          assert.ok(sample(boat, 1) < 40);
        }
        assert.equal(data[0], 255, "Open water must reach its full depth.");
        const textures = waves ? [coast.value, waves.value] : [coast.value];
        const disposed = [];
        for (const texture of textures) texture.addEventListener("dispose", () => disposed.push(texture));
        material.dispose();
        geometry.dispose();
        assert.equal(disposed.length, textures.length);
        for (const texture of textures) assert.ok(disposed.includes(texture), "Changing views releases all ocean textures.");
        return geometry.index.count;
      });
      assert.ok(counts[0] > counts[1] && counts[1] > 1000);
    }
  }
});

test("3D masts clear every harbor plaque without changing the 2D layout", () => {
  for (const tier of ["3-4","5-6","7-8"]) {
    const board = createBoard(() => 0, tier);
    const map = harborLayouts(board);
    const island = harborLayouts(board, "3d");
    for (const { boat } of island) for (const { coast } of island) {
      const dx = Math.abs(boat.x - coast.x * 1.29), dy = boat.y - coast.y * 1.29;
      for (const degrees of [38,48]) {
        const angle = degrees * Math.PI / 180;
        const tip = dy * Math.sin(angle) - 40 * Math.cos(angle);
        assert.ok(dx > 34 || Math.abs(tip) > 17, "The flag should remain visible above the sail.");
      }
    }
    assert.deepEqual(harborLayouts(board), map);
  }
});

test("Sea routes keep clear of the active view's moored boats after switching views", () => {
  const game = { board: createBoard(() => 0) };
  const random = ambientRandom("ports");
  assert.notDeepEqual(harborLayouts(game.board), harborLayouts(game.board, "3d"));
  for (const harborView of ["2d", "3d", "2d"]) {
    const bounds = { x: -410, y: -390, width: 820, height: 780, harborView };
    const exclusions = ambientHarborExclusions(game.board, harborView).filter(item => item.kind === "boat");
    assert.deepEqual(exclusions.map(item => item.point), harborLayouts(game.board, harborView).map(port => port.boat));
    for (const [kind, valid] of [["dolphin", validDolphinPath], ["sailboat", validSailboatPath]]) {
      for (let i = 0; i < 32; i++) {
        const scene = createAmbientScene(kind, game, bounds, random);
        assert.ok(scene?.path && valid(game.board, bounds, scene.path), kind);
      }
    }
  }
});

test("Each season has three distinct ground images per terrain, with different variants on adjacent hexes", async () => {
  const unique = new Set();
  for (const season of ["classic", "winter"]) for (const resource of [...RESOURCES, "desert"]) {
    for (let i = 0; i < 3; i++) {
      const file = await readFile(resolve(root, `public/catan/ground/${season}-${resource}-${i}.jpg`));
      assert.equal(file.readUInt16BE(0), 0xffd8);
      unique.add(createHash("sha256").update(file).digest("hex"));
    }
  }
  assert.equal(unique.size, 36);
  for (const tier of ["3-4","5-6","7-8"]) {
    const { hexes, edges } = createBoard(() => 0, tier);
    for (const { hexes: [a,b] } of edges) if (b !== undefined) {
      assert.notEqual(groundVariant(hexes[a]), groundVariant(hexes[b]));
    }
  }
});

test("City upgrades read larger at every zoom and the roof and flag stay tappable", () => {
  const game = { board: { vertices: [{ x: 0, y: 0 }] }, me: { color: 0 } };
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const models = ["settlement", "city"].map(kind => {
      const piece = makeBuildingPreview(game, 0, kind, winter, detailed);
      piece.updateMatrixWorld();
      const mesh = piece.children[0], points = mesh.geometry.attributes.position;
      return Array.from({ length: points.count }, (_, i) => new Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld));
    });
    for (const [pitch, turn] of [[48, 0], [38, 0], [50, 0], [40, -4], [40, 4]]) {
      const elevation = pitch * Math.PI / 180, yaw = turn * Math.PI / 180;
      const sin = Math.sin(yaw), cos = Math.cos(yaw);
      const [house, city] = models.map((points, index) => {
        const { body, tower } = buildingTarget(0, 0, index === 1, 0, elevation);
        const xs = [], ys = [];
        for (const { x, y, z } of points) {
          // Project each vertex along the camera ray onto the SVG board.
          const u = x - y * sin / Math.tan(elevation), v = z - y * cos / Math.tan(elevation);
          assert.ok([body, tower].some(r => r && u >= r.x && u <= r.x+r.width && v >= r.y && v <= r.y+r.height),
            `Missed building ${index} at ${u}, ${v} (pitch ${pitch}, yaw ${turn})`);
          xs.push(u * cos - v * sin);
          ys.push((u * sin + v * cos) * Math.sin(elevation));
        }
        return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
      });
      assert.ok(city.width >= house.width * 1.5 && city.height >= house.height * 1.5);
    }
  }
});

test("Both styles place every piece on the same intersections, keep resting sheep and reduce mesh sizes", () => {
  for (const winter of [false,true]) {
    const board = createBoard(() => 0, "7-8");
    const player = { id:"anna", color:0 };
    const game = { id:"test", board, players:[player], robberHex:0 };
    const road = board.edges[0];
    road.owner = player.id;
    for (const [id,building] of [[road.a,"settlement"],[road.b,"city"]]) {
      Object.assign(board.vertices[id], { owner:player.id, building });
    }
    const before = structuredClone(game);
    const counts = [true,false].map(detailed => {
      const group = makePieces(game,winter,detailed);
      for (const id of [road.a,road.b]) {
        const {x,y} = board.vertices[id];
        assert.deepEqual(group.getObjectByName("vertex-"+id).position.toArray(),[x,0,y]);
      }
      assert.equal(group.getObjectByName("edge-0").position.x,board.vertices[road.a].x);
      assert.equal(group.getObjectByName("robber").position.x,board.hexes[0].x);
      assert.ok(group.getObjectByName("harbors"));
      const quiet = makeAmbient(game,winter,detailed,false);
      assert.equal(quiet.group.getObjectByName("sheep").count,board.hexes.filter(h=>h.resource==="wool").length*4);
      assert.ok(quiet.group.children.every(mesh=>mesh.name==="sheep"));
      quiet.dispose();
      let count = 0;
      group.traverse(object => { if (object.isMesh) count += object.geometry.attributes.position.count; });
      return count;
    });
    assert.ok(counts[0] > counts[1] && counts[1] > 0);
    assert.deepEqual(game,before);
  }
});

test("Every existing wildlife species has an articulated, finite 3D model in both styles", () => {
  for (const species of Object.keys(AMBIENT_WILDLIFE_SPRITES)) for (const detailed of [true,false]) {
    const model = new Miniature(detailed);
    animal(model,species,true);
    model.finish();
    model.pose(2,.5);
    model.root.updateMatrixWorld();
    assert.ok(model.parts.length > 1, species);
    for (const part of model.parts) {
      assert.ok(part.geometry.attributes.position.array.every(Number.isFinite), species);
      assert.ok(part.matrixWorld.elements.every(Number.isFinite), species);
    }
  }
});
