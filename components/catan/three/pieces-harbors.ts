import { BufferAttribute, Color } from "three";
import type { Board, Resource } from "@/lib/catan";
import type { CatanShipStyle } from "@/lib/catan-rewards";
import { harborLayouts, type HarborLayout } from "@/lib/catan-harbor";
import { Miniature, type Outline, type Point } from "./pieces-model";

const timber = "#562735";
const rope = "#ffd381";
const snow = "#eef7fc";
const stripes: Record<Resource | "any", string> = {
  wood: "#0e8a52", wool: "#82bb16", brick: "#e24318", ore: "#3943be", grain: "#ff9300", any: "#ee1833",
};

/** Match the bow direction to the pier but never show the sails edge-on. */
export function boatHeading({ pierAnchor, boat }: HarborLayout) {
  const dx = pierAnchor.x - boat.x;
  const dz = pierAnchor.y - boat.y;
  const turn = Math.min(.38, Math.atan2(Math.abs(dz), Math.abs(dx)));
  return (dx < 0 ? Math.PI : 0) - Math.sign(dx * dz) * turn;
}

function holidayCargo(model: Miniature) {
  const ribbon = "#ffcf42";
  model.box("#bd1234", [31, 2.1, .6], [5.1, 3.8, 4.7]);
  model.box("#f42c42", [31, 4.1, .6], [5.5, .82, 5]);
  model.box(ribbon, [31, 2.4, .6], [.94, 4.36, 5.12]);
  model.box(ribbon, [31, 2.42, .6], [5.62, 4.42, .85]);
  for (const side of [-1, 1]) {
    model.beam(ribbon, [31, 4.63, .6], [31 + side * 1.45, 5.46, .6], .65, .95);
  }
}

// Bright glass baked into the pier mesh keeps the warm glow local.
function pierLantern(model: Miniature, x: number, z: number) {
  const brass = "#bd731d";
  model.round("#104c3b", x, z, 2.55, 3.33, 1.52, 1.85, 6);
  model.round(brass, x, z, 3.33, 3.85, 1.91, 1.65, 6);
  model.round(new Color(2.6, 1.23, .24), x, z, 3.85, 6.87, 1.44, 1.66, 6);
  for (const side of [-1, 1]) model.box(brass, [x + 1.5 * side, 5.36, z], [.33, 3.1, .39]);
  model.round("#c11c32", x, z, 6.87, 8.44, 2.17, .46, 6);
  model.round(snow, x, z, 7.56, 8.57, 1.6, .48, 6);
  model.round(brass, x, z, 8.57, 9.16, .45, .29, 6);
}

function pier(model: Miniature, winter: boolean, detailed: boolean) {
  model.box(timber, [13, -.9, 0], [30, 1.4, 8]);
  model.box(timber, [29.5, -.9, 0], [9, 1.4, 19]);
  if (detailed) {
    const planks = ["#cd7836", "#edaa51", "#da874a"];
    for (let i = 0; i < 12; i++) {
      model.box(planks[i % 3], [3 * i - .5, -.15, 0], [2.77, .77, i < 9 ? 9 : 20]);
    }
    // A banded cask and cargo crate on the widened pier head.
    model.round("#a36638", 28.5, -5, .15, 5, 2.4);
    for (const y of [1, 3.8]) model.round("#4b413c", 28.5, -5, y, y + .6, 2.53);
    if (winter) {
      holidayCargo(model);
      model.round(snow, 28.5, -5, 5, 5.35, 2.45);
      model.box(snow, [14, .3, -3.1], [10, .45, 2.6]);
    } else {
      model.box("#d9944d", [31.5, 1.95, .4], [4, 3.7, 4]);
      model.beam(timber, [29.6, 3.85, -1.5], [33.4, 3.85, 2.3], .52);
    }
  } else {
    model.box("#bf834d", [12, -.15, 0], [27, .8, 9]);
    model.box("#d19658", [29.5, -.15, 0], [9, .8, 20]);
  }
  for (const side of [-1, 1]) {
    for (const x of detailed ? [4, 19, 30] : [4, 30]) {
      const z = side * (x === 30 ? 8 : 4);
      model.round(timber, x, z, -4.5, 2.6, 1.15, 1.15, 6);
      if (detailed) model.round(rope, x, z, .9, 1.7, 1.3, 1.3, 6);
      if (winter && detailed && x === 19 && side === 1) pierLantern(model, x, z);
      else if (winter) model.round(snow, x, z, 2.6, 3.1, 1.22, 1, 6);
    }
  }
}

const gold = "#ffc448";
const copper = "#c3542a";

function cargo(model: Miniature, detailed: boolean) {
  // Keep the forward crates below the jib and clear of the two casks.
  for (const z of [-1.4, 1.4]) {
    model.box(z < 0 ? "#eea256" : "#b86231", [8.8, 7.4, z], [3.3, 2.2, 2.65]);
    model.box(rope, [8.8, 7.43, z], [.56, 2.32, 2.76]);
    if (detailed) model.box(timber, [8.8, 7.46, z], [3.4, 2.36, .44]);
  }
}

function ship(model: Miniature, stripe: string, facing: number, winter: boolean, detailed: boolean, style: CatanShipStyle) {
  const hull: Outline = [[-13, -3], [-8, -5], [5, -5], [10, -3.4], [15, 0], [10, 3.4], [5, 5], [-8, 5], [-13, 3]];
  model.prism(timber, hull.map(([x, z]) => [x * .81, z * .81]), -2.35, 5.15, 1 / .81);
  model.prism(stripe, hull.map(([x, z]) => [x * .96, z * .96]), 2.25, 4.65, 1.085);
  model.prism(style === "royal" ? gold : "#ffcf66", hull, 4.65, 5.55, 1.045);
  model.prism(style === "royal" ? "#183574" : "#753326", hull, 5.55, 6.2);
  model.prism("#df9045", hull.map(([x, z]) => [x * .88, z * .84]), 6.2, 6.3);
  model.round(timber, 1, 0, 6.2, 30, .88, .6, 6);
  model.beam(timber, [-13, 7.6, 0], [1, 7.6, 0], .94);
  model.beam(timber, [-10.2, 24.75, 0], [1.4, 24.75, 0], .84);
  model.cloth(stripe, [1, 30, 0], [1, 25.75, 0], [-9, 29, -1.7 * facing]);

  // Sheet the canvas out towards the viewer on both tacks. Let the full
  // belly curve into the wind while keeping the foot above the gunwale.
  const sail = (t: number, luff: boolean): Point => [
    luff ? .5 : -13.1 + t * 3.75 - 1.7 * Math.sin(Math.PI * t),
    8.1 + t * 16.4,
    facing * (Math.sin(Math.PI * t) * (luff ? .85 : 2.4) + (1 - t) * (luff ? .6 : 4)),
  ];
  const bands = detailed ? 6 : 3;
  const canvas = style === "merchant" ? ["#a82921", "#ffe4a8", copper, "#ffce7e"]
    : style === "royal" ? ["#173b92", "#2156ba"] : [stripe, "#fff9db"];
  for (let i = 0; i < bands; i++) {
    const a = i / bands;
    const b = (i + 1) / bands;
    model.cloth(canvas[i % canvas.length], sail(a, false), sail(a, true), sail(b, true), sail(b, false));
  }
  if (style === "royal") {
    // A four-point compass star follows the curved sail on either tack.
    const star = (t: number, u: number): Point => {
      const [x, y, z] = sail(t, false);
      const mast = sail(t, true);
      return [x + (mast[0] - x) * u, y, z + (mast[2] - z) * u + .55 * facing];
    };
    const center = star(.5, .5);
    const points = [
      star(.85, .5), star(.58, .6), star(.5, .88), star(.42, .6),
      star(.15, .5), star(.42, .4), star(.5, .12), star(.58, .4),
    ];
    for (let i = 0; i < points.length; i++) model.cloth(gold, center, points[i], points[(i + 1) % points.length]);
    model.beam(gold, sail(0, false), sail(0, true), .98);
    model.beam(gold, sail(1, false), sail(1, true), .95);
  } else if (style === "merchant") {
    cargo(model, detailed);
  }
  // The colored pennant, hull stripe and jib identify the harbor resource.
  const tip: Point = [2, 23.4, 0], foot: Point = [2, 9.2, 0], clew: Point = [12.9, 8.2, 3 * facing];
  if (style === "classic") model.cloth("#fff8d5", tip, foot, clew);
  else {
    const left: Point = [2, 11.6, 0], right: Point = [11.2, 10.6, 2.53 * facing];
    model.cloth(stripe, tip, left, right);
    model.cloth(style === "royal" ? gold : "#fff2c9", left, foot, clew, right);
  }
  if (detailed) {
    model.beam(timber, [1, 24.75, 0], [14, 6.3, 0], .32);
    model.box("#935334", [-9, 7, 0], [5.1, 1.9, 6.4]);
    model.box(winter ? snow : "#dfb575", [-9, 8.1, 0], [5.5, .5, 7]);
    for (const side of [-1, 1]) {
      model.box("#38292c", [-9, 7.1, side * 3.2], [2.7, .85, .3]);
      model.round("#985f35", 5, side * 2, 6.3, 8.7, 1.55);
      model.round("#4f392e", 5, side * 2, 7.6, 8.1, 1.62);
    }
  }
}

/** Project the shared collision-free harbor layout onto the island and sea levels. */
export function harborGeometry(board: Board, winter: boolean, detailed: boolean, shipStyle: CatanShipStyle = "classic") {
  const model = new Miniature();
  const vessels = harborLayouts(board, "3d").map((layout, index) => {
    const { coast, angle, boat } = layout;
    const { resource } = board.harbors[index];
    model.setFrame(coast.x, 0, coast.y, -angle * Math.PI / 180, [1, 1.45, 1.43]);
    pier(model, winter, detailed);
    const start = model.world([30, 1.4, 8]);

    const heading = boatHeading(layout);
    model.setFrame(boat.x, -4, boat.y, heading, [1.55, 1.46, 1.69]);
    const hull = model.vertexCount;
    ship(model, stripes[resource], Math.sign(Math.cos(heading)), winter, detailed, shipStyle);

    const bow = model.world([14, 6.2, 0]);
    model.setFrame();
    const mooring = model.vertexCount;
    const sag: Point = [(start[0] + bow[0]) / 2, -1.65, (start[2] + bow[2]) / 2];
    model.beam(rope, start, sag, .88);
    model.beam(rope, sag, bow, .88);
    return { hull, mooring, end: model.vertexCount, start, bow, boat };
  });
  const geometry = model.geometry();
  if (winter) return geometry;

  // Two relative poses let all the boats rock out of phase in one draw.
  // Piers stay fixed. Each mooring follows the bow only at its free end.
  const positions = geometry.attributes.position;
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [0, Math.PI / 2].map(offset => {
    const delta = new BufferAttribute(new Float32Array(positions.count * 3), 3);
    for (const { hull, mooring, end, start, bow, boat } of vessels) {
      const phase = offset + boat.x * .034 + boat.y * .057;
      const lift = .86 * Math.sin(phase);
      const pitch = .039 * Math.cos(phase);
      const roll = .064 * Math.sin(phase + .75);
      const dx = bow[0] - start[0], dz = bow[2] - start[2];
      for (let i = hull; i < end; i++) {
        let x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i), weight = 1;
        if (i >= mooring) {
          weight = Math.max(0, Math.min(1, ((x - start[0]) * dx + (z - start[2]) * dz) / (dx * dx + dz * dz)));
          [x, y, z] = bow;
        }
        // Small rotations around the waterline keep the hull immersed.
        delta.setXYZ(i, -pitch * (y + 4) * weight,
          (lift + pitch * (x - boat.x) - roll * (z - boat.y)) * weight, roll * (y + 4) * weight);
      }
    }
    return delta;
  });
  return geometry;
}
