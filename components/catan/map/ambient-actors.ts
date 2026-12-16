import {
  AMBIENT_DOLPHIN_JUMP, AMBIENT_DOLPHIN_SIZE, AMBIENT_ICE_ACTOR_SIZES,
  AMBIENT_PIRATE_SHIP_SIZE, AMBIENT_PIRATE_SHIP_WAKE, AMBIENT_SAILBOAT_SIZE, AMBIENT_SAILBOAT_WAKE,
  AMBIENT_WALK_REST, AMBIENT_WILDLIFE_BOB, AMBIENT_WILDLIFE_SPRITES,
  ambientPathPoint, ambientShipWakeAnchor, isAmbientIceActor, isAmbientSeaCreatureKind, isIslandEncounter,
  type AmbientKind, type AmbientScene, type IceActorKind, type WildlifeSpecies,
} from "@/lib/catan-ambient";
import type { AmbientArt } from "./ambient-art";
import type { MapState, Painter, Sprite } from "./types";

// Same poses, sizes and animation periods as the painted SVG island.
const actors: Partial<Record<AmbientKind, [number, number, number]>> = {
  gull: [0, 28, 850], forest_bird: [2, 24, 550], butterfly: [4, 12, 240],
  dolphin: [6, AMBIENT_DOLPHIN_SIZE, 0], sheep: [8, 18, 1600], pedestrian: [10, 26, 640],
};
const wildlifePeriod: Partial<Record<WildlifeSpecies, number>> = {
  fox: 700, boar: 700, hare: 700, squirrel: 700, field_mouse: 550,
  hedgehog: 1200, toad: 1200, newt: 1200, salamander: 1200,
};
const ice: Record<IceActorKind, [number, number]> = { ice_sailboat: [0, 1500], dog_sled: [1, 700], ice_skater: [2, 1250] };
const flock = [[0, 0], [-17, 12], [-34, -8]];
const clamp = (t: number) => Math.max(0, Math.min(1, t));
const surfacing = [[0, 46], [.13, 0], [.32, 5], [.48, 0], [.62, 5], [.72, 0], [.82, 5], [1, 46]];
const foamStrength = [[0, 0], [.13, .68], [.35, .35], [.68, .35], [.84, .68], [1, 0]];

function easedValue(t: number, keys: number[][]) {
  let i = 1;
  while (t > keys[i][0]) i++;
  const [start, a] = keys[i - 1], [end, b] = keys[i];
  return a + (b - a) * (1 - Math.cos(Math.PI * (t - start) / (end - start))) / 2;
}

export function cell(sheet: Sprite, cols: number, rows: number, index: number) {
  const width = sheet.width / cols, height = sheet.height / rows;
  return { x: index % cols * width, y: Math.floor(index / cols) * height, width, height };
}

function voyage(p: Painter, art: AmbientArt, pirate: boolean, heading: number, x: number, y: number, opacity: number, water: boolean) {
  const sheet = pirate ? art.pirate_ship : art.sailboat;
  if (!sheet) return;
  const size = pirate ? AMBIENT_PIRATE_SHIP_SIZE : AMBIENT_SAILBOAT_SIZE;
  if (water && art.wake) {
    const stern = ambientShipWakeAnchor(heading, size);
    const length = pirate ? AMBIENT_PIRATE_SHIP_WAKE : AMBIENT_SAILBOAT_WAKE;
    const angle = heading * Math.PI / 3;
    const ratio = size / AMBIENT_SAILBOAT_SIZE;
    p.sprite(art.wake, x + stern.x - Math.cos(angle) * length / 2, y + stern.y - Math.sin(angle) * length / 2,
      18 * ratio, 16 * ratio, angle, opacity);
  }
  p.sprite(sheet, x, y, size, size, 0, opacity, cell(sheet, 3, 2, heading));
}

function iceActor(p: Painter, sheet: Sprite, kind: IceActorKind, x: number, y: number, facing: number, ms: number, opacity: number) {
  const size = AMBIENT_ICE_ACTOR_SIZES[kind];
  const [col, period] = ice[kind];
  const foot = y + size * (kind === "dog_sled" ? .18 : .37);
  const w = size * facing;
  p.line(x - .46 * w, foot, x - .16 * w, foot, .8, "#effaff", .7 * opacity);
  p.line(x - .37 * w, foot + .045 * size, x - .17 * w, foot + .045 * size, .8, "#effaff", .7 * opacity);
  p.sprite(sheet, x, y, w, size, 0, opacity, cell(sheet, 3, 2, col + (ms % period < period / 2 ? 0 : 3)));
}

function wind(p: Painter, art: AmbientArt, state: MapState, fields: number[], ms: number, mobile: boolean) {
  for (const [index, id] of fields.entries()) {
    if (mobile && index === 2) break;
    const hex = state.game.board.hexes[id];
    const grain = hex.resource === "grain";
    const texture = grain ? art.grain : art.wood;
    if (!texture) continue;
    const phase = Math.max(0, ms - index * 650) * 2 * Math.PI / 2800;
    const bend = (1 - Math.cos(phase)) / 2;
    const mirror = id % 2 ? -1 : 1;
    p.sprite(texture, hex.x + bend * (grain ? 1.8 : 1.3), hex.y - bend * (grain ? .25 : .2),
      108 * mirror, 108, bend * (grain ? .009 : .006));
  }
}

export function drawActor(p: Painter, art: AmbientArt, state: MapState, scene: AmbientScene, now: number, mobile: boolean) {
  const { kind, path, duration, wildlifeSpecies } = scene;
  if (isIslandEncounter(kind)) return;
  const ms = Math.max(0, now - scene.startedAt);
  if (kind === "wind") return wind(p, art, state, scene.windFields ?? [], ms, mobile);
  const t = clamp(ms / duration);
  const walking = kind === "pedestrian";
  const walkTime = duration - AMBIENT_WALK_REST;
  const progress = walking ? clamp(ms / walkTime) : t;
  const point = path ? ambientPathPoint(path, progress, scene.pathKind) : scene.point;
  if (!point) return;
  const { x, y } = point;
  const opacity = kind === "sheep" ? 1 : clamp(Math.min(ms, duration - ms) / 400);
  if (kind === "smoke") {
    for (let i = 0; i < 3; i++) {
      const age = clamp((ms - 700 * i) / 3000);
      const scale = .65 + 1.55 * age;
      p.circle(x + 6 * age, y - 19 * age, (2.8 + .3 * i) * scale, state.winter ? "#e0e7e9" : "#dddacf",
        .38 * clamp(Math.min(age / .2, (1 - age) / .8)), 0, (1.9 + .2 * i) * scale);
    }
    return;
  }
  if (kind === "desert_dust") {
    if (art.dust) p.sprite(art.dust, x, y, 30, 10, 0, opacity);
    return;
  }
  if (kind === "sailboat" || kind === "pirate_ship") {
    const pirate = kind === "pirate_ship";
    return voyage(p, art, pirate, scene.heading ?? 0, x, y - Math.sin(ms / (pirate ? 3000 : 2000)) * 1.4, opacity, state.water);
  }
  if (!path) return;
  const last = path[path.length - 1];
  let facing = last.x < path[0].x ? -1 : 1;
  if (isAmbientIceActor(kind)) {
    if (art.ice) iceActor(p, art.ice, kind, x, y, facing, ms, opacity);
    return;
  }
  if (isAmbientSeaCreatureKind(kind)) {
    const body = art[kind];
    if (!body) return;
    const visible = 42 - easedValue(t, surfacing);
    p.circle(x, y + 4, 54, "#08222e", opacity * .23, 0, kind === "leviathan" ? 11 : 8);
    if (visible > 0) p.sprite(body, x, y + 6 - visible / 2, 108 * facing, visible, 0, opacity,
      { x: 0, y: 0, width: body.width, height: body.height * visible / 48 });
    if (state.water) {
      const foam = opacity * easedValue(t, foamStrength);
      p.circle(x, y + 6, 43, "#cde5d3", foam, 1, 3);
      p.line(x - 47 * facing, y + Math.sin(ms / 500) * 2, x - 34 * facing, y + 2, 1.3, "#cde5d3", foam);
    }
    return;
  }

  const animal = wildlifeSpecies && AMBIENT_WILDLIFE_SPRITES[wildlifeSpecies];
  const sheet = art[animal?.atlas ?? "ambient"];
  const sprite = actors[kind];
  if (!sheet || (!sprite && !animal)) return;
  const size = animal?.size ?? sprite![1];
  const period = wildlifeSpecies ? wildlifePeriod[wildlifeSpecies] ?? 900 : sprite![2];
  const settling = kind === "sheep" && duration - ms <= 250;
  const ahead = ambientPathPoint(path, Math.min(1, progress + .002), scene.pathKind);
  const dx = ahead.x - x, dy = ahead.y - y;
  const direction = (animal || walking) && Math.abs(dx) <= .001 ? dy : dx;
  if (Math.abs(direction) > .001) facing = direction < 0 ? -1 : 1;
  if (settling) facing = (scene.sheepIndex ?? 0) % 2 ? -1 : 1;
  let lift = 0, angle = 0;
  if (kind === "gull" || kind === "forest_bird" || kind === "butterfly") {
    const limit = 25 * Math.PI / 180;
    angle = Math.max(-limit, Math.min(limit, Math.atan2(dy, Math.abs(dx)) * facing));
  } else if (walking) lift = Math.sin(ms / 105) * .7 * clamp((walkTime - ms) / 250);
  else if (kind === "sheep") lift = Math.abs(Math.sin(ms / 145)) * .85 * clamp((duration - ms) / 450);
  else if (animal) lift = Math.abs(Math.sin(ms / 210)) * AMBIENT_WILDLIFE_BOB;
  else if (kind === "dolphin") {
    lift = Math.sin(t * Math.PI) * AMBIENT_DOLPHIN_JUMP;
    if (state.water) for (const [end, start] of [[path[0], 0], [last, duration - 1800]] as const) {
      const age = clamp((ms - start) / 1800);
      const r = 11 * (.5 + 1.35 * age);
      p.circle(end.x, end.y, r, "#d4e0da", .55 * clamp(Math.min(age / .15, (1 - age) / .85)), .85, r * .4);
    }
  }
  const pose = (index: number, alpha: number) => {
    if (alpha <= 0) return;
    const crop = cell(sheet, 4, animal ? 4 : 3, animal ? animal.cells[index] : sprite![0] + index);
    if (animal?.viewBoxes) {
      const [u, v, w, h] = animal.viewBoxes[index].split(" ").map(Number);
      crop.x = sheet.width * u / 400; crop.y = sheet.height * v / 400;
      crop.width = sheet.width * w / 400; crop.height = sheet.height * h / 400;
    }
    const count = kind === "gull" ? (mobile ? 2 : 3) : 1;
    for (let i = 0; i < count; i++) {
      const u = flock[i][0] * facing, v = flock[i][1] - size * .22;
      p.sprite(sheet, x + u * Math.cos(angle) - v * Math.sin(angle),
        y - lift + u * Math.sin(angle) + v * Math.cos(angle), size * facing, size, angle, alpha * opacity, crop);
    }
  };
  if (kind === "dolphin") {
    const jump = clamp(Math.min((t - .23) / .09, (.79 - t) / .11));
    pose(0, 1 - jump); pose(1, jump);
  } else pose(settling || (walking && ms >= walkTime) || ms % period < period / 2 ? 0 : 1, 1);
}
