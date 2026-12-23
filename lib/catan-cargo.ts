import type { Board } from "./catan";
import { ambientPathPoint, ambientPolylineLength } from "./catan-ambient";
import { segmentDistance, type AmbientPoint } from "./catan-geometry";
import { harborLayouts, type HarborView } from "./catan-harbor";
import type { CatanShipStyle } from "./catan-rewards";

export const CARGO_PAINT = {
  classic: { stripe: "#b43e31", sail: "#fff2cf", trim: "#eda149" },
  merchant: { stripe: "#a82921", sail: "#ffe4a8", trim: "#f8c763" },
  royal: { stripe: "#173b92", sail: "#2156ba", trim: "#ffd441" },
} satisfies Record<CatanShipStyle, { stripe: string; sail: string; trim: string }>;

type Point = AmbientPoint;
type Dock = { edge: number; pier: Point; berth: Point };
export type CargoRoute = { from: Dock; to: Dock; path: Point[]; duration: number };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mix = (a: Point, b: Point, p: number) => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p });
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const ease = (x: number) => x * x * (3 - 2 * x);

/** Try the free side of neighboring piers first. Use the actual 2D/3D moorings,
 * since the tilted island moves some of the permanent boats to clear their signs. */
export function cargoRoutes(board: Board, view: HarborView = "2d"): CargoRoute[] {
  const ports = harborLayouts(board, view);
  const obstacles = ports.flatMap(({ coast, boat }) => {
    const sign = { x: coast.x * 1.29, y: coast.y * 1.29 };
    return [sign, boat].map(p => ({ a: p, b: { x: p.x, y: p.y + (view === "3d" ? 27 : 0) } }));
  });
  const clear = (p: Point) => {
    // Supporting plane through the nearest side of the hull. This excludes
    // the entire island, including coastal steps that stick out between ports.
    const r = Math.hypot(p.x, p.y);
    return r > 0 && board.vertices.every(v => p.x * v.x + p.y * v.y <= r * (r - 26))
      && obstacles.every(({ a, b }) => segmentDistance(p, a, b) >= 46);
  };
  const docks = ports.map(({ angle, pierAnchor, coast }, index) => {
    const theta = angle * Math.PI / 180;
    const nx = Math.cos(theta), ny = Math.sin(theta);
    const options: Dock[] = [];
    for (const shift of [26, 42, 58]) for (const side of [-1, 1]) {
      for (let outward = 34; outward <= 144; outward += 10) {
        const berth = { x: coast.x + nx * outward - ny * side * shift, y: coast.y + ny * outward + nx * side * shift };
        if (!clear(berth)) continue;
        options.push({ edge: board.harbors[index].edge, pier: pierAnchor, berth });
        break;
      }
    }
    return options.sort((a, b) => distance(a.berth, a.pier) - distance(b.berth, b.pier));
  });

  function crossing(start: Dock[], end: Dock[]) {
    for (const from of start) for (const to of end) {
      const a = from.berth, b = to.berth;
      if (from.edge === to.edge || distance(a, b) < 70 || distance(a, b) > 335) continue;
      const normal = Math.atan2(a.y + b.y, a.x + b.x);
      for (const bow of [20, 52, 90, 135]) {
        const control = (ratio: number) => {
          const p = mix(a, b, ratio);
          return { x: p.x + bow * Math.cos(normal), y: p.y + bow * Math.sin(normal) };
        };
        const path = [a, control(.28), control(.72), b];
        // The cubic derivative is at most three times its longest control
        // segment. The tested envelope includes four units between samples.
        const samples = Math.ceil(3 * Math.max(...path.slice(1).map((p, i) => distance(path[i], p))) / 8);
        let i = 1;
        while (i < samples && clear(ambientPathPoint(path, i / samples))) i++;
        if (i === samples) return { from, to, path, duration: Math.max(8, ambientPolylineLength(path) / 22) };
      }
    }
  }

  const routes: CargoRoute[] = [];
  for (let gap = 1; gap <= 2 && routes.length < 3; gap++) {
    for (const [i, start] of docks.entries()) {
      const route = crossing(start, docks[(i + gap) % docks.length]);
      if (route) routes.push(route);
    }
  }
  // Favor the short transfers that stay close to the visible island.
  const cost = ({ from, to, duration }: CargoRoute) =>
    distance(from.pier, from.berth) + distance(to.pier, to.berth) + Math.abs(duration - 11) * 4;
  return routes.sort((a, b) => cost(a) - cost(b)).slice(0, 4);
}

/** Seconds of active board time. Loading and unloading happen while moored.
 * Only one cargo ship crosses at once, with a quiet interval between ports. */
export function cargoFrame(routes: CargoRoute[], seconds: number) {
  if (!routes.length) return null;
  const dockTime = 2;
  const slot = (route: CargoRoute) => route.duration + 2 * dockTime + 3;
  const cycle = routes.reduce((length, route) => length + slot(route), 0);
  let t = Math.max(0, seconds) % cycle;
  for (const route of routes) {
    if (t >= slot(route)) { t -= slot(route); continue; }
    const { path, duration, from, to } = route;
    const remaining = duration + 2 * dockTime - t;
    if (remaining <= 0) return null;
    const progress = clamp((t - dockTime) / duration);
    const p = ease(progress);
    const point = ambientPathPoint(path, p);
    const a = ambientPathPoint(path, p - .001), b = ambientPathPoint(path, p + .001);
    const yaw = Math.atan2(b.y - a.y, b.x - a.x);
    const deck = { x: point.x - 7 * Math.cos(yaw), y: point.y - 7 * Math.sin(yaw) };
    const load = ease(clamp((Math.min(t, remaining) - .45) / 1.25));
    const pier = t < dockTime ? from.pier : to.pier;
    const parcel = mix(pier, deck, load);
    return {
      point, yaw, parcel, lift: 8 * Math.sin(Math.PI * load),
      wake: Math.sin(Math.PI * progress), opacity: clamp(Math.min(t, remaining) / .4),
    };
  }
  return null;
}
