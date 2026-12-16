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
    export { makeAmbient } from "./components/catan/three/ambient";
    export { makePieces } from "./components/catan/three/pieces";
    export { animal } from "./components/catan/three/ambient-fauna";
    export { Miniature } from "./components/catan/three/ambient-model";
    export { AMBIENT_WILDLIFE_SPRITES } from "./lib/catan-ambient";
  `, resolveDir: root, loader: "ts" },
  absWorkingDir: root, bundle: true, platform: "node", format: "cjs", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const { groundVariant, makeAmbient, makePieces, animal, Miniature, AMBIENT_WILDLIFE_SPRITES } = createRequire(import.meta.url)(output);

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
