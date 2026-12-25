import type { Color } from "three";
import type { CatanBuildingStyle } from "@/lib/catan-rewards";
import type { Miniature, Point } from "./pieces-model";

export const timber = "#4b2531";
export const snow = "#f4f9ff";
export const glow = "#ffdb58";
const gold = "#ffc459";
const ivory = "#fff0cb";
const bronze = "#a85c27";
type Finish = { color: Color; trim: Color; white: boolean; winter: boolean; detailed: boolean };

// These lanterns and arrow slits are also the origins of the night beams.
export function designWindows(style: Exclude<CatanBuildingStyle, "classic">, city: boolean): Point[] {
  const x = city ? 4 : 0;
  if (style === "market") return [[x - 7.5, 8, 8.3], [x + 7.5, 8, 8.3]];
  return city ? [[-9.5, 15, 8.5], [12, 10.1, 8.5]] : [[-5.3, 8, 6.3], [5.3, 8, 6.3]];
}

// A folded, four-sided roof with a long horizontal ridge. The strips below
// the eaves form the awning, leaving an open arcade over the produce bins.
function marketRoof(model: Miniature, x: number, { color, trim, white, winter, detailed }: Finish) {
  const courses = detailed ? 4 : 1;
  model.box(timber, [x, 12.4, -2], [21, 1.25, 13.8]);
  for (let i = 0; i < courses; i++) {
    const rim = (t: number, lip: number): Point[] => {
      const w = 11 - 6.4 * t + lip;
      const d = 7 - 6.2 * t + lip;
      const y = 13 + 8.1 * t;
      return [[x - w, y, -2 - d], [x + w, y, -2 - d], [x + w, y, -2 + d], [x - w, y, -2 + d]];
    };
    const low = rim(i / courses, .42), high = rim((i + 1) / courses, 0);
    const paint = winter && detailed && i === courses - 1 ? snow : i % 2 ? color.clone().multiplyScalar(.78) : color;
    for (let side = 0; side < 4; side++) {
      const next = (side + 1) % 4;
      model.face(paint, low[side], high[side], high[next], low[next]);
      const edge = ([u, y, z]: Point): Point => [u, y - .6, z];
      model.face(trim, edge(low[side]), low[side], low[next], edge(low[next]));
    }
  }
  model.box(winter ? snow : trim, [x, 21.3, -2], [11.2, 1.2, 2]);
  if (detailed) for (const sign of [-1, 1]) {
    model.beam(gold, [x + sign * 11.25, 13.1, 5.25], [x + sign * 4.7, 21.2, -1.1], .64);
  }
  // Use the ivory player's dark trim against the cream canvas.
  const stripe = white ? trim : color;
  for (let i = 0; i < 7; i++) {
    const a = x - 10.5 + 3 * i, b = a + 3;
    const cloth = i % 2 ? "#fff6df" : stripe;
    model.cloth(cloth, [a, 13, 5.3], [a, 11.4, 10], [b, 11.4, 10], [b, 13, 5.3]);
    model.cloth(cloth, [a, 11.4, 10], [a, 10.1, 10], [b, 10.1, 10], [b, 11.4, 10]);
    if (detailed) model.cloth(cloth, [a, 10.1, 10], [a + 1.5, 9.3, 10], [b, 10.1, 10]);
  }
}

function belfry(model: Miniature, color: Color, winter: boolean, detailed: boolean) {
  const x = -10.3, z = 4;
  model.box("#edb369", [x, 9, z], [10, 13.5, 9.5]);
  model.box(timber, [x, 16, z], [11.4, 1.4, 10.5]);
  model.box(color, [x, 7.65, z + 4.8], [4.5, 9.8, .38]);
  if (detailed) {
    model.box(timber, [x, 7.8, z + 4.75], [6.4, 11.5, .28]);
    model.box(gold, [x + 1.35, 7.1, z + 5.1], [.8, .8, .5]);
    model.box(winter ? snow : timber, [x, 12.75, z + 5.05], [7, 1, 2]);
  }
  for (const side of [-1, 1]) {
    const u = x + side * 4.2;
    model.box(timber, [u, 14, z + 4.2], [1.32, 23, 1.4]);
    model.box(timber, [u, 21, z - 4.2], [1.32, 10, 1.4]);
    if (detailed) {
      model.beam(timber, [u, 20, z + 4.2], [x, 25.5, z + 4.2], .92);
      model.box(winter ? snow : gold, [u, 16.8, z + 4.2], [2, .8, 2]);
    }
  }
  // The brass bell hangs free between the four posts.
  if (detailed) model.round(bronze, x, z, 17.1, 19.5, .82, .82, 6);
  model.round(gold, x, z, 18.2, 19.6, 3.65, 2.38, detailed ? 10 : 6);
  model.round(gold, x, z, 19.6, 25.6, 2.38, 1.55, detailed ? 10 : 6);
  model.box(timber, [x, 25.6, z], [13, 1.3, 13]);
  const eaves: [number, number][] = [[-6.7, -6.7], [6.7, -6.7], [6.7, 6.7], [-6.7, 6.7]];
  model.prism(color, eaves, 26.2, 34, .18, x, z);
  model.round(winter ? snow : gold, x, z, 33.6, 35, 2.1, 1.25, 6);
  // A gilded weathervane on the ridge, pointing into the prevailing wind.
  model.box(bronze, [x, 36.5, z], [.9, 3.8, .9]);
  model.beam(gold, [x + 3, 38, z - 1.5], [x - 8, 38, z + 4], 1.2);
  model.cloth(gold, [x - 11, 38, z + 5.5], [x - 6, 35, z + 3], [x - 6, 41, z + 3]);
  model.cloth(gold, [x + 1, 38, z - .5], [x + 4, 35, z - 2], [x + 4, 41, z - 2]);
}

export function market(model: Miniature, city: boolean, finish: Finish) {
  const { color, winter, detailed } = finish;
  const x = city ? 4 : 0;
  model.box("#ffe1a2", [x, 7.5, -2], [17.6, 9.5, 10.6]);
  model.box(timber, [x, 8, 3.38], [15.8, 7.6, .35]);
  for (const side of [-1, 1]) {
    const u = x + side * 8.75;
    for (const z of [-7, 4.2]) model.box(timber, [u, 7.5, z], [1.2, 9.6, 1.25]);
    if (detailed) {
      model.beam(timber, [u, 3, 4], [u, 11.9, -7], .9);
      model.beam(timber, [u, 3, -7], [u, 11.9, 4], .9);
      model.beam(timber, [u, 6.6, 4.2], [u, 10.8, 9.4], .68);
    }
  }
  model.box("#9c4b26", [x, 3.9, 7.3], [18, 2.5, 4.7]);
  for (const [i, fruit] of ["#df2637", gold, "#91bf25"].entries()) {
    const u = x + (i - 1) * 5.75;
    model.box(fruit, [u, 5.5, 7.5], [5, 1.4, 3.5]);
    if (detailed) {
      model.box("#efad52", [u, 4.4, 9.7], [5.35, 1.05, .6]);
      for (const sign of [-1, 1]) model.round(fruit, u + sign * 1.15, 8.2, 6, 7.2, 1.14, .55, 6);
    }
  }
  for (const pane of designWindows("market", city)) {
    model.box(glow, pane, [1.45, 2.25, 1.48]);
    if (detailed) model.box(timber, [pane[0], 10.25, pane[2]], [.5, 2.6, .5]);
  }
  if (detailed) {
    model.box("#ae602f", [x + 9.2, 4.65, -.7], [4, 3.8, 4]);
    for (const sign of [-1, 1]) {
      model.beam("#f6b967", [x + 11.28, 4.65 + sign * 1.6, -2.35], [x + 11.28, 4.65 - sign * 1.6, .95], .54);
    }
  }
  marketRoof(model, x, finish);
  if (city) belfry(model, color, winter, detailed);
}

function turret(model: Miniature, { color, trim, winter, detailed }: Finish,
  x: number, z: number, radius: number, eave: number, peak: number) {
  const sides = detailed ? 12 : 8;
  const roof = radius * 1.21;
  model.round(ivory, x, z, 2.6, eave - 1, radius, radius, sides);
  model.round(trim, x, z, eave - 1, eave, radius, roof, sides);
  model.round(gold, x, z, eave, eave + .75, roof + .2, roof + .2, sides);
  model.round(color, x, z, eave + .75, peak, roof, .58, sides);
  if (detailed) {
    model.round("#cfa96d", x, z, 2.8, 4, radius + .5, radius, sides);
    for (const t of [.32, .62]) {
      const h = eave + .75 + (peak - eave - .75) * t;
      const r = roof * (1 - t) + .58 * t;
      model.round(color.clone().multiplyScalar(.76), x, z, h, h + 1, r + .42, r - .65, sides);
    }
  }
  if (winter && (detailed || radius > 6)) model.round(snow, x, z, peak - 2, peak, .88 + (roof - .58) * 2 / (peak - eave - .75), .6, sides);
  model.round(gold, x, z, peak - .48, peak + 1.3, 1.25, .48, 6);
}

function gate(model: Miniature, x: number, color: Color, detailed: boolean) {
  // Nested arches project past the curved wall of the keep.
  function arch(paint: Color | string, r: number, z: number) {
    const arc = (i: number): Point => [x + r * Math.cos(i * Math.PI / 6), 7 + r * Math.sin(i * Math.PI / 6), z];
    model.face(paint, [x - r, 2.8, z], [x + r, 2.8, z], arc(0), arc(6));
    for (let i = 0; i < 6; i++) model.face(paint, [x, 7, z], arc(i), arc(i + 1));
  }
  model.box("#cf9561", [x, 5.3, 7.1], [7, 5, 2]);
  arch(gold, 3.8, 8.2);
  arch("#322340", 3.1, 8.35);
  arch(color, 2.4, 8.5);
  model.box("#c5bad3", [x, 2.9, 9], [6.8, .6, 2]);
  if (detailed) {
    model.box(timber, [x, 5.8, 8.6], [.42, 6, .36]);
    for (const sign of [-1, 1]) model.box(gold, [x + sign, 5.6, 8.7], [.68, .68, .42]);
  }
}

export function palace(model: Miniature, city: boolean, finish: Finish) {
  const { color, trim, detailed } = finish;
  const x = city ? 4 : 0;
  turret(model, finish, x, -.85, 8.5, 12.5, city ? 23 : 25);
  gate(model, x, color, detailed);
  if (city) {
    turret(model, finish, 12, 4.7, 3.6, 14.5, 22.4);
    turret(model, finish, -9.5, 3.3, 5, 21, 32);
    model.round(gold, -9.5, 3.3, 32.5, 43, .58, .48, 6);
    model.cloth(color, [-9.5, 42, 3.3], [-9.5, 35, 3.3], [-16, 34, 7], [-16, 41, 7]);
    model.cloth(trim, [-16, 41, 7], [-16, 34, 7], [-22, 38, 10]);
    if (detailed) {
      model.cloth(gold, [-11, 38, 4.5], [-14.5, 36, 6.5], [-14.5, 40, 6.5]);
      model.round(bronze, -9.5, 3.3, 10.1, 11, 5.2, 5.5, 12);
      model.round(gold, -9.5, 3.3, 11, 11.8, 5.5, 5, 12);
    }
  } else if (detailed) {
    model.box("#2454ac", [8.35, 8, -.85], [.8, 4.6, 2.4]);
    model.box(glow, [8.8, 8, -.85], [.33, 3.2, 1.25]);
    model.box(gold, [8.55, 5.8, -.85], [1.4, .58, 2.85]);
  }
  for (const [u, y, z] of designWindows("palace", city)) {
    model.box("#2454ac", [u, y, z - .9], [2.4, 4.6, 1.6]);
    model.box(glow, [u, y, z], [1.25, 3.2, .33]);
    if (detailed) model.box(gold, [u, y - 2.2, z], [2.85, .58, 1.4]);
  }
}
