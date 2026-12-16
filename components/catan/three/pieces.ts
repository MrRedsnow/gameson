import { Color, Group, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry } from "three";
import { PLAYER_COLORS, type CatanView } from "@/lib/catan";
import { robberMarkerOffset } from "@/lib/catan-presentation";
import { harborGeometry } from "./pieces-harbors";
import { Miniature, type Outline, type Point } from "./pieces-model";

type Building = "settlement" | "city";
const timber = "#563021";
const plaster = "#ffdfaa";
const stone = "#635651";
const snow = "#f4f9ff";
const glow = "#ffc459";
const yaw = -Math.PI / 6;

/** Unrotated roof coordinates, shared by chimney masonry and smoke. */
const chimney: Record<Building, Point> = { settlement: [4, 22.3, -4], city: [8.5, 21.3, -3.5] };
export function chimneyTop(building: Building) {
  return new Vector3(...chimney[building]).applyAxisAngle(new Vector3(0, 1, 0), yaw);
}

function tower(model: Miniature, color: Color, winter: boolean, detailed: boolean) {
  const x = -7;
  const z = -1;
  model.box("#efc895", [x, 11, z], [10, 19, 10]);
  model.box(timber, [x, 15, z], [10.6, 1.2, 10.6]);
  model.box(timber, [x, 20.2, z], [11.4, 1.2, 11.4]);
  for (const y of [10, 17.6]) {
    model.box(timber, [x, y, z + 5], [2.8, 3.8, .5]);
    model.box(glow, [x, y, z + 5.3], [1.5, 2.7, .3]);
  }
  if (detailed) {
    for (const side of [-1, 1]) {
      model.box(stone, [x + side * 4.7, 11, z + 4.7], [1, 17, 1]);
      model.box(timber, [x + 5, 17.7, z + side * 2], [.4, 3.4, 2.2]);
      model.box(glow, [x + 5.3, 17.7, z + side * 2], [.3, 2.5, 1.2]);
    }
  }
  const eaves: Outline = [[-6.7, -6.7], [6.7, -6.7], [6.7, 6.7], [-6.7, 6.7]];
  model.prism(timber, eaves, 20.5, 21, 1, x, z);
  model.prism(color, eaves, 21, 30, .06, x, z);
  if (detailed) {
    for (const [level, width] of [[23.4, .8], [25.8, .55]]) {
      model.prism(color.clone().multiplyScalar(.86), eaves.map(([u, v]) => [u * width, v * width]), level, level + 2.35, 1 - .3 / width, x, z);
    }
  }
  if (winter) model.prism(snow, eaves.map(([u, v]) => [u * .5, v * .5]), 26.1, 30.3, .1, x, z);
  model.round("#e1a352", x, z, 29.5, 35, .43, .32, 6);
  model.cloth(color, [x, 35, z], [x, 31.7, z], [x - 6, 33, z + .7]);
}

function buildingGeometry(kind: Building, playerColor: string, winter: boolean, detailed: boolean) {
  const city = kind === "city";
  const model = new Miniature();
  const color = new Color(playerColor);
  const trim = color.clone().multiplyScalar(.62);
  const w = city ? 14.5 : 10.5;
  const plinth: Outline = [[-w + 3, -9], [w - 3, -9], [w, -6], [w, 7], [w - 3, 10], [-w + 3, 10], [-w, 7], [-w, -6]];
  model.prism(stone, plinth, -1.6, 1.9);
  model.prism(color, plinth, 1.9, 2.7, .96);
  if (city) tower(model, color, winter, detailed);

  const x = city ? 5 : 0;
  const half = city ? 7 : 8;
  const peak = city ? 19 : 21;
  const eave = 12;
  model.box(plaster, [x, 7.3, 0], [half * 2, 9.5, 14]);
  model.face(plaster, [x - half, eave, 7], [x + half, eave, 7], [x, peak, 7]);
  model.face(plaster, [x + half, eave, -7], [x - half, eave, -7], [x, peak, -7]);
  model.box(timber, [x, 11.6, 0], [half * 2 + .6, 1.1, 14.6]);
  model.box(timber, [x, 6.1, 7.2], [4.5, 7, .6]);
  model.box("#ad582d", [x, 5.7, 7.6], [3.2, 6, .4]);
  if (detailed) {
    model.box("#ccaf88", [x, 2.9, 8.5], [5, .55, 2.4]);
    model.box("#e5b05a", [x + 1, 5.6, 7.85], [.55, .55, .35]);
  }
  for (const side of [-1, 1]) {
    const windowX = x + side * (half - 3);
    model.box(timber, [windowX, 7.5, 7.1], [3.4, 4.3, .5]);
    model.box(glow, [windowX, 7.5, 7.4], [2.2, 3.1, .3]);
    if (detailed) {
      model.box(timber, [x + half, 7.5, side * 3], [.6, 4.5, 3.4]);
      model.box(glow, [x + half + .4, 7.5, side * 3], [.3, 3.1, 2.2]);
      model.box(timber, [x + side * half, 7.3, 7], [1, 9.4, 1]);
      model.box(timber, [windowX, 7.5, 7.6], [2.5, .47, .24]);
      model.beam(timber, [x + side * 4, eave, 7.2], [x, 15, 7.2], .7);
      model.round("#4c702c", windowX, 8.1, 2.7, 4.1, 1.65, 1.25, 6);
      model.round(winter ? snow : "#91a345", windowX, 8.1, 4.1, 4.8, 1.25, .6, 6);
    }
    const roofPoint = (t: number, lift: number, z = 0): Point => [x + side * t * half, peak - (peak - eave) * t + lift, z];
    const course = (paint: Color | string, a: number, b: number, lift: number, thickness: number) => {
      model.beam(paint, roofPoint(side < 0 ? b : a, lift), roofPoint(side < 0 ? a : b, lift), thickness, 17.8);
    };
    course(timber, 0, 1.23, 0, 1.5);
    course(detailed ? trim : color, 0, 1.24, 1.2, 1);
    if (detailed) {
      // Stagger the shingle joints, with a slight lip on each course.
      for (let row = 0; row < 5; row++) for (let col = 0; col < 7 + row % 2; col++) {
        const start = -8.9 + (col - row % 2 * .5) * 17.8 / 7;
        const a = side * Math.max(start + .08, -8.9);
        const b = side * Math.min(start + 17.8 / 7, 8.9);
        const high = row * .24;
        const low = high + .23;
        const white = winter && (!row || row === 1 && col % 3 === 1 || row === 4 && col === 4 + side);
        const tile = white ? snow : color.clone().multiplyScalar(.86 + .05 * ((row * 2 + col * 3) % 6));
        model.face(tile, roofPoint(high, 2.04, a), roofPoint(high, 2.04, b), roofPoint(low, 2.2, b), roofPoint(low, 2.2, a));
      }
    } else if (winter) course(snow, 0, .28, 1.9, .8);
  }
  model.box(winter ? snow : trim, [x, peak + 1.55, 0], [1.45, 1.55, 18.6]);
  const [cx, cy, cz] = chimney[kind];
  model.box("#a55536", [cx, cy - 4.5, cz], [2.8, 8, 2.8]);
  model.box(stone, [cx, cy - .6, cz], [3.6, 1.2, 3.6]);
  if (detailed) model.box("#281e19", [cx, cy, cz], [2, .08, 2]);
  return model.geometry();
}

function roadGeometry(playerColor: string, detailed: boolean) {
  const model = new Miniature();
  // The pointed ends meet on the three 120° bisectors at a junction.
  const path = (r: number): Outline => [[0, 0], [r / Math.sqrt(3), -r], [54 - r / Math.sqrt(3), -r], [54, 0], [54 - r / Math.sqrt(3), r], [r / Math.sqrt(3), r]];
  model.prism("#46352e", path(3.4), -1.3, .9);
  model.prism(playerColor, path(2.8), .9, 1.8);
  if (detailed) {
    const seam = new Color(playerColor).multiplyScalar(.55);
    for (let i = 1; i < 7; i++) model.box(seam, [54 * i / 7, 1.8, 0], [.35, .09, 5.6]);
  }
  return model.geometry();
}

function robberGeometry(winter: boolean, detailed: boolean) {
  const model = new Miniature();
  const cloak = winter ? "#2e3046" : "#352540";
  model.round("#301f25", 0, 0, -.5, 1.5, 9, 8.7, 12);
  model.round("#efb658", 0, 0, 1.5, 2.4, 8.7, 8, 12);
  model.round(cloak, 0, 0, 2.4, 12.5, 7, 4.4);
  model.round("#ac2e29", 0, 0, 11.6, 14, 5.6, 5.2);
  model.round(cloak, 0, 0, 13.5, 19, 5.8, 5.3);
  model.round(cloak, 0, 0, 19, 22.5, 5.3, 1.6);
  model.box("#15121e", [0, 16, 5], [7, 4, 1.2]);
  for (const side of [-1, 1]) {
    model.box("#ffdc7f", [side * 1.7, 16.3, 5.7], [1.45, .85, .4]);
    model.beam(cloak, [side * 3.4, 11.5, 0], [side * 5.7, 6, 3.4], 3.5);
  }
  if (detailed) {
    model.round("#23182a", 0, 0, 7, 8.5, 6.1, 5.8);
    model.box("#e7aa53", [0, 7.8, 5.8], [2, 1.9, .9]);
    model.round("#c48245", 5.4, 5, 3.6, 7, 2.75, 1.6);
    model.round("#804528", 5.4, 5, 7, 8, 1.8, 1.4);
    model.round("#e3ad60", 5.4, 5, 8, 9, 1.4, 2.2);
    model.beam("#ac2e29", [-3, 12, 3], [-5, 7.8, 5.5], 2);
  }
  return model.geometry();
}

function paint() {
  return new MeshStandardMaterial({ vertexColors: true, roughness: .88 });
}

function anchor(name: string, geometry: BufferGeometry, material: MeshStandardMaterial, x: number, z: number, angle = 0) {
  const group = new Group();
  group.name = name;
  group.position.set(x, 0, z);
  group.rotation.y = angle;
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  return group;
}

export function makeBuildingPreview(game: CatanView, vertexId: number, kind: Building, winter: boolean, detailed: boolean): Group {
  const vertex = game.board.vertices[vertexId];
  if (!vertex || !game.me) return new Group();
  const geometry = buildingGeometry(kind, PLAYER_COLORS[game.me.color], winter, detailed);
  return anchor("building-preview", geometry, paint(), vertex.x, vertex.y, yaw);
}

export function makePieces(game: CatanView, winter: boolean, detailed: boolean): Group {
  const { board, players } = game;
  const pieces = new Group();
  const material = paint();
  const colors = new Map(players.map((player) => [player.id, PLAYER_COLORS[player.color]]));
  // Share each sculpture within this board, including its baked player paint.
  const templates = new Map<string, BufferGeometry>();
  const template = (kind: Building | "road", owner: string) => {
    const key = kind + owner;
    let geometry = templates.get(key);
    if (!geometry) {
      const color = colors.get(owner) ?? plaster;
      geometry = kind === "road" ? roadGeometry(color, detailed) : buildingGeometry(kind, color, winter, detailed);
      templates.set(key, geometry);
    }
    return geometry;
  };
  for (const edge of board.edges) {
    if (!edge.owner) continue;
    const a = board.vertices[edge.a];
    const b = board.vertices[edge.b];
    pieces.add(anchor(`edge-${edge.id}`, template("road", edge.owner), material, a.x, a.y, -Math.atan2(b.y - a.y, b.x - a.x)));
  }
  for (const vertex of board.vertices) {
    if (!vertex.owner || !vertex.building) continue;
    pieces.add(anchor(`vertex-${vertex.id}`, template(vertex.building, vertex.owner), material, vertex.x, vertex.y, yaw));
  }
  const robber = board.hexes[game.robberHex];
  pieces.add(anchor("robber", robberGeometry(winter, detailed), material, robber.x, robber.y + robberMarkerOffset(robber.number), -.25));
  if (board.harbors.length) pieces.add(anchor("harbors", harborGeometry(board, winter, detailed), material, 0, 0));
  return pieces;
}
