import type { Board, CatanView, Vertex } from "./catan";
import { pointInPolygon, segmentDistance, type AmbientPoint } from "./catan-geometry";
import { HARBOR_BOAT_CLEARANCE, harborLayouts, type HarborView } from "./catan-harbor";

export { pointInPolygon, segmentDistance, type AmbientPoint } from "./catan-geometry";
export type AmbientBounds = AmbientPoint & { width: number; height: number; harborView?: HarborView };
export type WildlifeKind = "ore_wildlife" | "clay_wildlife" | "grain_wildlife" | "forest_wildlife";
export type SeaCreatureKind = "leviathan" | "sea_serpent";
const ICE_ACTOR_KINDS = ["ice_skater", "dog_sled", "ice_sailboat"] as const;
export type IceActorKind = typeof ICE_ACTOR_KINDS[number];
const ISLAND_ENCOUNTERS = ["sea_turtle", "flying_fish", "kraken", "penguins"] as const;
export type IslandEncounter = typeof ISLAND_ENCOUNTERS[number];
type SharedKind = "gull" | "forest_bird" | "butterfly" | "dolphin" | "sailboat" | "pirate_ship" | "desert_dust" | "sheep" | "pedestrian" | "smoke" | "wind" | WildlifeKind | SeaCreatureKind | IceActorKind;
export type AmbientKind = SharedKind | IslandEncounter;
export type WildlifeSpecies = "deer" | "stag" | "fox" | "boar" | "salamander" | "toad" | "newt" | "hare" | "field_mouse" | "pheasant" | "squirrel" | "badger" | "hedgehog";
export type AmbientGame = Pick<CatanView, "id" | "board" | "robberHex">;
export type AmbientScene = {
  id: string; kind: AmbientKind; startedAt: number; duration: number;
  point?: AmbientPoint; path?: AmbientPoint[]; pathKind?: "bezier" | "polyline"; hexId?: number; sheepIndex?: number;
  roadEdges?: number[]; windFields?: number[]; wildlifeSpecies?: WildlifeSpecies; heading?: number; vertexId?: number;
};
type AmbientPlan = Omit<AmbientScene, "id" | "startedAt" | "duration" | "kind"> & { duration?: number };
type AmbientTiming = { first: readonly [number, number]; repeat: readonly [number, number] };

export function isAmbientSeaCreatureKind(kind: AmbientKind): kind is SeaCreatureKind { return kind === "leviathan" || kind === "sea_serpent"; }
export function isIslandEncounter(kind: AmbientKind): kind is IslandEncounter {
  return ISLAND_ENCOUNTERS.some(encounter => encounter === kind);
}
export function isAmbientIceActor(kind: AmbientKind): kind is IceActorKind | "penguins" {
  return kind === "ice_skater" || kind === "dog_sled" || kind === "ice_sailboat" || kind === "penguins";
}

const RARE_SEA_INTERVAL = [150_000, 240_000] as const;
const RARE_SEA_FIRST_INTERVAL = [45_000, 70_000] as const;
const WINTER_SMOKE_INTERVAL = [5000, 7200] as const;
const WINTER_SMOKE_FIRST_INTERVAL = [1200, 2000] as const;
export const AMBIENT_INTERVALS: Record<SharedKind, readonly [number, number]> = {
  gull: [10_000, 18_000], forest_bird: [12_000, 24_000], butterfly: [12_000, 24_000],
  dolphin: [18_000, 32_000], sheep: [6_000, 12_000], pedestrian: [8000, 14_000],
  smoke: [6000, 10_000], wind: [16_000, 28_000],
  sailboat: [90_000, 150_000], desert_dust: [60_000, 100_000],
  pirate_ship: RARE_SEA_INTERVAL, leviathan: RARE_SEA_INTERVAL, sea_serpent: RARE_SEA_INTERVAL,
  ore_wildlife: [16_000, 28_000], clay_wildlife: [16_000, 28_000],
  grain_wildlife: [16_000, 28_000], forest_wildlife: [16_000, 28_000],
  ice_skater: [32_000, 44_000], dog_sled: [36_000, 48_000], ice_sailboat: [39_000, 53_000],
};
export const AMBIENT_FIRST_INTERVALS: Record<SharedKind, readonly [number, number]> = {
  gull: [2000, 4000], forest_bird: [5000, 8000], butterfly: [6000, 10_000],
  dolphin: [7000, 12_000], sheep: [1000, 3000], pedestrian: [1000, 2000],
  smoke: [3000, 5000], wind: [8000, 12_000],
  sailboat: [30_000, 50_000], desert_dust: [20_000, 35_000],
  pirate_ship: RARE_SEA_FIRST_INTERVAL, leviathan: RARE_SEA_FIRST_INTERVAL, sea_serpent: RARE_SEA_FIRST_INTERVAL,
  ore_wildlife: [6000, 12_000], clay_wildlife: [6000, 12_000],
  grain_wildlife: [6000, 12_000], forest_wildlife: [6000, 12_000],
  ice_skater: [3400, 4900], dog_sled: [14_000, 17_000], ice_sailboat: [22_000, 26_000],
};
const INDEPENDENT_KINDS = (Object.keys(AMBIENT_INTERVALS) as AmbientKind[]).filter((kind) => !isAmbientSeaCreatureKind(kind) && !isAmbientIceActor(kind));
export const AMBIENT_DURATIONS: Record<AmbientKind, number> = {
  gull: 18_000, forest_bird: 7000, butterfly: 6500, dolphin: 8000,
  sailboat: 30_000, desert_dust: 8000,
  pirate_ship: 40_000, leviathan: 18_000, sea_serpent: 18_000,
  sea_turtle: 14_000, flying_fish: 8000, kraken: 14_000, penguins: 12_000,
  sheep: 6000, pedestrian: 8500, smoke: 4500, wind: 8500,
  ore_wildlife: 8000, clay_wildlife: 7500,
  grain_wildlife: 7500, forest_wildlife: 8000,
  ice_skater: 9000, dog_sled: 8000, ice_sailboat: 10_000,
};
/** Geometry protects the full square atlas cell, including both walking poses. */
export const AMBIENT_WILDLIFE_BOB = .6;
export const AMBIENT_WILDLIFE_SPRITES: Record<WildlifeSpecies, { atlas: "wildlife" | "field-forest"; cells: readonly [number, number]; size: number; viewBoxes?: readonly [string, string] }> = {
  deer: { atlas: "wildlife", cells: [0, 1], size: 26 }, stag: { atlas: "wildlife", cells: [2, 3], size: 26 },
  fox: { atlas: "wildlife", cells: [4, 5], size: 24 }, boar: { atlas: "wildlife", cells: [6, 7], size: 24 },
  salamander: { atlas: "wildlife", cells: [8, 9], size: 24 }, toad: { atlas: "wildlife", cells: [10, 11], size: 22 }, newt: { atlas: "wildlife", cells: [12, 13], size: 24 },
  hare: { atlas: "field-forest", cells: [0, 1], size: 24 }, field_mouse: { atlas: "field-forest", cells: [2, 3], size: 22 },
  pheasant: { atlas: "field-forest", cells: [4, 5], size: 26 }, squirrel: { atlas: "field-forest", cells: [6, 7], size: 24 },
  // The badger's nose slightly exceeds the regular cell; matched square crops
  // include both complete poses without admitting the neighboring sprites.
  badger: { atlas: "field-forest", cells: [8, 9], size: 24, viewBoxes: ["0 198 104 104", "102 198 104 104"] }, hedgehog: { atlas: "field-forest", cells: [10, 11], size: 22 },
};
const WILDLIFE_TERRAINS: Record<WildlifeKind, { resource: Board["hexes"][number]["resource"]; species: readonly WildlifeSpecies[] }> = {
  ore_wildlife: { resource: "ore", species: ["deer", "stag", "fox", "boar"] },
  clay_wildlife: { resource: "brick", species: ["salamander", "toad", "newt"] },
  grain_wildlife: { resource: "grain", species: ["hare", "field_mouse", "pheasant"] },
  forest_wildlife: { resource: "wood", species: ["squirrel", "badger", "hedgehog"] },
};
export function isAmbientWildlifeKind(kind: AmbientKind): kind is WildlifeKind { return Object.hasOwn(WILDLIFE_TERRAINS, kind); }
export const AMBIENT_DOLPHIN_SIZE = 40;
// Sprite corner radius, the sea mask's 11-unit coast exclusion and rounding reserve.
export const AMBIENT_DOLPHIN_CLEARANCE = Math.ceil(Math.hypot(AMBIENT_DOLPHIN_SIZE / 2, AMBIENT_DOLPHIN_SIZE * .72)) + 12;
export const AMBIENT_DOLPHIN_JUMP = 10;
export const AMBIENT_SAILBOAT_SIZE = 44;
export const AMBIENT_SAILBOAT_WAKE = 16;
export const AMBIENT_PIRATE_SHIP_SIZE = 88;
export const AMBIENT_PIRATE_SHIP_WAKE = 32;
export const AMBIENT_ICE_ACTOR_SIZES: Record<IceActorKind, number> = { ice_skater: 27, dog_sled: 54, ice_sailboat: 46 };
export const AMBIENT_DESERT_DUST_WIDTH = 30;
export const AMBIENT_DESERT_DUST_HEIGHT = 10;
type CreateArtworkImage = () => Pick<HTMLImageElement, "src" | "onload" | "onerror">;
export function preloadBoardImages(sources: readonly string[], onReady: (ready: boolean) => void, createImage: CreateArtworkImage = () => new Image()) {
  const images = sources.map(() => createImage()); const loaded = sources.map(() => false);
  let failed = false; let disposed = false;
  images.forEach((image, index) => {
    image.onload = () => { loaded[index] = true; if (!disposed && !failed && loaded.every(Boolean)) onReady(true); };
    image.onerror = () => { if (!disposed && !failed) onReady(false); failed = true; };
    image.src = sources[index];
  });
  return () => { disposed = true; images.forEach((image) => { image.onload = null; image.onerror = null; }); };
}
/** The painted sheep stay available unless both replacement layers have loaded. */
export function preloadAmbientArtwork(onReady: (ready: boolean) => void, createImage?: CreateArtworkImage, pastureSrc = "/catan/pasture-v2.png") {
  return preloadBoardImages([pastureSrc, "/catan/ambient-atlas-v1.png"], onReady, createImage);
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const distance = (a: AmbientPoint, b: AmbientPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const choose = <T,>(items: readonly T[], random: () => number): T | undefined => items[Math.min(items.length - 1, Math.floor(random() * items.length))];

function chimneyPoint(vertex: Vertex | undefined) {
  if (!vertex?.owner || !vertex.building) return null;
  // The atlas chimneys include BuildingPiece's +11-unit structure offset.
  const city = vertex.building === "city";
  return { x: vertex.x - (city ? 2 : 4.75), y: vertex.y - (city ? 30.25 : 18.4) };
}

/** Stable local decoration never consumes the game's random source or private hand. */
export function ambientRandom(seed: string) {
  let value = 2166136261;
  for (let i = 0; i < seed.length; i++) value = Math.imul(value ^ seed.charCodeAt(i), 16777619);
  return () => { value += 0x6D2B79F5; let next = value; next = Math.imul(next ^ next >>> 15, next | 1); next ^= next + Math.imul(next ^ next >>> 7, next | 61); return ((next ^ next >>> 14) >>> 0) / 4294967296; };
}

export function ambientBounds(viewBox: string): AmbientBounds | null {
  const parts = viewBox.trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value)) || parts[2] <= 0 || parts[3] <= 0) return null;
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}
export function pointInAmbientBounds(point: AmbientPoint, bounds: AmbientBounds, padding = 0) {
  return point.x >= bounds.x + padding && point.x <= bounds.x + bounds.width - padding && point.y >= bounds.y + padding && point.y <= bounds.y + bounds.height - padding;
}
export function harborAmbientPoint(board: Board, edgeId: number) {
  const edge = board.edges[edgeId]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
  return { x: (a.x + b.x) / 2 * 1.29, y: (a.y + b.y) / 2 * 1.29 };
}
/** Keep rendered sea masks and dolphin geometry aligned with both harbor layers. */
export function ambientHarborExclusions(board: Board, view: HarborView = "2d") {
  const ports = harborLayouts(board, view);
  return board.harbors.flatMap((harbor, index) => [
    { point: harborAmbientPoint(board, harbor.edge), radius: 36, edgeId: harbor.edge, kind: "label" as const },
    { point: ports[index].boat, radius: Math.max(36, HARBOR_BOAT_CLEARANCE), edgeId: harbor.edge, kind: "boat" as const },
  ]);
}
export function ambientSeaPoint(board: Board, bounds: AmbientBounds, point: AmbientPoint, padding = 15) {
  if (!pointInAmbientBounds(point, bounds, padding)) return false;
  for (const hex of board.hexes) if (pointInPolygon(point, hex.vertices.map((id) => board.vertices[id]))) return false;
  for (const edge of board.edges) if (edge.hexes.length === 1 && segmentDistance(point, board.vertices[edge.a], board.vertices[edge.b]) < padding) return false;
  return ambientHarborExclusions(board, bounds.harborView).every((harbor) => distance(point, harbor.point) >= padding + harbor.radius);
}

export function ambientPathPoint(points: readonly AmbientPoint[], t: number, pathKind: AmbientScene["pathKind"] = points.length === 4 ? "bezier" : "polyline"): AmbientPoint {
  const p = Math.max(0, Math.min(1, t));
  if (points.length === 4 && pathKind === "bezier") {
    const u = 1 - p; const factors = [u ** 3, 3 * u * u * p, 3 * u * p * p, p ** 3];
    return { x: points.reduce((sum, point, i) => sum + point.x * factors[i], 0), y: points.reduce((sum, point, i) => sum + point.y * factors[i], 0) };
  }
  if (!points.length) return { x: 0, y: 0 };
  if (points.length === 1) return { ...points[0] };
  const lengths = points.slice(1).map((point, i) => distance(points[i], point));
  const total = lengths.reduce((sum, length) => sum + length, 0); let remaining = total * p;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] || i === lengths.length - 1) return { x: lerp(points[i].x, points[i + 1].x, lengths[i] ? remaining / lengths[i] : 0), y: lerp(points[i].y, points[i + 1].y, lengths[i] ? remaining / lengths[i] : 0) };
    remaining -= lengths[i];
  }
  return { ...points[points.length - 1] };
}
export function ambientPath(points: readonly AmbientPoint[], pathKind: AmbientScene["pathKind"] = points.length === 4 ? "bezier" : "polyline") {
  if (!points.length) return "";
  const pair = (point: AmbientPoint) => `${point.x.toFixed(3)} ${point.y.toFixed(3)}`;
  return `M${pair(points[0])}${points.length === 4 && pathKind === "bezier" ? `C${points.slice(1).map(pair).join(" ")}` : points.slice(1).map((point) => `L${pair(point)}`).join("")}`;
}
export function ambientPolylineLength(points: readonly AmbientPoint[]) { return points.slice(1).reduce((sum, point, index) => sum + distance(points[index], point), 0); }
export const AMBIENT_WALK_SPEED = 20;
export const AMBIENT_WALK_REST = 1200;
export function ambientSceneDuration(kind: AmbientKind, details: AmbientPlan) {
  if (details.duration !== undefined) return details.duration;
  // Even a single starting road gives a villager enough time to be noticed.
  return kind === "pedestrian" && details.path ? Math.max(7000, Math.round(ambientPolylineLength(details.path) / AMBIENT_WALK_SPEED * 1000) + AMBIENT_WALK_REST) : AMBIENT_DURATIONS[kind];
}

function segmentHitsRectangle(a: AmbientPoint, b: AmbientPoint, bounds: AmbientBounds) {
  let lower = 0; let upper = 1; const dx = b.x - a.x; const dy = b.y - a.y;
  if (Math.abs(dx) < 1e-9) { if (a.x < bounds.x || a.x > bounds.x + bounds.width) return false; }
  else {
    const first = (bounds.x - a.x) / dx; const second = (bounds.x + bounds.width - a.x) / dx;
    lower = Math.max(lower, Math.min(first, second)); upper = Math.min(upper, Math.max(first, second));
    if (lower > upper) return false;
  }
  if (Math.abs(dy) < 1e-9) { if (a.y < bounds.y || a.y > bounds.y + bounds.height) return false; }
  else {
    const first = (bounds.y - a.y) / dy; const second = (bounds.y + bounds.height - a.y) / dy;
    lower = Math.max(lower, Math.min(first, second)); upper = Math.min(upper, Math.max(first, second));
    if (lower > upper) return false;
  }
  return true;
}
type DolphinGeometry = {
  coast: { a: AmbientPoint; b: AmbientPoint }[]; harbors: ReturnType<typeof ambientHarborExclusions>;
  land: { bounds: AmbientBounds; polygon: AmbientPoint[] }[];
};
function publicBoardGeometryKey(board: Board, view: HarborView = "2d") {
  return `${view}|${board.vertices.map((vertex) => `${vertex.x},${vertex.y}`).join(";")}|${board.hexes.map((hex) => `${hex.x},${hex.y}:${hex.vertices.join(",")}`).join(";")}|${board.edges.filter((edge) => edge.hexes.length === 1).map((edge) => `${edge.a},${edge.b},${edge.hexes[0]}`).join(";")}|${board.harbors.map((harbor) => harbor.edge).join(",")}`;
}
const dolphinGeometryCache = new Map<string, DolphinGeometry>();
function dolphinGeometry(board: Board, view: HarborView = "2d"): DolphinGeometry {
  const key = publicBoardGeometryKey(board, view); const saved = dolphinGeometryCache.get(key); if (saved) return saved;
  const geometry = {
    coast: board.edges.filter((edge) => edge.hexes.length === 1).map((edge) => ({ a: { x: board.vertices[edge.a].x, y: board.vertices[edge.a].y }, b: { x: board.vertices[edge.b].x, y: board.vertices[edge.b].y } })),
    harbors: ambientHarborExclusions(board, view),
    land: board.hexes.map((hex) => {
      const polygon = hex.vertices.map((id) => ({ x: board.vertices[id].x, y: board.vertices[id].y }));
      const x = Math.min(...polygon.map((point) => point.x)); const y = Math.min(...polygon.map((point) => point.y));
      return { polygon, bounds: { x, y, width: Math.max(...polygon.map((point) => point.x)) - x, height: Math.max(...polygon.map((point) => point.y)) - y } };
    }),
  };
  if (dolphinGeometryCache.size >= 12) dolphinGeometryCache.delete(dolphinGeometryCache.keys().next().value!);
  dolphinGeometryCache.set(key, geometry); return geometry;
}
function seaRectangleClear(geometry: DolphinGeometry, bounds: AmbientBounds, sprite: AmbientBounds, coastPadding: number) {
  if ([sprite.x, sprite.y, sprite.width, sprite.height, coastPadding].some((value) => !Number.isFinite(value)) || sprite.width <= 0 || sprite.height <= 0 || coastPadding < 0) return false;
  if (!pointInAmbientBounds(sprite, bounds, 1) || !pointInAmbientBounds({ x: sprite.x + sprite.width, y: sprite.y + sprite.height }, bounds, 1)) return false;
  // The expanded rectangle excludes the painted sea mask's 11-unit coastal
  // band plus a reserve; slab intersection checks the entire edge, not corners.
  const coastGuard = { x: sprite.x - coastPadding, y: sprite.y - coastPadding, width: sprite.width + coastPadding * 2, height: sprite.height + coastPadding * 2 };
  const clearsHarbors = geometry.harbors.every((harbor) => {
    const harborPoint = harbor.point;
    const dx = Math.max(sprite.x - harborPoint.x, 0, harborPoint.x - sprite.x - sprite.width);
    const dy = Math.max(sprite.y - harborPoint.y, 0, harborPoint.y - sprite.y - sprite.height);
    return Math.hypot(dx, dy) >= harbor.radius + 1;
  });
  if (!clearsHarbors) return false;
  for (const edge of geometry.coast) if (segmentHitsRectangle(edge.a, edge.b, coastGuard)) return false;
  const point = { x: sprite.x + sprite.width / 2, y: sprite.y + sprite.height / 2 };
  for (const hex of geometry.land) if (pointInAmbientBounds(point, hex.bounds) && pointInPolygon(point, hex.polygon)) return false;
  return true;
}
/** A complete decoration envelope must stay in water, not only its centre. */
export function ambientSeaRectangle(board: Board, bounds: AmbientBounds, rectangle: AmbientBounds, coastPadding = 12) {
  return seaRectangleClear(dolphinGeometry(board, bounds.harborView), bounds, rectangle, coastPadding);
}
function dolphinPosition(geometry: DolphinGeometry, bounds: AmbientBounds, point: AmbientPoint) {
  return seaRectangleClear(geometry, bounds, { x: point.x - AMBIENT_DOLPHIN_SIZE / 2, y: point.y - AMBIENT_DOLPHIN_SIZE * .72, width: AMBIENT_DOLPHIN_SIZE, height: AMBIENT_DOLPHIN_SIZE }, 12);
}
/** Full axis-aligned sprite rectangle; its horizontal mirror has identical bounds. */
export function ambientDolphinPosition(board: Board, bounds: AmbientBounds, point: AmbientPoint) { return dolphinPosition(dolphinGeometry(board, bounds.harborView), bounds, point); }
/** Sample the complete sprite and airborne arc more finely than the clearance reserve. */
export function validDolphinPath(board: Board, bounds: AmbientBounds, points: readonly AmbientPoint[]) {
  return dolphinPathClear(dolphinGeometry(board, bounds.harborView), bounds, points);
}
function dolphinPathClear(geometry: DolphinGeometry, bounds: AmbientBounds, points: readonly AmbientPoint[]) {
  if (points.length !== 4 || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return false;
  const polygonLength = points.slice(1).reduce((sum, point, i) => sum + distance(points[i], point), 0);
  const steps = Math.max(80, Math.ceil((polygonLength * 3 + Math.PI * AMBIENT_DOLPHIN_JUMP) / 1.5));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps; const point = ambientPathPoint(points, t);
    if (!dolphinPosition(geometry, bounds, point) || !dolphinPosition(geometry, bounds, { ...point, y: point.y - Math.sin(t * Math.PI) * AMBIENT_DOLPHIN_JUMP })) return false;
  }
  return true;
}
// Transport snapshots recreate Board objects. Cache by public geometry rather
// than identity, excluding owners/resources so ordinary turns keep the pool.
const dolphinRouteCache = new Map<string, AmbientPoint[][]>();
function dolphinRoutes(board: Board, bounds: AmbientBounds): AmbientPoint[][] {
  const geometry = publicBoardGeometryKey(board, bounds.harborView);
  const key = `${geometry}|${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}`;
  const saved = dolphinRouteCache.get(key); if (saved) return saved;
  const coast = board.edges.filter((edge) => edge.hexes.length === 1);
  const prepared = dolphinGeometry(board, bounds.harborView);
  const candidate = (edge: Board["edges"][number], offset: number, length: number) => {
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
    const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const outwardLength = Math.hypot(midpoint.x, midpoint.y) || 1;
    const outward = { x: midpoint.x / outwardLength, y: midpoint.y / outwardLength };
    const tangent = { x: -outward.y, y: outward.x };
    const center = { x: midpoint.x + outward.x * offset, y: midpoint.y + outward.y * offset };
    return [
      { x: center.x - tangent.x * length / 2, y: center.y - tangent.y * length / 2 },
      { x: center.x - tangent.x * length / 6 + outward.x * 8, y: center.y - tangent.y * length / 6 + outward.y * 8 },
      { x: center.x + tangent.x * length / 6 + outward.x * 8, y: center.y + tangent.y * length / 6 + outward.y * 8 },
      { x: center.x + tangent.x * length / 2, y: center.y + tangent.y * length / 2 },
    ];
  };
  const routes: AmbientPoint[][] = [];
  for (const edge of coast) {
    let found: AmbientPoint[] | undefined;
    for (const offset of [52, 58, 64, 70, 76, 82, 88, 94, 100, 106, 112, 118, 124, 130, 136]) {
      for (const length of [42, 54, 30]) {
        const points = candidate(edge, offset, length);
        if (dolphinPathClear(prepared, bounds, points)) { found = points; break; }
      }
      if (found) break;
    }
    if (found) routes.push(found);
  }
  if (dolphinRouteCache.size >= 12) dolphinRouteCache.delete(dolphinRouteCache.keys().next().value!);
  dolphinRouteCache.set(key, routes); return routes;
}
function dolphinPath(board: Board, bounds: AmbientBounds, random: () => number): AmbientPoint[] | null {
  // Choose a compass sector first, then a valid coast route. Narrow harbor gaps
  // cannot bias every fallback to the first coast edge or one repeated corner.
  const sectors = new Map<number, AmbientPoint[][]>();
  for (const path of dolphinRoutes(board, bounds)) {
    const midpoint = ambientPathPoint(path, .5); const angle = Math.atan2(midpoint.y, midpoint.x);
    const sector = Math.floor(((angle + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4));
    const paths = sectors.get(sector) ?? []; paths.push(path); sectors.set(sector, paths);
  }
  const group = choose([...sectors.values()], random); const route = group && choose(group, random);
  if (!route) return null;
  const result = route.map((point) => ({ ...point })); return random() < .5 ? result.reverse() : result;
}

/** The six atlas cells face east, south-east, south-west, west, north-west, north-east. */
export function ambientSailboatHeading(points: readonly AmbientPoint[]) {
  const start = points[0]; const end = points[points.length - 1];
  return start && end ? (Math.round(Math.atan2(end.y - start.y, end.x - start.x) / (Math.PI / 3)) + 6) % 6 : 0;
}
const SAILBOAT_STERN_ANCHORS = [[23, 69], [31, 49], [73, 49], [81, 67], [69, 72], [30, 74]] as const;
const PIRATE_STERN_ANCHORS = [[22, 75], [24, 62], [80, 62], [82, 74], [70, 77], [27, 77]] as const;
/** Painted stern positions differ from the square cell centre and the mast. */
export function ambientShipWakeAnchor(heading: number, size: number): AmbientPoint {
  const index = Number.isFinite(heading) ? (Math.round(heading) % 6 + 6) % 6 : 0;
  const [x, y] = (size >= AMBIENT_PIRATE_SHIP_SIZE ? PIRATE_STERN_ANCHORS : SAILBOAT_STERN_ANCHORS)[index];
  return { x: (x / 100 - .5) * size, y: (y / 100 - .5) * size };
}
/** A centred square sprite, two-unit bob and the whole wake behind its hull. */
export function ambientSailboatRectangle(point: AmbientPoint, heading = 0, size = AMBIENT_SAILBOAT_SIZE, wakeLength = AMBIENT_SAILBOAT_WAKE): AmbientBounds {
  const angle = heading * Math.PI / 3; const half = size / 2;
  const anchor = ambientShipWakeAnchor(heading, size);
  const wake = { x: anchor.x - Math.cos(angle) * wakeLength, y: anchor.y - Math.sin(angle) * wakeLength };
  // Includes the six-unit fanned wake, its stroke and the vertical bob.
  const fan = 8 * size / AMBIENT_SAILBOAT_SIZE;
  const left = Math.min(-half, anchor.x - fan, wake.x - fan); const right = Math.max(half, anchor.x + fan, wake.x + fan);
  const top = Math.min(-half - 2, anchor.y - fan - 2, wake.y - fan - 2); const bottom = Math.max(half + 2, anchor.y + fan + 2, wake.y + fan + 2);
  return { x: point.x + left, y: point.y + top, width: right - left, height: bottom - top };
}
export function ambientSailboatPosition(board: Board, bounds: AmbientBounds, point: AmbientPoint, heading = 0, size = AMBIENT_SAILBOAT_SIZE, wakeLength = AMBIENT_SAILBOAT_WAKE) {
  return ambientSeaRectangle(board, bounds, ambientSailboatRectangle(point, heading, size, wakeLength));
}
function seaPassageClear(geometry: DolphinGeometry, bounds: AmbientBounds, points: readonly AmbientPoint[], footprint: (point: AmbientPoint) => AmbientBounds) {
  if (points.length !== 2 || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return false;
  const [start, end] = points;
  const steps = Math.max(40, Math.ceil(distance(start, end) / 1.5));
  for (let step = 0; step <= steps; step++) {
    const t = step / steps;
    if (!seaRectangleClear(geometry, bounds, footprint({ x: lerp(start.x, end.x, t), y: lerp(start.y, end.y, t) }), 12)) return false;
  }
  return true;
}
export function validSailboatPath(board: Board, bounds: AmbientBounds, points: readonly AmbientPoint[], heading = ambientSailboatHeading(points), size = AMBIENT_SAILBOAT_SIZE, wakeLength = AMBIENT_SAILBOAT_WAKE) {
  return seaPassageClear(dolphinGeometry(board, bounds.harborView), bounds, points, (point) => ambientSailboatRectangle(point, heading, size, wakeLength));
}
export function ambientPirateShipPosition(board: Board, bounds: AmbientBounds, point: AmbientPoint, heading = 0) {
  return ambientSailboatPosition(board, bounds, point, heading, AMBIENT_PIRATE_SHIP_SIZE, AMBIENT_PIRATE_SHIP_WAKE);
}
export function validPirateShipPath(board: Board, bounds: AmbientBounds, points: readonly AmbientPoint[], heading = ambientSailboatHeading(points)) {
  return validSailboatPath(board, bounds, points, heading, AMBIENT_PIRATE_SHIP_SIZE, AMBIENT_PIRATE_SHIP_WAKE);
}
// Includes both mirrored poses, their wakes and the full motion of the artwork.
function seaCreatureRectangle(point: AmbientPoint): AmbientBounds {
  return { x: point.x - 54, y: point.y - 40, width: 108, height: 80 };
}
function iceActorRectangle(point: AmbientPoint, size: number): AmbientBounds {
  // The centred crop and its motion both have to fit on the visible ice.
  const half = size / 2 + 2;
  return { x: point.x - half, y: point.y - half, width: 2 * half, height: 2 * half };
}
const seaPassageCache = new Map<string, { path: AmbientPoint[]; heading: number }[]>();
function seaPassage(board: Board, bounds: AmbientBounds, random: () => number, actor: "sailboat" | "pirate_ship" | "sea_creature" | IceActorKind) {
  const key = `${publicBoardGeometryKey(board, bounds.harborView)}|${bounds.x}:${bounds.y}:${bounds.width}:${bounds.height}|${actor}`;
  let routes = seaPassageCache.get(key);
  if (!routes) {
    routes = [];
    const geometry = dolphinGeometry(board, bounds.harborView);
    const iceSize = actor !== "sea_creature" && isAmbientIceActor(actor) ? AMBIENT_ICE_ACTOR_SIZES[actor] : null;
    const large = actor === "pirate_ship" || actor === "sea_creature";
    const offsets = iceSize ? [58, 70, 82, 94, 106, 118, 130, 142, 154, 166]
      : actor === "sea_creature" ? [126, 146, 166, 186, 206, 226, 246, 112, 96]
      : large ? [126, 146, 166, 186, 206, 226, 246] : [74, 86, 98, 110, 122, 134, 146, 158];
    const lengths = iceSize ? [130, 106, 82, 62] : large ? [240, 200, 160, 110, 80] : [140, 110, 80, 60];
    // Larger actors favor open-water passages; small boats stay close to shore.
    const candidates = large ? lengths.flatMap((length) => offsets.map((offset) => ({ length, offset }))) : offsets.flatMap((offset) => lengths.map((length) => ({ length, offset })));
    const size = large ? AMBIENT_PIRATE_SHIP_SIZE : AMBIENT_SAILBOAT_SIZE;
    const wake = large ? AMBIENT_PIRATE_SHIP_WAKE : AMBIENT_SAILBOAT_WAKE;
    for (const edge of board.edges.filter((edge) => edge.hexes.length === 1)) {
      const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
      const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const radius = Math.hypot(midpoint.x, midpoint.y) || 1;
      const outward = { x: midpoint.x / radius, y: midpoint.y / radius };
      const tangentHeading = (Math.round(Math.atan2(outward.x, -outward.y) / (Math.PI / 3)) + 6) % 6;
      for (const heading of [tangentHeading, (tangentHeading + 3) % 6]) {
        let found: AmbientPoint[] | undefined;
        const direction = { x: Math.cos(heading * Math.PI / 3), y: Math.sin(heading * Math.PI / 3) };
        const footprint = (point: AmbientPoint) => iceSize ? iceActorRectangle(point, iceSize)
          : actor === "sea_creature" ? seaCreatureRectangle(point) : ambientSailboatRectangle(point, heading, size, wake);
        for (const { offset, length } of candidates) {
          const center = { x: midpoint.x + outward.x * offset, y: midpoint.y + outward.y * offset };
          const path = [{ x: center.x - direction.x * length / 2, y: center.y - direction.y * length / 2 }, { x: center.x + direction.x * length / 2, y: center.y + direction.y * length / 2 }];
          if (seaPassageClear(geometry, bounds, path, footprint)) { found = path; break; }
        }
        if (found) routes.push({ path: found, heading });
      }
    }
    if (seaPassageCache.size >= 12) seaPassageCache.delete(seaPassageCache.keys().next().value!);
    seaPassageCache.set(key, routes);
  }
  const sectors = new Map<number, typeof routes>();
  for (const route of routes) {
    const midpoint = ambientPathPoint(route.path, .5); const sector = (Math.floor(Math.atan2(midpoint.y, midpoint.x) / (Math.PI / 4)) + 8) % 8;
    const group = sectors.get(sector) ?? []; group.push(route); sectors.set(sector, group);
  }
  const group = choose([...sectors.values()], random); const route = group && choose(group, random);
  return route ? { path: route.path.map((point) => ({ ...point })), pathKind: "polyline" as const, heading: route.heading } : null;
}

export function ambientSheep(board: Board) {
  const offsets = [{ x: -23, y: -17 }, { x: 23, y: -19 }, { x: -23, y: 20 }, { x: 23, y: 21 }];
  return board.hexes.filter((hex) => hex.resource === "wool").flatMap((hex) => offsets.map((offset, index) => ({
    hexId: hex.id, sheepIndex: index, point: { x: hex.x + offset.x * (hex.id % 2 ? -1 : 1), y: hex.y + offset.y },
  })));
}
function wildlifeRectangle(point: AmbientPoint, size: number): AmbientBounds {
  return { x: point.x - size / 2, y: point.y - size * .72 - AMBIENT_WILDLIFE_BOB, width: size, height: size + AMBIENT_WILDLIFE_BOB };
}
function wildlifeRectangleClear(board: Board, hex: Board["hexes"][number], bounds: AmbientBounds, rectangle: AmbientBounds) {
  const polygon = hex.vertices.map((id) => board.vertices[id]);
  const corners = [
    { x: rectangle.x, y: rectangle.y }, { x: rectangle.x + rectangle.width, y: rectangle.y },
    { x: rectangle.x, y: rectangle.y + rectangle.height }, { x: rectangle.x + rectangle.width, y: rectangle.y + rectangle.height },
  ];
  if (!corners.every((point) => pointInAmbientBounds(point, bounds, 1) && pointInPolygon(point, polygon) && polygon.every((a, index) => segmentDistance(point, a, polygon[(index + 1) % polygon.length]) >= .75))) return false;
  // Protect the complete number disc, including when its centre meets the
  // middle of a sprite edge while all four sprite corners miss the disc.
  const dx = Math.max(rectangle.x - hex.x, 0, hex.x - rectangle.x - rectangle.width);
  const dy = Math.max(rectangle.y - hex.y, 0, hex.y - rectangle.y - rectangle.height);
  return Math.hypot(dx, dy) >= 18.75 - 1e-7;
}
function wildlifeRoute(kind: WildlifeKind, game: AmbientGame, bounds: AmbientBounds, random: () => number) {
  const { resource, species } = WILDLIFE_TERRAINS[kind];
  const wildlifeSpecies = choose(species, random)!;
  const size = AMBIENT_WILDLIFE_SPRITES[wildlifeSpecies].size;
  const fields = game.board.hexes.filter((hex) => hex.resource === resource && hex.id !== game.robberHex);
  const paths: { hexId: number; path: AmbientPoint[] }[] = [];
  for (const hex of fields) {
    const tracks = [
      { x: -(18.75 + size / 2), y: size * .22 + AMBIENT_WILDLIFE_BOB / 2, vertical: true },
      { x: 18.75 + size / 2, y: size * .22 + AMBIENT_WILDLIFE_BOB / 2, vertical: true },
      { x: 0, y: -18.75 - size * .28, vertical: false },
      { x: 0, y: 18.75 + size * .72 + AMBIENT_WILDLIFE_BOB, vertical: false },
    ];
    for (const track of tracks) for (const travel of [18, 16, 14, 12]) {
      const start = { x: hex.x + track.x - (track.vertical ? 0 : travel / 2), y: hex.y + track.y - (track.vertical ? travel / 2 : 0) };
      const end = { x: start.x + (track.vertical ? 0 : travel), y: start.y + (track.vertical ? travel : 0) };
      const sprite = wildlifeRectangle(start, size);
      const swept = { ...sprite, width: sprite.width + (track.vertical ? 0 : travel), height: sprite.height + (track.vertical ? travel : 0) };
      // Convex hexes contain the full swept rectangle, rather than merely
      // sampled path centres. The mirror and both atlas poses share this box.
      if (!wildlifeRectangleClear(game.board, hex, bounds, swept)) continue;
      paths.push({ hexId: hex.id, path: [start, end, { ...start }] });
      break;
    }
  }
  const hexId = choose([...new Set(paths.map((route) => route.hexId))], random);
  const route = choose(paths.filter((item) => item.hexId === hexId), random);
  if (!route) return null;
  const path = route.path.map((point) => ({ ...point }));
  if (random() < .5) { const end = path[1]; path[1] = path[0]; path[0] = end; path[2] = { ...end }; }
  return { hexId: route.hexId, wildlifeSpecies, pathKind: "polyline" as const, path };
}
function terrainRoute(game: AmbientGame, bounds: AmbientBounds, resources: string[], random: () => number) {
  const fields = game.board.hexes.filter((hex) => resources.includes(hex.resource) && hex.id !== game.robberHex && pointInAmbientBounds(hex, bounds, 35));
  const hex = choose(fields, random); if (!hex) return null;
  const side = random() < .5 ? -1 : 1;
  const destination = resources.includes("wood") ? choose(fields.filter((other) => other.id !== hex.id && distance(hex, other) <= 190), random) : undefined;
  if (destination) {
    const start = { x: hex.x - 23 * side, y: hex.y - 16 }; const end = { x: destination.x + 23 * side, y: destination.y - 16 };
    return { hexId: hex.id, pathKind: "bezier" as const, path: [start, { x: lerp(start.x, end.x, .32), y: lerp(start.y, end.y, .32) - 22 }, { x: lerp(start.x, end.x, .68), y: lerp(start.y, end.y, .68) - 22 }, end] };
  }
  return { hexId: hex.id, pathKind: "bezier" as const, path: [
    { x: hex.x - 27 * side, y: hex.y - 18 }, { x: hex.x - 18 * side, y: hex.y - 39 },
    { x: hex.x + 22 * side, y: hex.y - 33 }, { x: hex.x + 29 * side, y: hex.y - 17 },
  ] };
}
export function ambientRoadRoute(board: Board, bounds: AmbientBounds, random: () => number) {
  const roads = board.edges.filter((edge) => edge.owner && [edge.a, edge.b].every((id) => !board.vertices[id].owner || board.vertices[id].owner === edge.owner));
  const remaining = new Set(roads.map((edge) => edge.id));
  const components: typeof roads[] = [];
  while (remaining.size) {
    const first = roads.find((edge) => remaining.has(edge.id))!; const component = [first]; remaining.delete(first.id);
    for (const edge of component) for (const next of roads) {
      if (remaining.has(next.id) && next.owner === first.owner && [edge.a, edge.b].some((id) => next.a === id || next.b === id)) { component.push(next); remaining.delete(next.id); }
    }
    if (component.some((edge) => [edge.a, edge.b].some((id) => pointInAmbientBounds(board.vertices[id], bounds, 12)))) components.push(component);
  }
  const owner = choose([...new Set(components.map((component) => component[0].owner))], random);
  const networks = components.filter((component) => component[0].owner === owner);
  const longest = Math.max(0, ...networks.map((component) => component.length));
  const network = choose(networks.filter((component) => component.length === longest), random); if (!network) return null;
  const vertices = [...new Set(network.flatMap((edge) => [edge.a, edge.b]))];
  const ownsBuilding = (id: number) => board.vertices[id].owner === owner && Boolean(board.vertices[id].building);
  const ends = vertices.filter((id) => network.filter((edge) => edge.a === id || edge.b === id).length === 1);
  const visibleEnds = ends.filter((id) => pointInAmbientBounds(board.vertices[id], bounds, 12));
  const ownEnds = ends.filter(ownsBuilding); const visibleOwnEnds = visibleEnds.filter(ownsBuilding);
  const homes = vertices.filter(ownsBuilding); const visibleHomes = homes.filter((id) => pointInAmbientBounds(board.vertices[id], bounds, 12));
  const visibleVertices = vertices.filter((id) => pointInAmbientBounds(board.vertices[id], bounds, 12));
  // Beginning at an outer end covers a whole strand without retracing it. Prefer
  // the owner's end house; a loop has no ends, so it can begin at another home.
  const start = choose(visibleOwnEnds.length ? visibleOwnEnds : visibleEnds.length ? visibleEnds : ownEnds.length ? ownEnds : ends.length ? ends : visibleHomes.length ? visibleHomes : homes.length ? homes : visibleVertices.length ? visibleVertices : vertices, random)!;
  const order = [...network];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const visited = new Set<number>(); const roadEdges: number[] = []; const routeVertices = [start];
  function walk(id: number) {
    for (const edge of order.filter((item) => item.a === id || item.b === id)) {
      if (visited.has(edge.id)) continue;
      visited.add(edge.id); const next = edge.a === id ? edge.b : edge.a;
      roadEdges.push(edge.id); routeVertices.push(next); walk(next);
      // Return over the same confirmed road only when another branch remains.
      if (visited.size < network!.length) { roadEdges.push(edge.id); routeVertices.push(id); }
    }
  }
  walk(start);
  // Plan the whole network first. A newly reached own house may be this walk's
  // destination, but unbuilt junctions never shorten a long strand. Evaluate a
  // house only once so branching backtracks cannot repeatedly force a short stop.
  const consideredHomes = new Set([start]); let destination = routeVertices.length - 1;
  for (let index = 1; index < routeVertices.length - 1; index++) {
    const id = routeVertices[index]; if (!ownsBuilding(id) || consideredHomes.has(id)) continue;
    consideredHomes.add(id);
    if (index >= 2 && random() < .25) { destination = index; break; }
  }
  return { roadEdges: roadEdges.slice(0, destination), pathKind: "polyline" as const, path: routeVertices.slice(0, destination + 1).map((id) => ({ x: board.vertices[id].x, y: board.vertices[id].y })) };
}

export function createAmbientScene(kind: AmbientKind, game: AmbientGame, bounds: AmbientBounds, random: () => number): AmbientPlan | null {
  if (isIslandEncounter(kind)) return null;
  if (isAmbientWildlifeKind(kind)) return wildlifeRoute(kind, game, bounds, random);
  if (kind === "dolphin") { const path = dolphinPath(game.board, bounds, random); return path ? { path, pathKind: "bezier" } : null; }
  if (kind === "sailboat" || kind === "pirate_ship" || isAmbientIceActor(kind)) return seaPassage(game.board, bounds, random, kind);
  if (isAmbientSeaCreatureKind(kind)) return seaPassage(game.board, bounds, random, "sea_creature");
  if (kind === "desert_dust") {
    const routes = game.board.hexes.filter((hex) => hex.resource === "desert" && hex.id !== game.robberHex).flatMap((hex) => {
      const from = { x: hex.x - 10, y: hex.y - 28 }; const to = { x: hex.x + 10, y: hex.y - 28 };
      const swept = { x: from.x - AMBIENT_DESERT_DUST_WIDTH / 2, y: from.y - AMBIENT_DESERT_DUST_HEIGHT / 2, width: AMBIENT_DESERT_DUST_WIDTH + 20, height: AMBIENT_DESERT_DUST_HEIGHT };
      return wildlifeRectangleClear(game.board, hex, bounds, swept) ? [{ hexId: hex.id, path: [from, to], pathKind: "polyline" as const }] : [];
    });
    return choose(routes, random) ?? null;
  }
  if (kind === "pedestrian") return ambientRoadRoute(game.board, bounds, random);
  if (kind === "butterfly" || kind === "forest_bird") return terrainRoute(game, bounds, kind === "butterfly" ? ["wool", "grain"] : ["wood"], random);
  if (kind === "sheep") {
    const sheep = choose(ambientSheep(game.board).filter((item) => item.hexId !== game.robberHex && pointInAmbientBounds(item.point, bounds, 16)), random);
    if (!sheep) return null;
    const hex = game.board.hexes[sheep.hexId]; const step = 12 + random() * 2;
    const side = sheep.point.x < hex.x ? -1 : 1; const dx = side * (1 + random() * 2);
    const dy = Math.sqrt(step * step - dx * dx) * (sheep.point.y < hex.y ? 1 : -1);
    // Stay alongside the number and return to the resting position without a teleport.
    return { ...sheep, pathKind: "polyline", path: [sheep.point, { x: sheep.point.x + dx, y: sheep.point.y + dy }, sheep.point] };
  }
  if (kind === "smoke") {
    // Reserve the whole rising plume, rather than only the building vertex.
    const chimneys = game.board.vertices.flatMap((vertex) => {
      const point = chimneyPoint(vertex);
      return point && pointInAmbientBounds(point, bounds, 26) ? [{ point, vertexId: vertex.id }] : [];
    });
    return choose(chimneys, random) ?? null;
  }
  if (kind === "wind") {
    const fields = game.board.hexes.filter((hex) => ["wood", "grain"].includes(hex.resource) && hex.id !== game.robberHex && pointInAmbientBounds(hex, bounds, 35));
    const first = choose(fields, random); if (!first) return null;
    const windFields = [first.id]; let last = first;
    // One breeze advances through a connected corridor instead of shaking
    // unrelated woods and fields on opposite ends of the island.
    while (windFields.length < 3) {
      const neighbors = new Set(game.board.edges.filter((edge) => edge.hexes.includes(last.id)).flatMap((edge) => edge.hexes));
      const next = fields.filter((hex) => !windFields.includes(hex.id) && neighbors.has(hex.id)).sort((a, b) => (b.x + b.y * .22) - (a.x + a.y * .22))[0];
      if (!next) break;
      windFields.push(next.id); last = next;
    }
    return { windFields };
  }
  const flights = game.board.edges.filter((edge) => edge.hexes.length === 1).flatMap((coast) => {
    const center = harborAmbientPoint(game.board, coast.id); const radius = Math.hypot(center.x, center.y) || 1;
    const tangent = { x: -center.y / radius, y: center.x / radius };
    for (const length of [160, 130, 100]) {
      const path = [
        { x: center.x - tangent.x * length / 2, y: center.y - tangent.y * length / 2 },
        { x: center.x - tangent.x * length / 6 + center.x / radius * 14, y: center.y - tangent.y * length / 6 + center.y / radius * 14 },
        { x: center.x + tangent.x * length / 6 + center.x / radius * 14, y: center.y + tangent.y * length / 6 + center.y / radius * 14 },
        { x: center.x + tangent.x * length / 2, y: center.y + tangent.y * length / 2 },
      ];
      // Covers the trailing two birds, atlas squares and the 25-degree banking.
      if (path.every((point) => pointInAmbientBounds(point, bounds, 60))) return [{ path, pathKind: "bezier" as const }];
    }
    return [];
  });
  return choose(flights, random) ?? null;
}

export type AmbientScheduleState = { available: boolean; blocked: boolean; mobile: boolean; winterEnabled?: boolean; preferSea?: boolean };
/** Public board changes can invalidate a decorative route while it is running. */
export function ambientSceneValid(scene: AmbientScene, game: AmbientGame, cleanPasture = true) {
  if (isAmbientWildlifeKind(scene.kind)) {
    const { resource, species } = WILDLIFE_TERRAINS[scene.kind];
    return Boolean(scene.wildlifeSpecies && species.includes(scene.wildlifeSpecies) && scene.hexId !== game.robberHex && game.board.hexes[scene.hexId!]?.resource === resource);
  }
  if (scene.kind === "sheep") return cleanPasture && scene.hexId !== game.robberHex && game.board.hexes[scene.hexId!]?.resource === "wool";
  if (scene.kind === "smoke") {
    const point = scene.vertexId === undefined ? null : chimneyPoint(game.board.vertices[scene.vertexId]);
    return point !== null && point.x === scene.point?.x && point.y === scene.point?.y;
  }
  if (scene.kind === "wind") return Boolean(scene.windFields?.every((id) => id !== game.robberHex && ["wood", "grain"].includes(game.board.hexes[id]?.resource)));
  if (scene.kind === "desert_dust") return scene.hexId !== game.robberHex && game.board.hexes[scene.hexId!]?.resource === "desert";
  if (scene.kind === "pedestrian") {
    const edges = scene.roadEdges?.map((id) => game.board.edges[id]);
    const owner = edges?.[0]?.owner;
    return Boolean(owner && edges?.every((edge) => edge?.owner === owner && [edge.a, edge.b].every((id) => !game.board.vertices[id].owner || game.board.vertices[id].owner === owner)));
  }
  return true;
}
export function isAmbientSeaActor(kind: AmbientKind) {
  return kind === "sailboat" || kind === "pirate_ship" || kind === "dolphin" || isAmbientSeaCreatureKind(kind)
    || kind === "sea_turtle" || kind === "flying_fish" || kind === "kraken";
}
function matchesAmbientSeason(kind: AmbientKind, winterEnabled: boolean) {
  return winterEnabled ? !isAmbientSeaActor(kind) : !isAmbientIceActor(kind);
}

/** One deadline queue for every transient; inactive time is never replayed. */
export class AmbientSchedule {
  private deadlines = new Map<AmbientKind, number>();
  private scenes: AmbientScene[] = [];
  private nextSeaCreature?: SeaCreatureKind;
  private counter = 0;
  private available = false;
  private disposed = false;
  private winterEnabled = false;
  constructor(private random: () => number = Math.random, private timing: Partial<Record<AmbientKind, AmbientTiming>> = {}) {}
  prune(keep: (scene: AmbientScene) => boolean) { this.scenes = this.scenes.filter(keep); }
  private delay(kind: AmbientKind, first = false) {
    const custom = this.timing[kind];
    if (custom) return lerp(...(first ? custom.first : custom.repeat), this.random());
    if (isIslandEncounter(kind)) return Infinity;
    const intervals = this.winterEnabled && kind === "smoke"
      ? (first ? WINTER_SMOKE_FIRST_INTERVAL : WINTER_SMOKE_INTERVAL)
      : (first ? AMBIENT_FIRST_INTERVALS : AMBIENT_INTERVALS)[kind];
    return lerp(intervals[0], intervals[1], this.random());
  }
  private scheduleIceActors(now: number) {
    for (const kind of ICE_ACTOR_KINDS) this.deadlines.set(kind, now + this.delay(kind, true));
    if (this.timing.penguins) this.deadlines.set("penguins", now + this.delay("penguins", true));
  }
  reset(now: number) {
    this.scenes = [];
    this.deadlines = new Map(INDEPENDENT_KINDS.map((kind) => [kind, now + this.delay(kind, true)]));
    this.nextSeaCreature ??= this.random() < .5 ? "leviathan" : "sea_serpent";
    this.deadlines.set(this.nextSeaCreature, now + this.delay(this.nextSeaCreature, true));
    // Only the 3D renderer registers timings for its own models. Leave the
    // painted map's deadlines and seeded random sequence untouched.
    for (const kind of ISLAND_ENCOUNTERS) {
      if (this.timing[kind] && isAmbientSeaActor(kind)) this.deadlines.set(kind, now + this.delay(kind, true));
    }
    if (this.winterEnabled) this.scheduleIceActors(now);
  }
  tick(now: number, state: AmbientScheduleState, create: (kind: AmbientKind) => ReturnType<typeof createAmbientScene>): AmbientScene[] {
    if (this.disposed) return [];
    if (!state.available) { this.available = false; this.scenes = []; this.deadlines.clear(); return []; }
    const winterEnabled = state.winterEnabled === true;
    if (this.winterEnabled !== winterEnabled) {
      this.winterEnabled = winterEnabled;
      if (this.available) {
        this.deadlines.set("smoke", now + this.delay("smoke", true));
        this.prune((scene) => matchesAmbientSeason(scene.kind, winterEnabled));
        if (winterEnabled) this.scheduleIceActors(now);
        else {
          // Give sea scenes a fresh arrival interval when the ice thaws.
          for (const kind of this.deadlines.keys()) {
            if (isAmbientIceActor(kind)) this.deadlines.delete(kind);
            if (isAmbientSeaActor(kind)) this.deadlines.set(kind, now + this.delay(kind, true));
          }
        }
      }
    }
    if (!this.available) { this.available = true; this.reset(now); }
    this.scenes = this.scenes.filter((scene) => scene.startedAt + scene.duration > now);
    const cap = state.mobile ? 2 : 3;
    // A resize keeps the oldest scenes and the independent connected breeze.
    this.scenes = this.scenes.filter((scene, index, scenes) => scene.kind === "wind" || scenes.slice(0, index + 1).filter((item) => item.kind !== "wind").length <= cap);
    // An action pauses spawning, without destroying the order of waiting kinds.
    // Hidden/disabled views above still discard the queue completely.
    if (state.blocked) return [...this.scenes];
    // Keep an overdue crossing from waiting behind an entire round of land
    // animals on narrow screens. The shared cap and one-at-sea limit still apply.
    const seaFirst = state.preferSea && !this.scenes.some(scene => isAmbientSeaActor(scene.kind));
    const due = [...this.deadlines].filter(([kind, deadline]) => deadline <= now && matchesAmbientSeason(kind, winterEnabled));
    due.sort(([a, startA], [b, startB]) => {
      if (seaFirst && isAmbientSeaActor(a) !== isAmbientSeaActor(b)) return isAmbientSeaActor(a) ? -1 : 1;
      return startA - startB;
    });
    for (const [kind] of due) {
      const running = this.scenes.find((scene) => scene.kind === kind);
      if (running) {
        // A long walk finishes before another of the same kind is queued.
        this.deadlines.set(kind, running.startedAt + running.duration + this.delay(kind));
        continue;
      }
      const allowed = kind === "wind" ? !this.scenes.some((scene) => scene.kind === "wind") : this.scenes.filter((scene) => scene.kind !== "wind").length < cap;
      // Keep a waiting scene's original deadline. Resetting every waiting kind
      // to the same time let birds repeatedly jump ahead of people and wildlife.
      if (!allowed) continue;
      if (isAmbientSeaActor(kind) && this.scenes.some((scene) => isAmbientSeaActor(scene.kind))) continue;
      if (isAmbientIceActor(kind) && this.scenes.some((scene) => isAmbientIceActor(scene.kind))) continue;
      const details = create(kind);
      if (!details) {
        this.deadlines.set(kind, now + 10_000);
        continue;
      }
      let nextKind = kind;
      if (isAmbientSeaCreatureKind(kind)) {
        this.nextSeaCreature = kind === "leviathan" ? "sea_serpent" : "leviathan";
        nextKind = this.nextSeaCreature;
        this.deadlines.delete(kind);
      }
      this.deadlines.set(nextKind, now + this.delay(nextKind));
      this.scenes.push({ ...details, id: `ambient-${++this.counter}`, kind, startedAt: now, duration: ambientSceneDuration(kind, details) });
    }
    return [...this.scenes];
  }
  /** Render fixtures may request one immediate scene; production has no trigger UI. */
  preview(kind: AmbientKind, now: number, state: AmbientScheduleState, create: (kind: AmbientKind) => ReturnType<typeof createAmbientScene>): AmbientScene[] {
    if (this.disposed || !state.available || state.blocked || !matchesAmbientSeason(kind, state.winterEnabled === true)) return [...this.scenes];
    const details = create(kind);
    if (!details) return [...this.scenes];
    this.scenes = [{ ...details, id: `ambient-preview-${++this.counter}`, kind, startedAt: now, duration: ambientSceneDuration(kind, details) }];
    return [...this.scenes];
  }
  get running() { return this.available && !this.disposed; }
  dispose() { this.disposed = true; this.available = false; this.scenes = []; this.deadlines.clear(); }
}
