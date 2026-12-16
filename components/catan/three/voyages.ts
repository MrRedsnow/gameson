import type { Board } from "@/lib/catan";
import {
  ambientHarborExclusions, ambientSailboatHeading, pointInAmbientBounds,
  type AmbientBounds, type AmbientPoint,
} from "@/lib/catan-ambient";

// Relative hull size, rounded up to clear the rigging on both tacks.
export const SAILBOAT_SCALE = .62;

// Clip a course to one axis of the visible sea. Coordinates along the
// course are distances from its closest point to the island centre.
function span(origin: number, direction: number, low: number, high: number) {
  if (Math.abs(direction) < 1e-8) return origin < low || origin > high ? null : [-Infinity, Infinity];
  const a = (low - origin) / direction, b = (high - origin) / direction;
  return [Math.min(a, b), Math.max(a, b)];
}

function courses(board: Board, bounds: AmbientBounds, pirate: boolean, inset: number) {
  const scale = pirate ? 1 : SAILBOAT_SCALE;
  const frame = {
    x: bounds.x + 42 * scale, y: bounds.y + 62 * scale + inset,
    width: bounds.width - 84 * scale, height: bounds.height - 104 * scale - inset * 2,
  };
  const candidates: { path: AmbientPoint[]; length: number }[] = [];
  if (frame.width <= 0 || frame.height <= 0) return candidates;
  const harbors = ambientHarborExclusions(board, "3d");
  for (let i = 0; i < 32; ++i) {
    const angle = i * Math.PI / 16;
    const nx = Math.cos(angle), ny = Math.sin(angle);
    const project = (p: AmbientPoint) => p.x * nx + p.y * ny;
    // Keep every control point seaward of this line, so the entire curve
    // clears the coast, moored boats and labels. Allow for the fan of the
    // wake through a turn, and the mast projecting north across the water.
    const shore = Math.max(...board.vertices.map(project)) + 12;
    const port = Math.max(...harbors.map(h => project(h.point) + h.radius));
    const radius = Math.max(shore, port) + Math.max(37, ny * 58) * scale;
    const xs = span(nx * radius, -ny, frame.x, frame.x + frame.width);
    const ys = span(ny * radius, nx, frame.y, frame.y + frame.height);
    if (!xs || !ys) continue;
    const start = Math.max(xs[0], ys[0]), end = Math.min(xs[1], ys[1]);
    const length = Math.min(end - start, pirate ? 460 : 350);
    if (length < 90 * scale) continue;
    const middle = Math.max(start + length / 2, Math.min(0, end - length / 2));
    const at = (t: number, bend = 0) => {
      const offset = middle + length * (t - .5);
      return { x: nx * (radius + bend) - ny * offset, y: ny * (radius + bend) + nx * offset };
    };
    let bend = length * .09;
    while (bend > 0 && (!pointInAmbientBounds(at(1 / 3, bend), frame) || !pointInAmbientBounds(at(2 / 3, bend), frame))) {
      bend = bend > 1 ? bend * .5 : 0;
    }
    candidates.push({ length, path: [at(0), at(1 / 3, bend), at(2 / 3, bend), at(1)] });
  }
  return candidates;
}

/** Free headings and a shallow turn let a 3D hull follow the coast even
 * where a full square of painted ship artwork wouldn't fit. */
export function voyage(board: Board, bounds: AmbientBounds, pirate: boolean, random: () => number) {
  // Prefer water away from the top and bottom controls. If the island fills
  // the view, allow the full frame without relaxing any coastal clearances.
  let candidates = courses(board, bounds, pirate, bounds.height * .08);
  if (!candidates.length) candidates = courses(board, bounds, pirate, 0);
  if (!candidates.length) return null;
  // Prefer a long crossing but vary the side of the island and the tack.
  const longest = Math.max(...candidates.map(c => c.length));
  const choices = candidates.filter(c => c.length >= longest * .7);
  const { path, length } = choices[Math.floor(random() * choices.length)];
  if (random() < .5) path.reverse();
  const duration = Math.round(1000 * length / (pirate ? 18 : 20));
  return { path, pathKind: "bezier" as const, heading: ambientSailboatHeading(path), duration };
}
