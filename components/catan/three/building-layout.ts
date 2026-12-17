import type { Point } from "./pieces-model";

type Building = "settlement" | "city";

// Shared by the models, smoke anchors and SVG targets. Keep the 2D board
// free of runtime imports from Three.js.
export const buildingScale: Record<Building, Point> = {
  settlement: [1.17, 1.08, 1.03],
  city: [1.37, 1.42, 1.30],
};

// Local pane centers shared by the painted models and the night projectors.
export const towerWindow: Point = [-9.7, 9.5, 9.3];
export function facade(kind: Building) {
  const x = kind === "city" ? 5 : 0;
  const half = kind === "city" ? 7 : 8;
  const front = (side: number): Point => [x + side * (half - 3), 7.5, 7.4];
  const flank = (side: number): Point => [x + half + .4, 7.5, side * 3];
  return { x, half, front, flank };
}

// Project height onto the board plane. Leave the space beside the tower
// free so that the larger city does not swallow taps on the next field.
export function buildingTarget(x: number, y: number, city: boolean, diameter: number, elevation: number) {
  if (!elevation) {
    const size = Math.max(city ? 56 : 44, diameter);
    return { body: { x: x - size / 2, y: y - 6 - size / 2, width: size, height: size } };
  }
  const rise = buildingScale[city ? "city" : "settlement"][1] / Math.tan(elevation);
  const top = 11 + (city ? 22 : 24) * rise;
  const bottom = city ? 26 : 18;
  const width = Math.max(city ? 62 : 46, diameter);
  const height = Math.max(top + bottom, diameter);
  const body = { x: x - width / 2, y: y + (bottom - top - height) / 2, width, height };
  const tower = city ? { x: x - 45, y: y - 5 - 44 * rise, width: 47, height: 7 + 27 * rise } : undefined;
  return { body, tower };
}
