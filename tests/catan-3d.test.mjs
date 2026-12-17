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
    export { MAX_ISLAND_YAW_DEGREES, MIN_BOARD_ZOOM } from "./lib/catan-camera";
    export { groundVariant, makeTerrain } from "./components/catan/three/terrain";
    export { makeSea } from "./components/catan/three/sea";
    export { harborLayouts } from "./lib/catan-harbor";
    export { makeAmbient, visibleIsland } from "./components/catan/three/ambient";
    export { fieldResidents } from "./components/catan/three/ambient-land";
    export { swim, voyage } from "./components/catan/three/voyages";
    export { ambientPathPoint, pointInAmbientBounds, segmentDistance } from "./lib/catan-ambient";
    export { installWeather } from "./components/catan/three/ambient-weather";
    export { makePieces, makeBuildingPreview, setBuildingOutline } from "./components/catan/three/pieces";
    export { buildingTarget } from "./components/catan/three/building-layout";
    export { Box3, Group, Matrix4, MeshLambertMaterial, Vector3, Vector4 } from "three";
    export { marine } from "./components/catan/three/ambient-travelers";
    export { flyingFish } from "./components/catan/three/ambient-fish";
    export { kraken } from "./components/catan/three/ambient-kraken";
    export { seaTurtle } from "./components/catan/three/ambient-turtle";
    export { animal } from "./components/catan/three/ambient-fauna";
    export { Miniature } from "./components/catan/three/ambient-model";
    export { AMBIENT_DURATIONS, AMBIENT_WILDLIFE_SPRITES, ambientRandom, ambientHarborExclusions, createAmbientScene, isAmbientIceActor, isAmbientSeaActor, isAmbientWildlifeKind, validDolphinPath, validSailboatPath } from "./lib/catan-ambient";
  `, resolveDir: root, loader: "ts" },
  absWorkingDir: root, bundle: true, platform: "node", format: "cjs", outfile: output, logLevel: "silent",
});
after(() => rm(output, { force: true }));
const {
  groundVariant, makeTerrain, makeSea, harborLayouts, makeAmbient, makePieces, makeBuildingPreview, setBuildingOutline, buildingTarget, Vector3, Vector4,
  animal, Miniature, AMBIENT_WILDLIFE_SPRITES, MAX_ISLAND_YAW_DEGREES, MIN_BOARD_ZOOM,
  visibleIsland, installWeather, MeshLambertMaterial, AMBIENT_DURATIONS, isAmbientIceActor, isAmbientSeaActor, isAmbientWildlifeKind,
  ambientRandom, ambientHarborExclusions, createAmbientScene, validDolphinPath, validSailboatPath,
  Box3, Group, Matrix4, fieldResidents, marine, flyingFish, kraken, seaTurtle, swim, voyage, ambientPathPoint, pointInAmbientBounds, segmentDistance,
} = createRequire(import.meta.url)(output);

test("Sea meshes follow all three coastlines, calm the water at harbors and keep crests below the board", () => {
  for (const tier of ["3-4","5-6","7-8"]) {
    const board = createBoard(() => 0, tier);
    for (const winter of [false,true]) {
      const counts = [true, false].map(detailed => {
        const { surface, phase, setZoom } = makeSea(board, winter, detailed);
        const { geometry, material } = surface;
        const { coast, span, time, waves, overview } = material.uniforms;
        assert.equal(time, phase);
        phase.value = 17;
        setZoom(MIN_BOARD_ZOOM);
        assert.equal(overview.value, winter ? 0 : 1);
        setZoom(.85);
        if (winter) assert.equal(overview.value, 0);
        else assert.ok(overview.value > 0 && overview.value < 1);
        setZoom(2);
        assert.equal(overview.value, 0);
        assert.equal(time.value, 17, "Changing zoom must not restart or advance a paused sea");
        assert.equal(Boolean(material.defines.ICE), winter);
        assert.equal(Boolean(material.defines.CHRISTMAS_ICE), winter && detailed);
        assert.equal(Boolean(waves?.value.isDataTexture), detailed && !winter);
        assert.equal(Boolean(material.uniforms.wakePose), detailed && !winter);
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

test("Curving 3D voyages protect the wake from shore and both kinds of harbor obstacles", () => {
  const random = ambientRandom("offshore");
  for (const tier of ["3-4", "5-6", "7-8"]) {
    const board = createBoard(max => Math.floor(random() * max), tier);
    const coast = board.edges.filter(edge => edge.hexes.length === 1);
    const harbors = ambientHarborExclusions(board, "3d");
    const w = Math.max(...board.vertices.map(v => v.x)) + 100;
    for (const pirate of [true, false]) {
      assert.equal(voyage(board, { x: -110, y: -95, width: 220, height: 190 }, pirate, random), null);
      for (const [x, y] of [[w, w * 1.65], [w * 2, w], [w * 1.8, w * 1.8]]) {
        const bounds = { x: -x, y: -y, width: 2 * x, height: 2 * y };
        const plan = voyage(board, bounds, pirate, random);
        assert.ok(plan);
        const scale = pirate ? 1 : .62;
        const at = p => ambientPathPoint(plan.path, p, plan.pathKind);
        for (let step = 0; step <= 40; step++) {
          const p = step / 40;
          const a = at(p - .001), b = at(p + .001), center = at(p);
          const yaw = Math.atan2(b.y - a.y, b.x - a.x);
          assert.ok(pointInAmbientBounds(center, bounds, 41 * scale));
          // Check the bow and both outer tips of the moving fan, in world space.
          for (const [along, side] of [[42, 0], [-52, 21], [-52, -21]]) {
            const point = {
              x: center.x + scale * (along * Math.cos(yaw) - side * Math.sin(yaw)),
              y: center.y + scale * (along * Math.sin(yaw) + side * Math.cos(yaw)),
            };
            for (const h of harbors) assert.ok(Math.hypot(point.x - h.point.x, point.y - h.point.y) >= h.radius);
            for (const e of coast) assert.ok(segmentDistance(point, board.vertices[e.a], board.vertices[e.b]) >= 12);
          }
        }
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

test("Only detailed winter puts ornaments on moving firs and stationary presents in every forest variant", async t => {
  // Only the texture atlas needs a browser. Inspect the actual batched geometry.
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
  const hexes = [0, 1, 2].map(q => ({ q, r: 0, id: q, x: (q - 1) * 108, y: 0, resource: "wood" }));
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const terrain = await makeTerrain({ id: "fir", board: { hexes }, robberHex: -1 }, winter, detailed);
    assert.equal(terrain.children.length, 2);
    const { position, color, windField } = terrain.children[1].geometry.attributes;
    const gifts = new Set(), trees = new Set();
    for (let i = 0; i < color.count; i++) {
      // Red baubles and wrapping paper stand out against the snow and needles.
      if (color.getX(i) < .5 || color.getY(i) > .05 || color.getZ(i) > .09) continue;
      const field = Math.round(position.getX(i) / 108) + 1;
      if (windField.getX(i)) {
        assert.equal(windField.getX(i), field + 1);
        trees.add(field);
      } else {
        const x = Math.abs(position.getX(i) - hexes[field].x);
        const z = position.getZ(i);
        assert.ok(z > 18 && z < 33, "Parcels leave the wildlife path clear");
        assert.ok(.5 * x + .866 * z < 42, "Parcels stay inside the road boundary");
        gifts.add(field);
      }
    }
    const expected = new Set(winter && detailed ? [0, 1, 2] : []);
    assert.deepEqual(trees, expected);
    assert.deepEqual(gifts, expected);
    const originalPositions = position.array.slice();
    terrain.setRobber(1);
    terrain.setRobber(-1);
    assert.deepEqual(position.array, originalPositions);
    terrain.children[0].material.map.dispose();
    for (const child of terrain.children) { child.geometry.dispose(); child.material.dispose(); }
  }
});

function checkBuildingOutline(piece, outlineOffsets) {
  const [body, rim] = piece.children;
  assert.equal(rim.geometry, body.geometry);
  assert.ok(rim.matrixWorld.equals(body.matrixWorld), "The rim must follow the exact pose of the house");
  assert.equal(rim.material.uniforms.outlineOffsets.value, outlineOffsets, "Resizing must also update existing rims");
  assert.ok(rim.renderOrder < body.renderOrder);
  assert.equal(rim.material.depthWrite, false);
  assert.equal(rim.castShadow, false);
}

test("Building outlines slim down with the projected board and keep a solid edge without antialiasing", () => {
  const offsets = new Vector4();
  for (const [width, height] of [[390, 844], [1440, 1000]]) {
    const widths = (scale, minInk = 0) => {
      setBuildingOutline(offsets, width, height, scale, minInk);
      const { x, y, z, w } = offsets;
      assert.ok(Math.abs(x * width - y * height) < 1e-6);
      assert.ok(Math.abs(z * width - w * height) < 1e-6);
      return [x * width / 2, z * width / 2];
    };
    const [far, ink] = widths(.3);
    assert.ok(ink > 0 && ink < far && far < 1);
    assert.ok(far < widths(1)[0] && widths(1)[0] < widths(3)[0]);
    assert.deepEqual(widths(3), widths(6));
    assert.deepEqual(widths(.3, 1), [far, far]);
    assert.equal(widths(1, 1)[1], 1);
  }
});

test("City upgrades read larger at every zoom and the roof and flag stay tappable", () => {
  const game = { board: { vertices: [{ x: 0, y: 0 }] }, me: { color: 0 } };
  const outlineOffsets = setBuildingOutline(new Vector4(), 390, 844, .55, 0);
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const models = ["settlement", "city"].map(kind => {
      const piece = makeBuildingPreview(game, 0, kind, winter, detailed, outlineOffsets);
      piece.updateMatrixWorld();
      checkBuildingOutline(piece, outlineOffsets);
      const mesh = piece.children[0], points = mesh.geometry.attributes.position;
      return Array.from({ length: points.count }, (_, i) => new Vector3().fromBufferAttribute(points, i).applyMatrix4(mesh.matrixWorld));
    });
    for (const [pitch, turn] of [[48, 0], [38, 0], [50, 0], [40, -MAX_ISLAND_YAW_DEGREES], [40, MAX_ISLAND_YAW_DEGREES]]) {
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
      if (pitch === 48 && turn === 0) {
        // Projected dimensions in board units, including the winter decorations.
        const festive = winter && detailed;
        const sizes = [house.width, house.height, city.width, city.height].map(n => Number(n.toFixed(2)));
        assert.deepEqual(sizes, [festive ? 30.98 : 30.59, 33.65, festive ? 56.33 : 56.12, 58.24]);
      }
    }
  }
});

test("White pieces use dark outlines and bright road surfaces in both seasons and previews", () => {
  const board = createBoard(() => 0, "3-4");
  const white = { id: "anna", color: 2 }, blue = { id: "ben", color: 1 };
  const game = { board, players: [white, blue], me: white, robberHex: 0 };
  const [road, other] = board.edges;
  road.owner = white.id;
  other.owner = blue.id;
  Object.assign(board.vertices[road.a], { owner: white.id, building: "settlement" });
  Object.assign(board.vertices[road.b], { owner: white.id, building: "city" });
  const offsets = new Vector4();
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const pieces = makePieces(game, winter, detailed, offsets);
    const geometry = edge => pieces.getObjectByName("edge-" + edge.id).children[0].geometry;
    const { position, color } = geometry(road).attributes;
    assert.deepEqual(new Box3().setFromBufferAttribute(position),
      new Box3().setFromBufferAttribute(geometry(other).attributes.position), "White roads retain the same footprint");
    const sides = new Set(), paving = new Set();
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) < 2.5) continue;
      const z = position.getZ(i);
      const [r, g, b] = new Vector3().fromBufferAttribute(color, i).toArray();
      if (Math.abs(z) === 3.75 && Math.max(r, g, b) < .1) sides.add(Math.sign(z));
      if (Math.abs(z) > 2 && Math.min(r, g, b) >= .9 && b >= r) paving.add(Math.sign(z));
    }
    assert.deepEqual(sides, new Set([-1, 1]), "Dark edges must reach the top on both sides");
    assert.deepEqual(paving, new Set([-1, 1]), "The center must stay wide and bright without a yellow cast");
    const rim = piece => piece.children[1].material.uniforms.rim.value;
    for (const id of [road.a, road.b]) {
      const built = pieces.getObjectByName("vertex-" + id);
      const preview = makeBuildingPreview(game, id, board.vertices[id].building, winter, detailed, offsets);
      assert.ok(Math.max(...rim(built).toArray()) < .1);
      assert.deepEqual(rim(built), rim(preview));
      assert.deepEqual(built.children[0].geometry.attributes.color.array, preview.children[0].geometry.attributes.color.array);
    }
    const bluePreview = makeBuildingPreview({ ...game, me: blue }, road.a, "city", winter, detailed, offsets);
    assert.ok(Math.min(...rim(bluePreview).toArray()) > .5, "Other players keep their light rim");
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
      const outlineOffsets = setBuildingOutline(new Vector4(), 1440, 1000, 1, detailed ? 0 : 1);
      const group = makePieces(game,winter,detailed,outlineOffsets);
      group.updateMatrixWorld();
      for (const id of [road.a,road.b]) {
        const {x,y} = board.vertices[id];
        const building = group.getObjectByName("vertex-"+id);
        assert.deepEqual(building.position.toArray(),[x,0,y]);
        checkBuildingOutline(building, outlineOffsets);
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

function livingBoard() {
  const board = createBoard(() => 0, "3-4");
  const player = { id: "p", color: 1 };
  const road = board.edges[0];
  road.owner = player.id;
  Object.assign(board.vertices[road.a], { owner: player.id, building: "settlement" });
  return { id: "atmosphere-preview", board, players: [player], robberHex: board.hexes.find(h => h.resource === "ore").id };
}

test("Each visible 3D pasture has independent grazing heads and frequent short walks", () => {
  const game = livingBoard();
  const wool = game.board.hexes.filter(hex => hex.resource === "wool");
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const life = makeAmbient(game, winter, detailed, true);
    const [body, head] = life.group.children.filter(child => child.name === "sheep");
    const positions = body.instanceMatrix.array, heads = head.instanceMatrix.array;
    const initial = positions.slice(), previous = positions.slice(), level = heads.slice();
    const grazers = new Set(), walkers = new Set();
    let simultaneous = false;
    for (let frame = 0; frame <= 300; frame++) {
      // Suppress new walks for six seconds to isolate the grazing motion.
      life.update(frame / 10, frame < 60);
      const active = new Set();
      for (let i = 0; i < body.count; i++) {
        const k = i * 16;
        const x = positions[k + 12], z = positions[k + 14];
        const hex = wool[Math.floor(i / 4)];
        assert.ok(Math.abs(x - hex.x) >= 24 && Math.abs(x - hex.x) < 30);
        assert.ok(Math.abs(z - hex.y) >= 8 && Math.abs(z - hex.y) <= 19);
        if (z !== previous[k + 14]) {
          assert.ok(!active.has(hex.id), "Only one sheep crosses a pasture at a time");
          assert.ok(Math.abs(z - previous[k + 14]) < 1, "No jump between grazing spots");
          active.add(hex.id);
        }
        if (frame < 60) {
          assert.equal(x, initial[k + 12]);
          assert.equal(z, initial[k + 14]);
          if (Math.abs(heads[k + 13] - level[k + 13]) > .8) grazers.add(i);
        }
        if (Math.abs(z - initial[k + 14]) > 6) walkers.add(i);
      }
      simultaneous ||= active.size > 1;
      previous.set(positions);
    }
    assert.ok(simultaneous, "Walks on different pastures can overlap");
    assert.equal(grazers.size, body.count, "All sheep lift and lower their heads with stationary feet");
    assert.equal(walkers.size, body.count, "Every sheep changes patches within one short round");
    life.dispose();
  }
});

test("Sheep pause on blocked or hidden pastures and stay still with island life off", () => {
  const game = livingBoard();
  const wool = game.board.hexes.find(hex => hex.resource === "wool");
  const hidden = () => ({ x: 900, y: 900, width: 100, height: 100 });
  for (const enabled of [false, true]) {
    const life = makeAmbient(game, false, false, enabled, "sheep");
    const poses = () => life.group.children.filter(child => child.name === "sheep")
      .map(mesh => mesh.instanceMatrix.array.slice(0, 4 * 16));
    life.update(0);
    life.update(1);
    const still = poses();
    life.setGame({ ...game, robberHex: wool.id });
    life.update(4);
    assert.deepEqual(poses(), still);
    life.setGame(game);
    life.update(10, false, hidden);
    assert.deepEqual(poses(), still);
    life.update(10.5);
    if (enabled) assert.notDeepEqual(poses(), still);
    else assert.deepEqual(poses(), still);
    life.dispose();
  }
});

test("3D residents rotate through their habitats and animate their joints even when standing still", () => {
  const game = livingBoard();
  const habitats = { ibex: "ore", owl: "wood", hen: "grain", beaver: "brick", sheepdog: "wool", fennec: "desert" };
  for (const detailed of [true, false]) for (const winter of [true, false]) {
    const life = makeAmbient(game, winter, detailed, true);
    const moving = new Set(), poses = new Map();
    for (let t = 0; t <= 75; t += .25) {
      life.update(t);
      const active = life.group.children.filter(child => child.isBatchedMesh && child.visible);
      assert.ok(active.length <= (detailed ? 2 : 1));
      for (const mesh of active) {
        const { x, z } = mesh.position;
        const hex = game.board.hexes.find(h => Math.abs(h.x - x) <= 12.01 && Math.abs(h.y - z) <= 38.01);
        assert.equal(hex?.resource, habitats[mesh.name], mesh.name);
        assert.notEqual(hex.id, game.robberHex);
        if (hex.resource !== "desert") assert.ok(z - hex.y > 34);
        const pose = [];
        for (let i = 0; i < mesh.instanceCount; i++) {
          const matrix = new Matrix4();
          mesh.getMatrixAt(i, matrix);
          pose.push(...matrix.elements);
        }
        assert.ok(pose.length > 16 && pose.every(Number.isFinite));
        if (x !== hex.x) continue;
        const first = poses.get(mesh);
        if (!first) poses.set(mesh, pose);
        else if (first.some((n, i) => n !== pose[i])) moving.add(mesh.name);
      }
    }
    assert.deepEqual(moving, new Set(Object.keys(habitats)));
    assert.equal(poses.size, 6, "Each species reuses one rig");
    life.dispose();
  }
});

test("Residents respect visible clearings, mobile limits, other wildlife, construction and robber moves", () => {
  const game = livingBoard();
  const group = new Group();
  const land = fieldResidents(group, game, true, false);
  const hex = game.board.hexes.find(h => h.resource === "grain");
  const view = { x: hex.x - 40, y: hex.y, width: 80, height: 75 };
  land.choose(1, true, true, view, []);
  land.choose(2, false, true, view, [{ hexId: hex.id }]);
  assert.equal(group.children.length, 0);
  land.choose(3, false, true, view, []);
  assert.ok(land.occupied(hex.id));
  const hen = group.getObjectByName("hen");
  const all = { x: -600, y: -600, width: 1200, height: 1200 };
  land.choose(8, false, true, all, []);
  assert.deepEqual(group.children.filter(child => child.visible), [hen]);
  land.setGame({ ...game, robberHex: hex.id });
  assert.equal(hen.visible, false);
  const built = structuredClone(game);
  Object.assign(built.board.vertices[hex.vertices[2]], { owner: "p", building: "city" });
  land.setGame(built);
  land.choose(16, false, false, view, []);
  assert.equal(land.occupied(hex.id), false);
  land.setGame(game);
  land.choose(17, false, false, view, []);
  assert.ok(hen.visible);
  land.choose(18, false, false, { ...view, x: 1200 }, []);
  assert.equal(hen.visible, false);
});

test("The automatic 3D schedule brings the whole living island to both detail levels in season", () => {
  const game = livingBoard();
  const view = visibleIsland({ camera: { x: 0, y: 0 }, width: 992, height: 552 },
    { yaw: 0, elevation: 48 * Math.PI / 180, fit: 1 });
  for (const winter of [false, true]) for (const detailed of [false, true]) {
    const life = makeAmbient(game, winter, detailed, true);
    const seen = new Set();
    const moving = new Set();
    const first = new Map();
    const flock = life.group.getObjectByName("sheep");
    const still = flock.instanceMatrix.array.slice();
    assert.equal(Boolean(life.group.getObjectByName("snowfall")), winter);
    assert.equal(Boolean(life.group.getObjectByName("surf")), !winter);
    assert.ok(life.group.getObjectByName("cloud"));
    // Advance the actual queue, including the alternating rare encounters.
    for (let t = 0; t <= 600; t += .5) {
      life.update(t, false, view);
      if (flock.instanceMatrix.array.some((value, i) => i % 16 === 14 && value !== still[i])) moving.add("sheep");
      const active = life.group.children.filter(child => child.isGroup);
      assert.ok(active.filter(actor => actor.name !== "wind").length <= 3);
      for (const actor of active) {
        const name = actor.name;
        if (moving.has(name)) continue;
        seen.add(name);
        actor.updateMatrixWorld();
        const mesh = actor.getObjectByProperty("isMesh", true);
        assert.ok(mesh?.geometry.attributes.position.count, name);
        const pose = mesh.isInstancedMesh ? mesh.instanceMatrix.array : mesh.matrixWorld.elements;
        assert.ok(pose.every(Number.isFinite), name);
        if (!first.has(name)) first.set(name, pose.slice());
        else if (pose.some((v, i) => first.get(name)[i] !== v)) moving.add(name);
      }
    }
    const expected = Object.keys(AMBIENT_DURATIONS).filter(kind =>
      !isAmbientWildlifeKind(kind) && !(winter ? isAmbientSeaActor(kind) : isAmbientIceActor(kind)));
    for (const kind of expected) assert.ok(moving.has(kind), kind);
    for (const name of seen) assert.ok(!(winter ? isAmbientSeaActor(name) : isAmbientIceActor(name)), name);
    for (const species of Object.keys(AMBIENT_WILDLIFE_SPRITES)) assert.ok(moving.has(species), species);
    life.dispose();
  }
});

test("3D sea traffic starts with a turning pirate ship and includes every encounter within two minutes", () => {
  const game = livingBoard();
  const view = visibleIsland({ camera: { x: 0, y: 0 }, width: 1150, height: 880 },
    { yaw: 0, elevation: 48 * Math.PI / 180, fit: 1 });
  for (const detailed of [false, true]) {
    const life = makeAmbient(game, false, detailed, true);
    const pirate = () => life.group.getObjectByName("pirate_ship");
    life.update(0, false, view);
    life.update(1, true, view);
    assert.ok(!pirate(), "A game action delays the first voyage");
    life.update(1.5, false, view);
    const ship = pirate();
    assert.ok(ship);
    const foam = ship.getObjectsByProperty("isMesh", true).filter(mesh => !mesh.castShadow);
    const start = ship.position.clone(), yaw = ship.rotation.y;
    const spray = foam.map(mesh => mesh.position.clone());
    life.update(4, false, view);
    assert.ok(ship.position.distanceTo(start) > 40);
    assert.ok(Math.abs(ship.rotation.y - yaw) > .02);
    assert.ok(foam.some((mesh, i) => mesh.position.distanceTo(spray[i]) > 1));
    const traffic = new Set();
    for (let t = 4.5; t <= 120; t += .5) {
      life.update(t, false, view);
      const active = life.group.children.filter(child => isAmbientSeaActor(child.name));
      assert.ok(active.length <= 1);
      if (active.length && active[0] !== ship) traffic.add(active[0].name);
    }
    for (const kind of ["pirate_ship", "sailboat", "dolphin", "leviathan", "sea_serpent", "kraken", "sea_turtle", "flying_fish"]) {
      assert.ok(traffic.has(kind), kind);
    }
    life.dispose();
  }
});

test("3D sea and penguin routes clear the coast, moored boats and harbor signs even in narrow views", () => {
  const clearances = { dolphin: 34, leviathan: 41, sea_serpent: 41, kraken: 40, sea_turtle: 35, flying_fish: 39, penguins: 36 };
  for (const [tier, seed, width, height] of [["3-4", 47, 648, 685], ["5-6", 44, 854, 718], ["7-8", 5, 960, 1410]]) {
    const random = ambientRandom("ocean" + seed);
    const board = createBoard(max => Math.floor(random() * max), tier);
    const coast = board.edges.filter(e => e.hexes.length === 1);
    const ports = ambientHarborExclusions(board, "3d");
    for (const [kind, clearance] of Object.entries(clearances)) {
      assert.equal(swim(board, { x: -80, y: -70, width: 160, height: 140 }, kind, random), null);
      for (const zoom of [1, MIN_BOARD_ZOOM]) {
        const bounds = { x: -width / (2 * zoom), y: -height / (2 * zoom), width: width / zoom, height: height / zoom };
        const route = swim(board, bounds, kind, random);
        assert.ok(route, tier + " " + kind);
        assert.equal(route.pathKind, "bezier");
        for (let i = 0; i <= 30; i++) {
          const center = ambientPathPoint(route.path, i / 30, route.pathKind);
          assert.ok(pointInAmbientBounds(center, bounds, clearance));
          for (const port of ports) assert.ok(Math.hypot(center.x - port.point.x, center.y - port.point.y) >= port.radius + clearance);
          for (const edge of coast) assert.ok(segmentDistance(center, board.vertices[edge.a], board.vertices[edge.b]) >= 12 + clearance);
        }
      }
    }
  }
});

test("Dolphins clear the waves twice and both monsters emerge and submerge in either 3D style", () => {
  for (const detailed of [true, false]) for (const kind of ["dolphin", "leviathan", "sea_serpent"]) {
    const model = new Miniature(detailed);
    marine(model, kind, false);
    model.finish();
    const at = p => {
      model.pose(p * (kind === "dolphin" ? 8 : 14), p);
      return new Box3().setFromObject(model.root, true);
    };
    if (kind === "dolphin") {
      for (const p of [.28, .72]) assert.ok(at(p).min.y > 8, "The whole dolphin rises above the surface");
      for (const p of [0, .5, 1]) assert.ok(at(p).min.y < 0);
    } else {
      assert.ok(at(0).max.y < 0);
      assert.ok(at(.4).max.y > 18);
      assert.ok(at(1).max.y < 0);
    }
  }
});

test("The new swimmers dive under the sea and the school leaps twice in both 3D styles", () => {
  for (const detailed of [true, false]) for (const build of [kraken, seaTurtle, flyingFish]) {
    const model = new Miniature(detailed);
    build(model, false);
    model.finish();
    const height = p => {
      model.pose(p * (build === flyingFish ? 8 : 12), p);
      return new Box3().setFromObject(model.root, true).max.y;
    };
    assert.ok(height(0) < 0);
    assert.ok(height(1) < 0);
    if (build === flyingFish) {
      assert.ok(height(.2) > 18 && height(.63) > 18);
      assert.ok(height(.49) < 9);
    } else assert.ok(height(.4) > 10);
  }
});

test("The new encounters respect the season and the living island switch and leave 2D unchanged", () => {
  const game = livingBoard();
  const view = () => ({ x: -800, y: -650, width: 1600, height: 1300, harborView: "3d" });
  for (const kind of ["kraken", "sea_turtle", "flying_fish", "penguins"]) {
    assert.equal(createAmbientScene(kind, game, view(), ambientRandom(kind)), null);
    const winter = kind === "penguins";
    for (const [season, enabled] of [[winter, false], [!winter, true], [winter, true]]) {
      const life = makeAmbient(game, season, false, enabled, kind);
      life.update(0, false, view);
      const actor = life.group.getObjectByName(kind);
      assert.equal(Boolean(actor), season === winter && enabled);
      if (actor && winter) {
        const shadows = actor.getObjectByProperty("isInstancedMesh", true);
        assert.equal(shadows.count, 3);
        const start = shadows.instanceMatrix.array.slice();
        life.setWater(false);
        life.update(4, false, view);
        assert.equal(life.group.getObjectByName(kind), actor);
        assert.notDeepEqual(shadows.instanceMatrix.array, start);
      }
      life.dispose();
    }
  }
});

test("The detailed sea follows the swimming animal and releases its foam on a leap or water toggle", () => {
  const game = livingBoard();
  const { surface, wake } = makeSea(game.board, false, true);
  const view = () => ({ x: -800, y: -650, width: 1600, height: 1300, harborView: "3d" });
  for (const kind of ["dolphin", "leviathan", "sea_serpent", "sea_turtle", "kraken", "flying_fish"]) {
    const life = makeAmbient(game, false, true, true, kind, false, true, undefined, wake);
    life.update(0, false, view);
    life.update(2.24, false, view);
    if (kind !== "flying_fish") {
      const foam = kind === "sea_turtle" ? .75 : 1;
      assert.equal(wake.swimmer.value.y, kind === "dolphin" ? 0 : foam);
    }
    life.update(4, false, view);
    const swimmer = () => life.group.getObjectByName(kind);
    const at = swimmer().position.clone();
    if (kind === "flying_fish") {
      assert.equal(wake.wakeStrength.value, 0, "Each fish splashes independently");
    } else {
      assert.equal(wake.swimmer.value.y, kind === "sea_turtle" ? .75 : 1);
      assert.equal(wake.wakePose.value.x, at.x);
      assert.equal(wake.wakePose.value.y, at.z);
    }
    assert.ok(swimmer().getObjectsByProperty("isMesh", true).some(m => !m.castShadow));
    life.setWater(false);
    life.update(4, false, view);
    assert.equal(wake.wakeStrength.value, 0);
    assert.deepEqual(swimmer().position, at);
    assert.ok(swimmer().getObjectsByProperty("isMesh", true).every(m => m.castShadow));
    life.dispose();
  }
  surface.material.dispose();
  surface.geometry.dispose();
});

test("Routes follow the tilted camera at the actor's height and keep a voyage when water changes", () => {
  const camera = { x: 145, y: -127 };
  const yaw = MAX_ISLAND_YAW_DEGREES * Math.PI / 180, elevation = 38 * Math.PI / 180, fit = 1.18;
  const frame = { camera, width: 215, height: 160 };
  const view = visibleIsland(frame, { yaw, elevation, fit });
  for (const altitude of [0, 23, 45, 64]) {
    const area = view(altitude);
    assert.equal(area.harborView, "3d");
    for (const x of [area.x, area.x + area.width]) for (const y of [area.y, area.y + area.height]) {
      const dx = x - camera.x, dy = y - camera.y;
      const u = dx * Math.cos(yaw) - dy * Math.sin(yaw);
      const v = (dx * Math.sin(yaw) + dy * Math.cos(yaw)) * Math.sin(elevation) - altitude * Math.cos(elevation);
      assert.ok(Math.abs(u * fit) <= frame.width / 2 && Math.abs(v * fit) <= frame.height / 2);
    }
  }
  const game = livingBoard();
  const life = makeAmbient(game, false, true, true, "pirate_ship");
  life.update(0, false, view);
  assert.ok(!life.group.getObjectByName("pirate_ship"), "No offshore voyage over a land-only viewport");
  life.dispose();

  const { surface, wake } = makeSea(game.board, false, true);
  const sea = makeAmbient(game, false, true, true, "pirate_ship", false, true, undefined, wake);
  sea.update(0);
  const { wakePose, wakeStrength } = surface.material.uniforms;
  assert.equal(wakeStrength.value, 0);
  sea.update(1);
  const ship = () => sea.group.getObjectByName("pirate_ship");
  const position = ship().position.clone();
  assert.equal(wakeStrength.value, 1);
  assert.deepEqual(wakePose.value.toArray(), [position.x, position.z, Math.cos(ship().rotation.y), -Math.sin(ship().rotation.y)]);
  const parts = () => ship().getObjectsByProperty("isMesh", true).length;
  const sailing = parts();
  sea.setWater(false);
  sea.update(1, false, view);
  assert.deepEqual(ship().position, position);
  assert.equal(wakeStrength.value, 0);
  assert.ok(parts() < sailing);
  sea.update(2, false, view);
  assert.ok(ship().position.distanceTo(position) > 0);
  sea.setWater(true);
  sea.update(4);
  assert.equal(parts(), sailing);
  assert.equal(wakeStrength.value, 1);
  assert.equal(wakePose.value.x, ship().position.x);
  const surf = sea.group.children.filter(child => child.name === "surf");
  assert.ok(surf.some(wave => wave.visible));
  sea.setWater(false);
  sea.update(4);
  assert.ok(surf.every(wave => !wave.visible));
  assert.equal(wakeStrength.value, 0);
  sea.dispose();
  surface.material.dispose();
  surface.geometry.dispose();
});

test("Moored boats share a single moving mesh with fixed piers and freeze on winter ice", () => {
  const game = livingBoard();
  for (const detailed of [false, true]) for (const winter of [false, true]) {
    const pieces = makePieces(game, winter, detailed, new Vector4());
    const mesh = pieces.getObjectByName("harbors");
    pieces.updateHarbors(1);
    if (winter) {
      assert.equal(mesh.morphTargetInfluences, undefined);
      continue;
    }
    for (const delta of mesh.geometry.morphAttributes.position) {
      assert.ok(delta.array.every(Number.isFinite));
      assert.ok(delta.array.slice(0, 36 * 3).every(value => value === 0), "The pier stays fixed");
      assert.ok(delta.array.some(value => Math.abs(value) > 1), "The masts sway");
    }
    const phase = mesh.morphTargetInfluences.slice();
    pieces.updateHarbors(3);
    assert.notDeepEqual(mesh.morphTargetInfluences, phase);
    pieces.updateHarbors(null);
    assert.deepEqual(mesh.morphTargetInfluences, [0, 0]);
  }
});

test("Wind, snow and the robber react to changes without leaving a stale pose on the board", () => {
  const game = livingBoard();
  const weather = installWeather(new MeshLambertMaterial(), new MeshLambertMaterial());
  weather.nuggets.push({ hexId: 0, x: 20, y: 5, z: 24 });
  const life = makeAmbient(game, true, false, true, "wind", false, false, weather);
  life.update(0);
  life.update(.43);
  const glints = life.group.getObjectByName("ore-glints");
  assert.equal(glints.count, 1);
  assert.ok(weather.breeze.y > 0);
  life.update(1);
  assert.equal(glints.visible, false);
  assert.ok(weather.gusts.some(gust => gust.y > 0));
  const snow = life.group.getObjectByName("snowfall");
  assert.ok(snow.visible && snow.instanceMatrix.array.every(Number.isFinite));
  life.update(11, true);
  assert.ok(!snow.visible && weather.gusts.every(gust => gust.y === 0));
  life.setGame({ ...game, robberHex: 0 });
  life.update(17.43);
  assert.equal(glints.visible, false);
  assert.equal(weather.breeze.z, 1);
  life.dispose();
  const quiet = makeAmbient(game, true, false, false, undefined, false, false, weather);
  assert.ok(weather.shadows.every(shadow => shadow.w === 0));
  assert.equal(weather.breeze.y, 0);
  const colors = quiet.group.getObjectByName("sheep").instanceColor.array;
  quiet.setGame({ ...game, robberHex: game.board.hexes.find(hex => hex.resource === "wool").id });
  assert.equal(colors.filter(value => value < 1).length, 4 * 3);
  quiet.setGame(game);
  assert.ok(colors.every(value => value === 1));
  quiet.dispose();
});
