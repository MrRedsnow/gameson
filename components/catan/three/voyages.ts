import type { Board } from "@/lib/catan";
import {
  ambientHarborExclusions, ambientSailboatHeading, pointInAmbientBounds,
  type AmbientBounds, type AmbientPoint, type IslandEncounter, type SeaCreatureKind,
} from "@/lib/catan-ambient";

// Relative hull size, rounded up to clear the rigging on both tacks.
export const SAILBOAT_SCALE = .62;

// World-space margins include raised heads, jumping dolphins and the
// outermost spray. They protect the full animation throughout each turn.
type Passage = {
  margin: number; top: number; beam: number; height: number; minLength: number; maxLength: number;
};
type WildlifePassage = Passage & { speed: number; minimumSeconds: number };
const monster = { margin: 50, top: 78, beam: 42, height: 66, minLength: 60, maxLength: 240, speed: 20, minimumSeconds: 9 };
type CoastalWildlife = "dolphin" | SeaCreatureKind | IslandEncounter;
const encounters: Record<CoastalWildlife, WildlifePassage> = {
  dolphin: { margin: 38, top: 65, beam: 35, height: 55, minLength: 85, maxLength: 224, speed: 28, minimumSeconds: 6 },
  leviathan: monster, sea_serpent: monster,
  sea_turtle: { margin: 38, top: 50, beam: 36, height: 41, minLength: 74, maxLength: 168, speed: 14, minimumSeconds: 10 },
  flying_fish: { margin: 47, top: 65, beam: 40, height: 56, minLength: 86, maxLength: 256, speed: 32, minimumSeconds: 6 },
  kraken: { margin: 43, top: 70, beam: 41, height: 58, minLength: 65, maxLength: 156, speed: 13, minimumSeconds: 9 },
  penguins: { margin: 47, top: 64, beam: 37, height: 52, minLength: 84, maxLength: 204, speed: 17, minimumSeconds: 9 },
};

// Clip a course to one axis of the visible sea. Coordinates along the
// course are distances from its closest point to the island centre.
function span(origin: number, direction: number, low: number, high: number) {
  if (Math.abs(direction) < 1e-8) return origin < low || origin > high ? null : [-Infinity, Infinity];
  const a = (low - origin) / direction, b = (high - origin) / direction;
  return [Math.min(a, b), Math.max(a, b)];
}

function courses(board: Board, bounds: AmbientBounds, passage: Passage, inset: number) {
  const { margin, top, beam, height, minLength, maxLength } = passage;
  const frame = {
    x: bounds.x + margin, y: bounds.y + top + inset,
    width: bounds.width - 2 * margin, height: bounds.height - top - margin - inset * 2,
  };
  const candidates: { path: AmbientPoint[]; length: number }[] = [];
  if (frame.width <= 0 || frame.height <= 0) return candidates;
  const harbors = ambientHarborExclusions(board, "3d");
  const directions = inset === 0 ? 96 : 32;
  for (let i = 0; i < directions; ++i) {
    const angle = i * 2 * Math.PI / directions;
    const nx = Math.cos(angle), ny = Math.sin(angle);
    const project = (p: AmbientPoint) => p.x * nx + p.y * ny;
    // Keep every control point seaward of this line, so the entire curve
    // clears the coast, moored boats and labels. Allow for the fan of the
    // wake through a turn, and the mast projecting north across the water.
    const shore = Math.max(...board.vertices.map(project)) + 12;
    const port = Math.max(...harbors.map(h => project(h.point) + h.radius));
    const radius = Math.max(shore, port) + Math.max(beam, ny * height);
    const xs = span(nx * radius, -ny, frame.x, frame.x + frame.width);
    const ys = span(ny * radius, nx, frame.y, frame.y + frame.height);
    if (!xs || !ys) continue;
    const start = Math.max(xs[0], ys[0]), end = Math.min(xs[1], ys[1]);
    const length = Math.min(end - start, maxLength);
    if (length < minLength) continue;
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

function pickCourse(board: Board, bounds: AmbientBounds, passage: Passage, random: () => number, swimming: boolean) {
  // Prefer water away from the top and bottom controls. If the island fills
  // the view, allow the full frame without relaxing any coastal clearances.
  let candidates = courses(board, bounds, passage, bounds.height * .08);
  if (!candidates.length) candidates = courses(board, bounds, passage, 0);
  if (!candidates.length) return null;
  // A side view keeps a leaping animal's head clear of its own tail.
  if (swimming) {
    const profiles = candidates.filter(({ path, length }) => Math.abs(path[3].x - path[0].x) >= .55 * length);
    if (profiles.length) candidates = profiles;
  }
  // Prefer a long crossing but vary the side of the island and the tack.
  const longest = Math.max(...candidates.map(c => c.length));
  const choices = candidates.filter(c => c.length >= longest * .7);
  const chosen = choices[Math.floor(random() * choices.length)];
  if (random() < .5) chosen.path.reverse();
  return chosen;
}

export function voyage(board: Board, bounds: AmbientBounds, pirate: boolean, random: () => number) {
  const scale = pirate ? 1 : SAILBOAT_SCALE;
  const course = pickCourse(board, bounds, {
    margin: 42 * scale, top: 62 * scale, beam: 37 * scale, height: 58 * scale,
    minLength: 90 * scale, maxLength: pirate ? 460 : 350,
  }, random, false);
  if (!course) return null;
  const { path, length } = course;
  // Keep the full offshore course on wide displays without tying up the
  // shared passage for half a minute while the next animal waits.
  const duration = Math.min(pirate ? 18_000 : 14_000, Math.round(1000 * length / (pirate ? 18 : 20)));
  return { path, pathKind: "bezier" as const, heading: ambientSailboatHeading(path), duration };
}

export function swim(board: Board, bounds: AmbientBounds, kind: CoastalWildlife, random: () => number) {
  const passage = encounters[kind];
  const course = pickCourse(board, bounds, passage, random, true);
  if (!course) return null;
  // Leave time for the leaps and dives even in narrow stretches of water.
  const seconds = Math.max(passage.minimumSeconds, course.length / passage.speed);
  return { path: course.path, pathKind: "bezier" as const, duration: Math.round(seconds * 1000) };
}
