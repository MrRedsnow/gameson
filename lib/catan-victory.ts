import type { CatanView } from "./catan";
import type { BoardCamera, ScreenPoint } from "./catan-camera";

export const VICTORY_TOUR_MS = 3600;

// Approach the winner's most central city from the direction of their other
// buildings. Prefer a settlement if they won without upgrading any houses.
export function victoryLandmarks({ winner, board }: CatanView) {
  const sites = board.vertices.filter(v => winner && v.owner === winner && v.building);
  if (!sites.length) return null;
  const center = { x: 0, y: 0 };
  for (const site of sites) {
    center.x += site.x / sites.length;
    center.y += site.y / sites.length;
  }
  const cities = sites.filter(site => site.building === "city");
  const distance = (v: ScreenPoint) => Math.hypot(v.x - center.x, v.y - center.y);
  const favorite = (cities.length ? cities : sites).reduce((a, b) => distance(a) < distance(b) ? a : b);
  return { center, focus: { x: favorite.x, y: favorite.y - 12 } };
}

export function victoryCamera(start: BoardCamera, path: { center: ScreenPoint; focus: ScreenPoint }, progress: number): BoardCamera {
  if (progress <= 0 || progress >= 1) return start;
  const ease = (n: number) => n * n * (3 - 2 * n);
  const approach = ease(Math.min(1, progress / .55));
  const leave = ease(Math.max(0, (progress - .68) / .32));
  const t = approach * (1 - leave);
  const pan = ease(Math.min(1, progress / .65));
  const { center, focus } = path;
  const mix = (a: number, b: number, n: number) => a + (b - a) * n;
  return {
    x: mix(start.x, mix(center.x, focus.x, pan) - 48 * (1 - pan), t),
    y: mix(start.y, mix(center.y, focus.y, pan), t),
    zoom: mix(start.zoom, 2.45, t),
  };
}
