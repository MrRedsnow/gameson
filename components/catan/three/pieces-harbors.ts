import { RESOURCE_INFO, type Board } from "@/lib/catan";
import { harborLayouts } from "@/lib/catan-harbor";
import { Miniature, type Outline, type Point } from "./pieces-model";

const timber = "#643c2b";
const rope = "#e7bb78";
const snow = "#eef7fc";

function pier(model: Miniature, winter: boolean, detailed: boolean) {
  model.box(timber, [13, -.9, 0], [30, 1.4, 8]);
  model.box(timber, [29.5, -.9, 0], [9, 1.4, 19]);
  if (detailed) {
    const planks = ["#b77b45", "#d19658", "#bf834d"];
    for (let i = 0; i < 12; i++) {
      model.box(planks[i % 3], [3 * i - .5, -.15, 0], [2.77, .77, i < 9 ? 9 : 20]);
    }
    // A banded cask and cargo crate on the widened pier head.
    model.round("#a36638", 28.5, -5, .15, 5, 2.4);
    for (const y of [1, 3.8]) model.round("#4b413c", 28.5, -5, y, y + .6, 2.53);
    model.box("#d9944d", [31.5, 1.95, .4], [4, 3.7, 4]);
    model.beam(timber, [29.6, 3.85, -1.5], [33.4, 3.85, 2.3], .52);
    if (winter) {
      model.round(snow, 28.5, -5, 5, 5.35, 2.45);
      model.box(snow, [14, .3, -3.1], [10, .45, 2.6]);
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
      if (winter) model.round(snow, x, z, 2.6, 3.1, 1.22, 1, 6);
    }
  }
}

function ship(model: Miniature, stripe: string, winter: boolean, detailed: boolean) {
  const hull: Outline = [[-13, -3], [-8, -5], [5, -5], [10, -3.4], [15, 0], [10, 3.4], [5, 5], [-8, 5], [-13, 3]];
  model.prism(timber, hull.map(([x, z]) => [x * .81, z * .81]), -.7, 3.9, 1 / .81);
  model.prism("#dfb575", hull, 3.9, 4.4, 1.035);
  model.prism("#824528", hull, 4.4, 4.95);
  model.prism("#ca8545", hull.map(([x, z]) => [x * .9, z * .86]), 4.95, 5.03);
  model.round(timber, 1, 0, 5, 23, .73, .4, 6);
  model.beam(timber, [-11.6, 6.2, 0], [1, 6.2, 0], .6);
  model.cloth(stripe, [1, 23, 0], [1, 20.7, 0], [-4.3, 22.2, .5]);

  // Billowed canvas. The two sides of the cloth are visible from opposite shores.
  const sail = (t: number, luff: boolean): Point => [
    luff ? .55 : -11 + t * 9.5, 6.55 + t * 13, Math.sin(Math.PI * t) * (luff ? .65 : 3.1),
  ];
  const bands = detailed ? 6 : 2;
  for (let i = 0; i < bands; i++) {
    const a = i / bands;
    const b = (i + 1) / bands;
    model.cloth(detailed && i === 1 ? stripe : "#fff3c6", sail(a, false), sail(a, true), sail(b, true), sail(b, false));
  }
  model.cloth("#ffdea2", [2, 18.5, 0], [2, 7.3, 0], [11, 6.6, -.8]);
  if (detailed) {
    model.beam(timber, [1, 20.4, 0], [14, 5, 0], .25);
    model.beam(timber, [-13, 5, 0], [1, 20.4, 0], .25);
    model.box("#935334", [-9, 5.85, 0], [5.1, 1.9, 6.4]);
    model.box(winter ? snow : "#dfb575", [-9, 6.95, 0], [5.5, .5, 7]);
    for (const side of [-1, 1]) {
      model.box("#38292c", [-9, 5.9, side * 3.2], [2.7, .85, .3]);
      model.round("#985f35", 5, side * 2, 5, 7.4, 1.55);
      model.round("#4f392e", 5, side * 2, 6.3, 6.8, 1.62);
    }
  }
}

/** Project the shared collision-free harbor layout onto the island and sea levels. */
export function harborGeometry(board: Board, winter: boolean, detailed: boolean) {
  const model = new Miniature();
  for (const [index, layout] of harborLayouts(board).entries()) {
    const { coast, angle, boat, pierAnchor } = layout;
    const { resource } = board.harbors[index];
    model.setFrame(coast.x, 0, coast.y, -angle * Math.PI / 180);
    pier(model, winter, detailed);

    // Keep the sails readable, even when the mooring leads straight up the map.
    const dx = pierAnchor.x - boat.x;
    const dz = pierAnchor.y - boat.y;
    const turn = Math.min(.83, Math.atan2(Math.abs(dz), Math.abs(dx)));
    const heading = (dx < 0 ? Math.PI : 0) - Math.sign(dx * dz) * turn;
    model.setFrame(boat.x, -4, boat.y, heading);
    ship(model, resource === "any" ? "#b84338" : RESOURCE_INFO[resource].color, winter, detailed);

    const bow = model.world([14, 4.9, 0]);
    model.setFrame();
    const start: Point = [pierAnchor.x, 1.3, pierAnchor.y];
    const sag: Point = [(start[0] + bow[0]) / 2, -2.7, (start[2] + bow[2]) / 2];
    model.beam(rope, start, sag, .55);
    model.beam(rope, sag, bow, .55);
  }
  return model.geometry();
}
