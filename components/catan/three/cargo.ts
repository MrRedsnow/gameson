import { type Group, Mesh, MeshBasicMaterial, MeshStandardMaterial } from "three";
import type { Board } from "@/lib/catan";
import { AtmosphereClock } from "@/lib/catan-atmosphere";
import { CARGO_PAINT, cargoFrame, cargoRoutes } from "@/lib/catan-cargo";
import type { CatanShipStyle } from "@/lib/catan-rewards";
import { Miniature, type Outline, type Point } from "./pieces-model";

const wood = "#69372d";
const gold = "#ffc552";

// Like the moored ships, each rigid part is a single mesh with painted facets.
function vessel(style: CatanShipStyle, winter: boolean, detailed: boolean) {
  const { trim, stripe, sail } = CARGO_PAINT[style];
  const model = new Miniature();
  const hull: Outline = [[-15,-4], [-9,-6], [7,-6], [13,-4], [18,0], [13,4], [7,6], [-9,6], [-15,4]];
  if (winter) {
    for (const z of [-8, 8]) {
      model.box("#394754", [-1, .6, z], [28, 1.25, .92]);
      model.beam("#627d8b", [13, .6, z], [15.5, 2, z], 1);
    }
    for (const x of [-10, 9]) model.box(wood, [x, 1.67, 0], [2, 1.34, 17.4]);
  }
  model.prism(wood, hull.map(([x, z]) => [x * .81, z * .68]), winter ? 1.5 : -2.6, 3.2, 1.25);
  model.prism(stripe, hull, 2.8, 4.3);
  model.prism(trim, hull, 4.3, 5);
  model.prism("#d99045", hull.map(([x, z]) => [x * .91, z * .88]), 5, 5.2);
  model.round(wood, 2, 0, 5, 27, .7, .39, 6);
  model.cloth(style === "royal" ? trim : stripe, [2,27,0], [2,23,0], [-9,26,1.3]);
  model.beam(wood, [2,22,-7], [2,22,7], .74);
  model.cloth(sail, [3,20,0], [6,7,3.8], [16,6.4,0]);
  // The curved square sail stays forward of the cargo hold on both tacks.
  const cloth = (height: number, side: number): Point =>
    [2 + 3.3 * Math.sin(height * Math.PI) + side * 1.3, 9 + height * 13, side * (9 - 2.5 * height)];
  for (let i = 0; i < 5; i++) {
    model.cloth(i % 2 || style === "classic" ? sail : stripe, cloth(i/5, -1), cloth(i/5, 1), cloth((i+1)/5, 1), cloth((i+1)/5, -1));
  }
  if (style === "royal") {
    model.beam(trim, cloth(1, -1), cloth(1, 1), 1.1);
    model.beam(trim, cloth(0, -1), cloth(0, 1), 1.1);
    // On either tack the golden compass follows the folds in the sail.
    for (const face of [-1, 1]) {
      const star = (t: number, u: number): Point => {
        const [x, y, z] = cloth(t, u);
        return [x + face * .38, y, z];
      };
      const points = [star(.84, 0), star(.6, .17), star(.5, .66), star(.4, .17),
        star(.16, 0), star(.4, -.17), star(.5, -.66), star(.6, -.17)];
      points.forEach((point, i) => model.cloth(trim, star(.5, 0), point, points[(i + 1) % points.length]));
    }
  }
  if (detailed) {
    model.beam(wood, [2,23,0], [17,5.3,0], .32);
    for (const side of [-1, 1]) {
      model.beam(wood, cloth(1, side), [-12,5,4 * side], .24);
      model.round("#a4542d", -12, 2.4 * side, 5.2, 8.6, 1.6);
      model.round(gold, -12, 2.4 * side, 7.3, 7.8, 1.73);
      if (winter) model.round("#f6fcff", -12, 2.4 * side, 8.6, 9, 1.6);
    }
  }
  return model.geometry();
}

function crate() {
  const model = new Miniature();
  model.box("#c97731", [0,3.3,0], [6.8,6.6,6.8]);
  for (const x of [-2.3, 2.3]) model.box(gold, [x,3.35,0], [1,6.9,7.1]);
  model.beam(wood, [-3,6.9,-3], [3,6.9,3], .68);
  model.beam(wood, [3,6.9,-3], [-3,6.9,3], .68);
  return model.geometry();
}

function wakeGeometry(winter: boolean) {
  const foam = new Miniature();
  for (const side of [-1, 1]) {
    if (winter) {
      foam.beam("#6092b8", [0,0,8 * side], [-19,0,8 * side], .62);
      foam.beam("#e9ffff", [0,0,7.36 * side], [-15,0,7.36 * side], .46);
      continue;
    }
    // Outward-curving foam tapers away into short flecks behind the hull.
    const arc = (t: number, width: number): Point =>
      [-21 * t, 0, side * (4 + 8 * Math.sin(t * 1.28) + width * (1 - t))];
    for (let n = 0; n < 6; n++) {
      const a = n / 6, b = (n + 1) / 6;
      foam.cloth("#e1ffff", arc(a, 0), arc(b, 0), arc(b, 2), arc(a, 2));
      if (n % 2 === 0) foam.cloth("#9ee5e5", arc(a, -1), arc(b, -2.5), arc(b, -1), arc(a, -.33));
    }
  }
  return foam.geometry();
}

export function cargoVoyages(group: Group, board: Board, style: CatanShipStyle, winter: boolean, detailed: boolean) {
  const routes = cargoRoutes(board, "3d");
  if (!routes.length) return;
  const time = new AtmosphereClock();
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: .88, transparent: true });
  const boat = new Mesh(vessel(style, winter, detailed), material);
  const load = new Mesh(crate(), material);
  boat.name = winter ? "cargo-ice-boat" : "cargo-boat";
  load.name = "cargo-crate";
  boat.castShadow = load.castShadow = detailed;
  const trail = new Mesh(wakeGeometry(winter), new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  trail.position.set(-13, winter ? .22 : .39, 0);
  boat.add(trail);
  group.add(boat, load);
  boat.visible = load.visible = false;

  return (seconds: number, paused: boolean, water: boolean) => {
    if (paused) { time.pause(); return; }
    const t = time.sample(seconds, true);
    const frame = cargoFrame(routes, t);
    boat.visible = load.visible = !!frame && frame.opacity > 0;
    if (!frame) return;
    const { point, yaw, opacity, parcel, lift, wake } = frame;
    material.opacity = opacity;
    const swell = !winter && water ? .42 * Math.sin(t * 2.2) : 0;
    boat.position.set(point.x, -3.87 + swell, point.y);
    boat.rotation.set(.08 * swell, -yaw, 0, "YXZ");
    trail.position.y = winter ? .22 : .39 - swell;
    trail.visible = (winter || water) && wake > .04;
    trail.scale.x = wake;
    trail.material.opacity = .76 * wake;
    load.position.set(parcel.x, 1.38 + lift + swell, parcel.y);
    load.rotation.y = -yaw;
  };
}
