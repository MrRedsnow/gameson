import { DynamicDrawUsage, InstancedMesh, Mesh, Object3D, type Group, type MeshStandardMaterial } from "three";
import type { CatanView } from "@/lib/catan";
import { Miniature, type Outline } from "./pieces-model";

const wood = "#6b3826";
const stone = "#63516b";
const gold = "#ffc459";
const apron: Outline = [[-14, 11.2], [14, 11.2], [14, 18.9], [11.3, 21.6], [-11.3, 21.6], [-14, 18.9]];

// A raised apron joins the city plinth even at a coastal intersection. The
// stalls stay below the clock and leave the front lane clear for shoppers.
function square(model: Miniature, level: number, glow: string, winter: boolean, detailed: boolean) {
  model.prism(stone, apron, -.4, 2.55);
  model.prism(winter ? "#dae5ed" : "#c6976b", apron, 2.55, 3.1);
  if (detailed) model.box(winter ? "#bdcbd5" : "#b28a64", [6.8, .91, 22.3], [7, 1.82, 1.6]);
  model.box(wood, [-7.2, 4.5, 15.4], [9.4, 2.8, 3.8]);
  for (const x of [-11.6, -2.8]) model.box(wood, [x, 7.6, 14.3], [.6, 5.2, .6]);
  for (let i = 0; i < 5; i++) {
    const x = -12.7 + i * 2.2;
    const fabric = i % 2 ? "#fff3c9" : winter ? "#993869" : "#168e84";
    model.cloth(fabric, [x, 10.8, 13.5], [x, 9.2, 18], [x+2.2, 9.2, 18], [x+2.2, 10.8, 13.5]);
    if (detailed) model.cloth(fabric, [x, 9.2, 18], [x+1.1, 8.3, 18], [x+2.2, 9.2, 18]);
  }
  for (const [i, fruit] of ["#ee4935", gold, "#90c83c"].entries()) {
    model.box(fruit, [-10.2 + i * 3, 6.1, 16], [2.65, 1, 2]);
  }
  if (level >= 2) {
    model.box("#bb703e", [9.4, 5, 15.6], [4.1, 3.8, 3.7]);
    model.box(gold, [9.4, 5, 15.6], [.72, 4, 3.9]);
    model.round("#ab5839", 5.1, 15.7, 3.1, 6.3, 1.65, 1.86, 6);
    if (detailed) {
      model.round(stone, 5.1, 15.7, 5.6, 6, 1.98, 1.98, 6);
      model.box("#ea9b42", [10, 7.7, 15.4], [2.5, 1.7, 2.3]);
    }
  }
  if (level >= 3) {
    // Reuse the window paint for dusk and night. No new lights or shadow maps.
    for (const x of [-2, 12]) model.box(wood, [x, 8, 16], [.55, 10, .55]);
    model.box(glow, [12, 13, 16], [1.8, 2.2, 1.8]);
    model.box(wood, [12, 14.2, 16], [2.3, .5, 2.3]);
    model.beam(wood, [-2, 13, 16], [5, 11, 16], .26);
    model.beam(wood, [5, 11, 16], [12, 13, 16], .26);
    const height = (x: number) => 11 + 2 * Math.abs(x - 5) / 7;
    for (let i = 0; i < 5; i++) {
      const x = -2 + i * 2.8;
      model.cloth(i % 2 ? "#eb354a" : gold, [x, height(x), 16], [x+1.4, height(x+1.4)-3, 16.5], [x+2.8, height(x+2.8), 16]);
    }
  }
}

function shopper(winter: boolean, detailed: boolean) {
  const body = new Miniature();
  const coat = winter ? "#c93452" : "#12568a";
  body.round(coat, 0, 0, 1.05, 3.4, 1.14, .84, 6);
  body.box("#ffbb84", [.12, 4.1, 0], [1.42, 1.5, 1.45]);
  body.round(winter ? "#f6f1e7" : gold, 0, 0, 4.45, 5.4, 1.18, .63, 6);
  if (detailed) {
    body.box("#592c26", [-.57, 4.14, 0], [.65, 1.2, 1.5]);
    for (const side of [-1, 1]) body.beam(coat, [0, 3.05, side*.85], [.66, 1.92, side*1.03], .54);
    body.box(wood, [.93, 1.73, 1.11], [1.48, 1, 1.05]);
  }
  return body.geometry();
}

/** Three draws for the whole island. Reuse the same matrices and buffers on every frame. */
export function addCitySquares(pieces: Group, game: CatanView, material: MeshStandardMaterial,
  yaw: number, glow: string, winter: boolean, detailed: boolean): (seconds: number | null) => void {
  const plazas = new Miniature();
  const walkers: { x: number; z: number; phase: number; pace: number; range: number }[] = [];
  for (const vertex of game.board.vertices) {
    if (vertex.building !== "city" || !vertex.owner) continue;
    const level = game.players.find((player) => player.id === vertex.owner)?.pieces?.city ?? 1;
    plazas.setFrame(vertex.x, 0, vertex.y, yaw);
    square(plazas, level, glow, winter, detailed);
    const count = level >= 2 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const [x, , z] = plazas.world([count === 1 ? 0 : i ? 6.5 : -6.5, 0, 19.8]);
      walkers.push({ x, z, phase: vertex.id * 2.4 + i * 1.9, pace: count === 1 ? .42 : .8, range: count === 1 ? 10 : 4.7 });
    }
  }
  if (!walkers.length) return () => undefined;
  const stalls = new Mesh(plazas.geometry(), material);
  stalls.name = "city-squares";
  stalls.castShadow = stalls.receiveShadow = detailed;
  const people = new InstancedMesh(shopper(winter, detailed), material, walkers.length);
  people.name = "city-shoppers";
  const leg = new Miniature();
  leg.box("#30233a", [0, -.65, 0], [.57, 1.3, .55]);
  if (detailed) leg.box(wood, [.13, -1.16, 0], [.85, .3, .61]);
  const legs = new InstancedMesh(leg.geometry(), material, walkers.length * 2);
  legs.name = "city-steps";
  for (const mesh of [people, legs]) {
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    // A cached first-frame bounding sphere could cull the end of a walk at high zoom.
    mesh.frustumCulled = false;
  }
  for (const mesh of [stalls, people, legs]) mesh.renderOrder = 3;
  pieces.add(stalls, people, legs);

  const pose = new Object3D();
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  let previous: number | null | undefined;
  function update(seconds: number | null) {
    if (seconds === previous) return;
    previous = seconds;
    for (let i = 0; i < walkers.length; i++) {
      const walker = walkers[i];
      const cycle = walker.phase + (seconds ?? 0) * walker.pace;
      const travel = Math.sin(cycle) * walker.range;
      const speed = Math.cos(cycle);
      const heading = yaw - Math.atan2(.12, speed);
      const step = (seconds ?? 0) * 6.2 + walker.phase;
      const stride = seconds === null ? 0 : Math.sin(step) * Math.abs(speed) * .52;
      const lift = seconds === null ? 0 : Math.cos(step) * Math.abs(speed) * .24;
      const x = walker.x + cos * travel, z = walker.z - sin * travel;
      // Lower the hips at full stride so the planted foot stays on the apron.
      const y = 3.1 - 1.3 * (1 - Math.cos(stride));
      pose.position.set(x, y, z);
      pose.rotation.set(0, heading, 0, "YXZ");
      pose.updateMatrix();
      people.setMatrixAt(i, pose.matrix);
      for (let j = 0; j < 2; j++) {
        const side = j ? 1 : -1;
        pose.position.set(x + side * .4 * Math.sin(heading), y + 1.3 + Math.max(0, side * lift), z + side * .4 * Math.cos(heading));
        pose.rotation.z = side * stride;
        pose.updateMatrix();
        legs.setMatrixAt(i * 2 + j, pose.matrix);
      }
    }
    people.instanceMatrix.needsUpdate = legs.instanceMatrix.needsUpdate = true;
  }
  update(null);
  return update;
}
