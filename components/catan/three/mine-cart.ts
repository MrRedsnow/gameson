import { Color, type BufferGeometry } from "three";
import { Miniature, type Outline, type Point } from "./pieces-model";

const iron = "#302735";
const brass = "#ffd573";

// The axle sits across X. The lowest vertex of each wheel touches its rail
// at y=0, so the complete cart can follow the pitch of the track as one mesh.
function wheel(model: Miniature, side: number, axle: number, detailed: boolean) {
  const count = detailed ? 8 : 6;
  const ring = (radius: number, depth: number) => Array.from({ length: count }, (_, i): Point => {
    const a = i * Math.PI * 2 / count;
    return [side * (2.05 + depth), 1 - radius * Math.cos(a), axle - side * radius * Math.sin(a)];
  });
  const inside = ring(1, -.42), tread = ring(1, .42), hub = ring(.44, .54);
  const center: Point = [side * 2.7, 1, axle];
  for (let i = 0; i < count; i++) {
    const j = (i + 1) % count;
    model.face("#464456", tread[i], inside[i], inside[j], tread[j]);
    model.face(iron, tread[i], tread[j], hub[j], hub[i]);
    model.face(detailed && i % 2 ? "#cb7731" : brass, hub[i], hub[j], center);
    if (i > 0 && j) model.face(iron, inside[0], inside[j], inside[i]);
  }
}

// A broad, broken silhouette over the lip keeps the load visible from above.
function ore(model: Miniature, x: number, z: number, r: number, peak: number, gold = false) {
  const colors = gold ? ["#eb8b19", "#ffcb36", new Color(1.7, 1.06, .25)] : ["#495675", "#879fb6", "#d0e3ed"];
  const ridge = Array.from({ length: 5 }, (_, i): Point => {
    const a = i * Math.PI * .4 + x;
    return [x + Math.cos(a) * r, 4.77 + .22 * Math.sin(i * 3 + z), z + Math.sin(a) * r];
  });
  const tip: Point = [x - r * .19, peak, z + r * .23];
  for (let i = 0; i < ridge.length; i++) {
    const a = ridge[i], b = ridge[(i + 1) % ridge.length];
    model.face(colors[0], a, b, [x, 3.28, z]);
    model.face(colors[1 + i % 2], b, a, tip);
  }
}

export function cartGeometry(detailed: boolean): BufferGeometry {
  const model = new Miniature();
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) wheel(model, side, end * 2.29, detailed);
  }
  model.box(iron, [0, 1.54, 0], [3.19, 1.04, 6.25]);
  const rim: Outline = [[-3.18, -3.92], [3.18, -3.92], [3.18, 3.92], [-3.18, 3.92]];
  const scaled = (s: number): Outline => rim.map(([x, z]) => [s * x, s * z]);
  model.prism("#d77a34", scaled(.7), 2, 4.04, .94 / .7);
  model.prism(iron, rim, 4, 4.34);
  model.prism(brass, rim, 4.34, 4.54);
  model.prism("#302b3d", scaled(.83), 4.54, 4.56);
  for (const side of [-1, 1]) for (const end of [-1, 1]) {
    model.beam(iron, [side * 2.23, 2, end * 2.03], [side * 3, 4, end * 2.03], .31, .56);
    if (detailed) {
      model.box(brass, [side * 2.97, 3.52, end * 2.03], [.24, .26, .26]);
      model.face(iron, [side * 1.5, 2, end * 2.77], [side * 2, 2, end * 2.77],
        [side * 2.58, 4, end * 3.72], [side * 2.02, 4, end * 3.72]);
    }
  }
  ore(model, -1.05, -1.66, 1.49, 5.84);
  ore(model, 1.17, -1.74, 1.22, 5.67, true);
  ore(model, .42, .16, 1.69, 6.31);
  ore(model, -.97, 1.63, 1.48, 5.87, true);
  ore(model, 1.41, 1.92, 1.13, 5.6);
  if (detailed) ore(model, -1.75, .02, .87, 5.53);
  return model.geometry();
}
