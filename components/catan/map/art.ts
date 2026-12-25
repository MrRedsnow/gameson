import { PLAYER_COLORS, type Board, type Hex, type Vertex } from "@/lib/catan";
import { HARBOR_BOAT_SIZE, type HarborLayout } from "@/lib/catan-harbor";
import { robberMarkerOffset } from "@/lib/catan-presentation";
import { harborOwners } from "../board-effects";
import { BUILDING_ART } from "../building-art";
import { CATAN_ROBBER_ARTWORK, CATAN_TERRAIN_ARTWORK, CITY_BASELINE, CITY_SIZE, ROAD_PAINTS, TERRAIN_CELLS } from "../landscape";
import { mapBuildings, mapSymbols } from "./art-textures";
import type { MapEffects, MapFrame, MapState, Painter, Sprite } from "./types";

type Symbols = ReturnType<typeof mapSymbols>;
type Buildings = ReturnType<typeof mapBuildings>;
type Artwork = { terrain: Sprite; pasture: Sprite; symbols: Symbols; buildings: Buildings; crops: ReturnType<typeof terrainCrops> };

function missingWinterImage(error: unknown) {
  if (error instanceof Error && error.name === "AbortError") throw error;
  return null;
}

async function groundImages(p: Painter, winter: boolean) {
  const classic = CATAN_TERRAIN_ARTWORK.classic;
  if (winter) {
    const { terrainSrc, pastureSrc } = CATAN_TERRAIN_ARTWORK.winter;
    const [terrain, pasture] = await Promise.all([
      p.image(terrainSrc).catch(missingWinterImage), p.image(pastureSrc).catch(missingWinterImage),
    ]);
    // The alternate pasture has no baked-in sheep, so the flock can still
    // move. If the entire winter landscape is missing, match both textures.
    if (terrain) return [terrain, pasture ?? await p.image(classic.pastureSrc)];
  }
  return Promise.all([p.image(classic.terrainSrc), p.image(classic.pastureSrc)]);
}

function terrainCrops(terrain: Sprite, pasture: Sprite) {
  const width = terrain.width / 3, height = terrain.height / 2;
  return Object.fromEntries(Object.entries(TERRAIN_CELLS).map(([resource, [x, y]]) => [
    resource, resource === "wool" ? { x: 0, y: 0, width: pasture.width, height: pasture.height } : { x: x * width, y: y * height, width, height },
  ]));
}

// Sample the board-wide matte paint, independent of the current camera.
function roadPaint(color: number, y: number, bounds: MapState["bounds"]) {
  const { base, light, shade } = ROAD_PAINTS[color];
  const value = (y - bounds.y) / bounds.height * 2 - 1;
  const target = value < 0 ? light : shade;
  const t = Math.abs(value);
  let result = "#";
  for (let i = 1; i < 7; i += 2) {
    const a = parseInt(base.slice(i, i + 2), 16);
    const b = parseInt(target.slice(i, i + 2), 16);
    result += Math.round(a + (b - a) * t).toString(16).padStart(2, "0");
  }
  return result;
}

// Ownership is independent of sprite and gesture animation. Resolve the
// gradients and split harbor colors only when the game changes.
function ownership({ game, bounds }: MapState) {
  const { board, sequence, players } = game;
  const colors = new Map(players.map(player => [player.id, player.color]));
  const harbors = board.harbors.map(({ edge }) => harborOwners(board, edge).map(id => PLAYER_COLORS[colors.get(id)!]));
  const roads = [];
  for (const edge of board.edges) {
    if (!edge.owner) continue;
    const color = colors.get(edge.owner)!;
    const a = board.vertices[edge.a], b = board.vertices[edge.b];
    roads.push({ edge, a, b, color, from: roadPaint(color, a.y, bounds), to: roadPaint(color, b.y, bounds) });
  }
  return { board, sequence, colors, harbors, roads };
}

function outline(p: Painter, board: Board, hex: Hex, factor: number, width: number, color: string, opacity = 1) {
  const { x, y, vertices } = hex;
  let a = board.vertices[vertices[5]];
  for (const id of vertices) {
    const b = board.vertices[id];
    p.line(x + (a.x - x) * factor, y + (a.y - y) * factor, x + (b.x - x) * factor, y + (b.y - y) * factor, width, color, opacity);
    a = b;
  }
}

// A coast edge follows the hex's clockwise winding. At a convex vertex its
// direction turns +60 degrees, at a recessed vertex -60. Cut the two line
// quads at the shared angle bisector so the translucent strokes meet once.
const JOIN = 1 / Math.sqrt(3);

function landscape(p: Painter, art: Artwork, { game, winter }: MapState, scale: number) {
  const { board, robberHex } = game;
  const edges = (coast: boolean, width: number, color: string, opacity: number) => {
    for (const edge of board.edges) {
      if (coast && edge.hexes.length !== 1) continue;
      const a = board.vertices[edge.a], b = board.vertices[edge.b];
      if (coast) p.line(a.x, a.y, b.x, b.y, width, color, opacity, undefined,
        a.hexes.length === 1 ? JOIN : -JOIN, b.hexes.length === 1 ? -JOIN : JOIN);
      else p.line(a.x, a.y, b.x, b.y, width, color, opacity);
    }
  };
  edges(true, 12, winter ? "#b9dcef" : "#79b9ac", winter ? .38 : .23);
  edges(true, 5, winter ? "#e9f6ff" : "#d5c196", winter ? .84 : .58);
  const { terrain, pasture, symbols, crops } = art;
  for (const hex of board.hexes) {
    p.terrain(hex.resource === "wool" ? pasture : terrain, hex.x, hex.y, hex.id % 2 ? -108 : 108, crops[hex.resource], hex.id === robberHex);
  }
  // These two strokes and the territory outline stay constant in CSS pixels.
  edges(false, 2.15 / scale, winter ? "#263e50" : "#1d302c", .66);
  edges(false, .65 / scale, winter ? "#dbeaf4" : "#dbc89b", .35);
  const blocked = board.hexes[robberHex];
  p.sprite(symbols.sprite, blocked.x, blocked.y, 108, 108, 0, .12, symbols.blocked);
  outline(p, board, blocked, .91, 1.5 / scale, "#ddc597", .8);
}

function mooring(p: Painter, { boat, attachment, pierAnchor }: HarborLayout, angle: number, lift: number, scale: number) {
  const dx = boat.x - pierAnchor.x + attachment.x * Math.cos(angle) - attachment.y * Math.sin(angle);
  const dy = boat.y - pierAnchor.y + lift + attachment.y * Math.cos(angle) + attachment.x * Math.sin(angle);
  let x = pierAnchor.x, y = pierAnchor.y;
  // Same quadratic curve as harborMooringPath(), with a four-unit control offset.
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    const nx = pierAnchor.x + t * dx, ny = pierAnchor.y + t * dy + 8 * t * (1 - t);
    p.line(x, y, nx, ny, .7 / scale, "#c4ac82", .85);
    x = nx; y = ny;
  }
}

function glyph(p: Painter, sprite: Sprite, crop: Symbols["anchor"], x: number, y: number, width: number, height: number, color: string, second?: string) {
  if (!second) {
    p.sprite(sprite, x, y, width, height, 0, 1, crop, color);
    return;
  }
  // Two owners share the anchor and course equally, with a hard color stop.
  const half = { ...crop, width: crop.width / 2 };
  p.sprite(sprite, x - width / 4, y, width / 2, height, 0, 1, half, color);
  p.sprite(sprite, x + width / 4, y, width / 2, height, 0, 1, { ...half, x: half.x + half.width }, second);
}

function drawNumber(p: Painter, symbols: Symbols, hex: Hex, scale: number, effects: MapEffects) {
  if (!hex.number) return;
  const { x, y } = hex;
  const disc = symbols.discs.get(hex.resource);
  if (disc) p.sprite(symbols.sprite, x, y, hex.id % 2 ? -44 : 44, 44, 0, 1, disc);
  else p.circle(x, y, 22, "#273331", .94);
  p.circle(x, y, 22, "#b4b6a1", .42, 1.2 / scale);
  const digits = symbols.digits.get(hex.number)!;
  p.sprite(symbols.sprite, x, y, digits.width, digits.height, 0, 1, effects.roll?.hits.has(hex.id) ? digits.hit : digits.normal);
}

function building(p: Painter, roofs: Buildings, v: Vertex, city: boolean, color: number, progress = 1, opacity = 1) {
  const size = city ? CITY_SIZE : 44, baseline = city ? CITY_BASELINE : .88;
  const rise = 1 - (1 - Math.min(1, progress / .85)) ** 3;
  const settle = progress > .85 ? Math.sin((progress - .85) * Math.PI / .15) * .035 : 0;
  const width = size * (.92 + rise * .08), height = size * (.12 + rise * .88 + settle);
  p.circle(v.x, v.y + 9, city ? 24 : 16, "#142725", .3 * opacity, 0, 4);
  p.sprite(roofs.sprite, v.x, v.y + 11 + (.5 - baseline) * height, width, height, 0, Math.min(1, progress / .16) * opacity, roofs.crops[city ? 1 : 0][color]);
}

function robber(p: Painter, symbols: Symbols, hex: Hex, scale: number, move: MapEffects["robber"]) {
  const x = hex.x + (move?.dx ?? 0), y = hex.y + robberMarkerOffset(hex.number) + (move?.dy ?? 0);
  const opacity = move?.opacity ?? 1;
  p.circle(x, y + 14, 12, "#10262b", .4 * opacity, 0, 3);
  p.circle(x, y, 15, "#172d33", opacity);
  p.circle(x, y, 15, "#ddc597", opacity, 1.25 / scale);
  p.sprite(symbols.sprite, x, y, 32, 32, 0, opacity, symbols.robber);
  const offset = hex.number ? 17 : 13;
  p.sprite(symbols.sprite, hex.x + offset, hex.y + offset, 18, 18, 0, 1, symbols.lock);
}

/** Fixed world-space artwork. A pan only changes the camera uniform, and
 * switching game actions needs no image decoding or texture uploads. */
export class MapArt {
  private art?: Artwork;
  private owners?: ReturnType<typeof ownership>;
  private generation = 0;
  private seconds = 0;
  private last?: number;
  private sway: { angle: number; lift: number }[] = [];
  private coarse = typeof matchMedia !== "undefined" && matchMedia("(hover:none) and (pointer:coarse)").matches;

  constructor(private p: Painter) {}

  async prepare(state: MapState) {
    const generation = ++this.generation;
    const { p } = this;
    const { winter, classic } = CATAN_ROBBER_ARTWORK;
    const [ground, robber, pier, boats, buildings] = await Promise.all([
      groundImages(p, state.winter),
      state.winter ? p.image(winter).catch(missingWinterImage).then(image => image ?? p.image(classic)) : p.image(classic),
      p.image("/catan/harbor-atlas-v3.png"), p.image("/catan/boats-directions-v1.png"), p.image(BUILDING_ART[state.buildingStyle].src),
    ]);
    if (generation !== this.generation) return;
    this.release();
    const [terrainImage, pastureImage] = ground;
    const terrain = p.texture(terrainImage), pasture = p.texture(pastureImage);
    this.art = {
      terrain, pasture, crops: terrainCrops(terrain, pasture),
      symbols: mapSymbols(p, { terrain: terrainImage, pasture: pastureImage, robber, pier, boats }),
      buildings: this.buildings(state, buildings),
    };
  }

  private buildings(state: MapState, image: HTMLImageElement) {
    return mapBuildings(this.p, image, state.winter, state.game.players.map(player => player.color), state.buildingStyle);
  }

  // Only swap the building texture. Keep terrain, camera, animations and the
  // previous sprites alive until the latest selection has finished loading.
  async changeBuildings(state: MapState) {
    const generation = ++this.generation;
    const image = await this.p.image(BUILDING_ART[state.buildingStyle].src);
    if (!this.art || generation !== this.generation) return;
    const previous = this.art.buildings;
    this.art.buildings = this.buildings(state, image);
    this.p.release(previous.sprite);
  }

  private release() {
    if (!this.art) return;
    const { terrain, pasture, symbols, buildings } = this.art;
    for (const sprite of [terrain, pasture, symbols.sprite, buildings.sprite]) this.p.release(sprite);
    this.art = undefined;
    this.owners = undefined;
  }

  dispose() {
    this.generation++;
    this.release();
  }

  private harbors(symbols: Symbols, state: MapState, frame: MapFrame, effects: MapEffects, ownerColors: string[][]) {
    const { p } = this;
    const { game: { board }, ports, winter } = state;
    const frozen = winter || frame.reduced;
    if (!frozen && state.ambient && state.water && !frame.interacting && !frame.busy) {
      if (this.last !== undefined) this.seconds += Math.min(.1, (frame.now - this.last) / 1000);
      this.last = frame.now;
    } else this.last = undefined;

    for (let i = 0; i < ports.length; i++) {
      const { boat, coast, angle, heading } = ports[i];
      const radians = angle * Math.PI / 180;
      p.sprite(symbols.sprite, coast.x + 16 * Math.cos(radians), coast.y + 16 * Math.sin(radians), 44, 44, radians, 1, symbols.pier);
      const edge = board.harbors[i].edge;
      const phase = (this.seconds + edge * 1.13) / (5.5 + edge % 3);
      const t = (1 - Math.cos(phase * 2 * Math.PI)) / 2;
      const motion = this.sway[i] ??= { angle: 0, lift: 0 };
      motion.angle = frozen ? 0 : (-5 + 10 * t) * Math.PI / 180;
      motion.lift = frozen ? 0 : -1.5 + 4 * t;
      const { shipStyle = "classic" } = state;
      const { pierAnchor } = ports[i];
      const yaw = shipStyle === "classic" ? 0 : Math.atan2(pierAnchor.y - boat.y, pierAnchor.x - boat.x);
      const sprite = shipStyle === "classic" ? symbols.boats[heading] : symbols.specialBoats[shipStyle];
      p.sprite(symbols.sprite, boat.x, boat.y + motion.lift, HARBOR_BOAT_SIZE, HARBOR_BOAT_SIZE, motion.angle + yaw, 1, sprite);
    }
    p.land(false);
    for (let i = 0; i < ports.length; i++) mooring(p, ports[i], this.sway[i].angle, this.sway[i].lift, frame.scale);
    p.land(null);
    for (let i = 0; i < ports.length; i++) {
      const { edge, resource } = board.harbors[i];
      const { coast } = ports[i];
      const x = coast.x * 1.29, y = coast.y * 1.29, any = resource === "any";
      const owners = ownerColors[i];
      if (!this.coarse && effects.harbors.has(edge)) p.sprite(symbols.sprite, x, y, 64, 60, 0, .78, symbols.glow, winter ? "#ceeefe" : "#fff0a9");
      p.sprite(symbols.sprite, x, y, 42, 38, 0, 1, symbols.plaques.get(resource));
      glyph(p, symbols.sprite, symbols.anchor, x + (any ? 0 : -8), y - 7, 16, 16, owners[0] ?? "#dfdac7", owners[1]);
      glyph(p, symbols.sprite, symbols.courses[any ? 1 : 0], x, y + 7, 32, 20, owners[0] ?? "#f2ecda", owners[1]);
    }
  }

  draw(state: MapState, frame: MapFrame, effects: MapEffects, ambient: () => void, pedestrians: () => void, underRoads: () => void, roll: () => void, construction: () => void) {
    const { p, art } = this;
    if (!art) return;
    const { symbols, buildings } = art;
    const { game: { board, me, robberHex }, mode, choices, selected, disabled } = state;
    if (this.owners?.board !== board || this.owners.sequence !== state.game.sequence) this.owners = ownership(state);
    const { colors, harbors, roads } = this.owners;
    landscape(p, art, state, frame.scale);
    ambient();
    underRoads();
    this.harbors(symbols, state, frame, effects, harbors);
    for (const { edge, a, b, color, from, to } of roads) {
      const progress = 1 - (1 - (effects.road.get(edge.id) ?? 1)) ** 3;
      const x = a.x + (b.x - a.x) * progress, y = a.y + (b.y - a.y) * progress;
      const hit = effects.roll;
      const opacity = hit && edge.hexes.some(id => hit.hits.has(id)) ? 1 - hit.intensity : 1;
      p.line(a.x, a.y, x, y, 6, "#26352e", .65 * opacity);
      p.line(a.x, a.y, x, y, 4, from, opacity, progress < 1 ? roadPaint(color, y, state.bounds) : to);
    }
    roll();
    for (const hex of board.hexes) if (hex.id !== robberHex) drawNumber(p, symbols, hex, frame.scale, effects);
    if (mode === "robber") for (const id of choices) {
      const hex = board.hexes[id];
      if (id === selected) outline(p, board, hex, 1, 3 / frame.scale, "#fff5c3");
      else p.sprite(symbols.sprite, hex.x, hex.y, 100, 100, 0, 1, symbols.choice);
    }
    pedestrians();
    const preview = !disabled && me && (mode === "settlement" || mode === "city") && selected !== null && choices.includes(selected) ? board.vertices[selected] : null;
    for (const vertex of board.vertices) {
      if (!vertex.owner || (mode === "city" && preview?.id === vertex.id)) continue;
      building(p, buildings, vertex, vertex.building === "city", colors.get(vertex.owner)!, effects.building.get(vertex.id));
    }
    if (preview && me) building(p, buildings, preview, mode === "city", me.color, 1, .5);
    if (mode === "road") for (const id of choices) {
      const edge = board.edges[id], a = board.vertices[edge.a], b = board.vertices[edge.b];
      p.line(a.x * .8 + b.x * .2, a.y * .8 + b.y * .2, b.x * .8 + a.x * .2, b.y * .8 + a.y * .2,
        selected === id ? 9 : 6, selected === id ? "#ffe7a1" : "#ffe3a4a0");
    }
    if (mode === "settlement" || mode === "city") for (const id of choices) {
      const { x, y } = board.vertices[id];
      const chosen = id === selected, showPreview = id === preview?.id;
      const radius = frame.camera.zoom >= 2 || chosen ? 18 : 7;
      if (!showPreview) p.circle(x, y, radius, chosen ? "#ffe7a1" : "#162b34");
      p.circle(x, y, radius, "#ffe7a1", 1, 3);
      if (radius === 18) p.sprite(symbols.sprite, x, y + (showPreview ? 29 : 0), 24, 24, 0, 1,
        showPreview ? symbols.previewCheck : chosen ? symbols.check : symbols.plus, chosen && !showPreview ? "#162b34" : "#ffe7a1");
    }
    construction();
    const blocked = board.hexes[robberHex];
    drawNumber(p, symbols, blocked, frame.scale, effects);
    robber(p, symbols, blocked, frame.scale, effects.robber);
  }
}
