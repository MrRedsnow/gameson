import * as THREE from "three";
import type { CatanView } from "@/lib/catan";
import type { CatanShipStyle } from "@/lib/catan-rewards";
import type { BoardCameraFrame, islandProjection } from "@/lib/catan-camera";
import {
  AMBIENT_WALK_REST, AmbientSchedule, ambientPathPoint, ambientRandom, ambientSceneValid, createAmbientScene,
  isAmbientIceActor, isAmbientSeaActor, isAmbientSeaCreatureKind, isAmbientWildlifeKind, isIslandEncounter,
  pointInAmbientBounds, type AmbientBounds, type AmbientKind, type AmbientScene,
} from "@/lib/catan-ambient";
import { animal, flock, flyer } from "./ambient-fauna";
import { flyingFish } from "./ambient-fish";
import { kraken, krakenSurface } from "./ambient-kraken";
import { fieldResidents } from "./ambient-land";
import { contactPatch, Miniature } from "./ambient-model";
import { penguins } from "./ambient-penguins";
import { dolphinSurface, marine, monsterSurface, traveler } from "./ambient-travelers";
import { seaTurtle, turtleSurface } from "./ambient-turtle";
import { fieldEffect, weather, type TerrainWeather } from "./ambient-weather";
import type { OceanWake } from "./sea";
import { cargoVoyages } from "./cargo";
import { SAILBOAT_SCALE, swim, voyage } from "./voyages";

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const flightHeight = (kind: AmbientKind) => kind === "forest_bird" ? 64 : kind === "gull" ? 45 : kind === "butterfly" ? 23 : 0;

// A soft contact shadow grounds small feet and runners on the ice and
// remains visible in the lightweight renderer without a shadow map.
function contactShadow(group: THREE.Group, kind: AmbientKind, winter: boolean) {
  if (kind === "penguins") return; // Individual shadows follow each pair of feet.
  const ice = isAmbientIceActor(kind);
  if (!ice && kind !== "pedestrian" && !isAmbientWildlifeKind(kind)) return;
  const [length, width] = kind === "dog_sled" ? [25, 10] : kind === "ice_sailboat" ? [17, 12]
    : isAmbientWildlifeKind(kind) ? [9, 5] : [5, 3.5];
  const mesh = contactPatch(length, width, winter);
  if (ice) mesh.position.y = .43;
  group.add(mesh);
  return mesh.material;
}

function movingModel(group: THREE.Group, scene: AmbientScene, detailed: boolean, winter: boolean, mobile: boolean, water: boolean, wake?: OceanWake) {
  const { kind, wildlifeSpecies, path, pathKind } = scene;
  const model = new Miniature(detailed);
  if (wildlifeSpecies) animal(model, wildlifeSpecies, winter);
  else if (kind === "pedestrian") traveler(model, winter);
  else if (kind === "butterfly" || kind === "forest_bird" || kind === "gull") flyer(model, kind, mobile, winter);
  else if (kind === "penguins") penguins(model);
  else if (kind === "sea_turtle") seaTurtle(model, water);
  else if (kind === "kraken") kraken(model, water);
  else if (kind === "flying_fish") flyingFish(model, water);
  else if (kind === "sailboat" || kind === "pirate_ship" || kind === "dolphin" || kind === "leviathan" || kind === "sea_serpent" || isAmbientIceActor(kind)) {
    marine(model, kind, water, scene.heading);
  }
  model.finish();
  model.material.transparent = true;
  group.add(model.root);
  const shadow = contactShadow(group, kind, winter);
  // Fit the enlarged actors inside the original safe corridors. Long tails
  // need more clearance than the small woodland and meadow animals.
  if (wildlifeSpecies) {
    const long = ["pheasant", "fox", "stag", "salamander", "newt", "field_mouse"].includes(wildlifeSpecies);
    model.root.scale.setScalar(long ? 1.43 : 1.78);
  } else if (kind === "pedestrian") model.root.scale.setScalar(1.48);
  else if (kind === "gull" || kind === "forest_bird" || kind === "butterfly") model.root.scale.setScalar(kind === "butterfly" ? 1.76 : 1.49);
  const height = isAmbientSeaActor(kind) || isAmbientIceActor(kind) ? -3.86 : kind === "pedestrian" ? 2.65 : flightHeight(kind);
  const duration = (scene.duration - (kind === "pedestrian" ? AMBIENT_WALK_REST : 0)) / 1000;
  let previous: number | undefined;
  return (t: number, p: number) => {
    if (!path) return;
    const movement = Math.min(t / duration, 1);
    const point = ambientPathPoint(path, movement, pathKind);
    const ahead = ambientPathPoint(path, movement + .003, pathKind);
    const yaw = Math.atan2(point.y - ahead.y, ahead.x - point.x);
    if (previous === undefined) group.rotation.y = yaw;
    else if (movement < 1) group.rotation.y += turn(group.rotation.y, yaw) * (1 - Math.exp(-13 * (t - previous)));
    previous = t;
    group.position.set(point.x, height, point.y);
    model.pose(Math.min(t, duration), kind === "pedestrian" ? movement : p);
    model.material.opacity = Math.min(1, t * 2.5, (1 - p) * scene.duration / 400);
    // The fish have separate splashes at each point of re-entry.
    if (wake && water && isAmbientSeaActor(kind) && kind !== "flying_fish") {
      // Express water samples in local coordinates using the smoothed yaw.
      const scale = kind === "sailboat" ? SAILBOAT_SCALE : kind === "dolphin" ? .51
        : kind === "sea_turtle" ? .58 : kind === "kraken" ? .78 : 1;
      wake.wakePose.value.set(point.x, point.y, Math.cos(group.rotation.y) / scale, -Math.sin(group.rotation.y) / scale);
      wake.wakeStrength.value = model.material.opacity;
      if (kind === "dolphin") wake.swimmer.value.set(15, dolphinSurface(p));
      else if (kind === "sea_turtle") wake.swimmer.value.set(26, turtleSurface(p) * .75);
      else if (kind === "kraken") wake.swimmer.value.set(30, krakenSurface(p));
      else if (isAmbientSeaCreatureKind(kind)) wake.swimmer.value.set(kind === "leviathan" ? 18 : 10, monsterSurface(p));
      else wake.swimmer.value.set(0, 0);
    }
    if (shadow) shadow.opacity = .54 * model.material.opacity;
  };
}

function removeScene(group: THREE.Group) {
  group.removeFromParent();
  const materials = new Set<THREE.Material>();
  group.traverse(object => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    if (object instanceof THREE.Mesh) {
      object.geometry.dispose();
      materials.add(object.material);
    }
  });
  for (const material of materials) material.dispose();
}

// Fit new routes inside the playable part of the tilted board. The full
// canvas extends beneath the toolbar and hand. Leave existing paths alone
// when the camera moves, so an animal never teleports mid-stride.
export function visibleIsland({ camera, width, height }: BoardCameraFrame, { fit, yaw, elevation }: ReturnType<typeof islandProjection>) {
  const across = width / fit;
  const along = height / (fit * Math.sin(elevation));
  const turn = Math.abs(Math.sin(yaw));
  const w = Math.max(1, across - turn * along);
  const h = Math.max(1, along - turn * across);
  const x = camera.x - w / 2, y = camera.y - h / 2;
  const dx = Math.sin(yaw) / Math.tan(elevation), dy = Math.cos(yaw) / Math.tan(elevation);
  // Follow the camera ray upwards for flight paths over tall trees.
  return (altitude = 0): AmbientBounds => ({
    x: x + altitude * dx, y: y + altitude * dy, width: w, height: h, harborView: "3d",
  });
}

/** The caller supplies active time. No timers, animation loops or DOM
 * listeners outlive the board, and a paused scene never needs to catch up. */
export function makeAmbient(game: CatanView, winter: boolean, detailed: boolean, enabled: boolean,
  previewKind?: AmbientKind, previewAtmosphere = false, waterEnabled = true, terrainWeather?: TerrainWeather, wake?: OceanWake,
  shipStyle: CatanShipStyle = "classic") {
  const group = new THREE.Group();
  group.name = "living-island";
  const { board } = game;
  const herd = flock(group, game, detailed, winter, previewKind === "sheep");
  terrainWeather?.reset();
  if (wake) wake.wakeStrength.value = 0;
  if (!enabled) return {
    group, update: () => {}, setWater: () => {}, dispose: () => {},
    setGame: (next: CatanView) => herd.setBlocked(next.robberHex),
  };

  // The sky spans the island, independent of the current zoom.
  const extent = (axis: "x" | "y") => Math.max(...board.vertices.map(v => Math.abs(v[axis]))) + 174;
  const x = extent("x"), y = extent("y");
  const bounds: AmbientBounds = { x: -x, y: -y, width: 2 * x, height: 2 * y, harborView: "3d" };
  const compact = typeof window !== "undefined" ? window.matchMedia("(max-width: 639px)") : null;
  const state = { available: true, blocked: false, mobile: false, winterEnabled: winter, preferSea: !winter };
  const random = ambientRandom(game.id + ":island-life");
  const monsters = { first: [11_000, 16_000], repeat: [25_000, 36_000] } as const;
  const scheduler = new AmbientSchedule(random, {
    pirate_ship: { first: [350, 800], repeat: [40_000, 55_000] },
    sailboat: { first: [18_000, 25_000], repeat: [43_000, 60_000] },
    dolphin: { first: [4_000, 7_000], repeat: [20_000, 30_000] },
    leviathan: monsters, sea_serpent: monsters,
    flying_fish: { first: [13_000, 18_000], repeat: [54_000, 78_000] },
    sea_turtle: { first: [16_000, 23_000], repeat: [65_000, 95_000] },
    kraken: { first: [27_000, 38_000], repeat: [72_000, 108_000] },
    penguins: { first: [600, 1100], repeat: [35_000, 52_000] },
  });
  const sky = weather(group, game, bounds, detailed, previewAtmosphere, terrainWeather, winter);
  const residents = fieldResidents(group, game, detailed, winter);
  const cargo = cargoVoyages(group, board, shipStyle, winter, detailed);
  const create = (kind: AmbientKind, area: AmbientBounds) => {
    // The permanent 3D flock moves independently of the transient wildlife queue.
    if (kind === "sheep") return null;
    if (kind === "pirate_ship" || kind === "sailboat") return voyage(board, area, kind === "pirate_ship", random);
    if (kind === "dolphin" || isAmbientSeaCreatureKind(kind) || isIslandEncounter(kind)) return swim(board, area, kind, random);
    // The 3D desert has a ridge at the back. Its dust rises 65 units
    // farther forward than the path used by the painted tile.
    const region = kind === "desert_dust" ? { ...area, y: area.y - 65 } : area;
    const details = createAmbientScene(kind, game, region, random);
    if (details?.hexId !== undefined && residents.occupied(details.hexId)) return null;
    // All four terrain types reserve the sunward edge for walking animals.
    // Keep the existing route planner's choice of field and species.
    if (details?.path && details.hexId !== undefined && isAmbientWildlifeKind(kind)) {
      const field = board.hexes[details.hexId];
      if (!pointInAmbientBounds({ x: field.x, y: field.y + 37 }, area, 18)) return null;
      const start = { x: field.x - 8, y: field.y + 37 };
      const end = { x: field.x + 8, y: field.y + 37 };
      details.path = random() < .5 ? [start, end, start] : [end, start, end];
    }
    return details;
  };

  function spawn(scene: AmbientScene) {
    const root = new THREE.Group();
    root.name = scene.wildlifeSpecies ?? scene.kind;
    group.add(root);
    const pose = scene.kind === "smoke" || scene.kind === "wind" || scene.kind === "desert_dust"
      ? fieldEffect(root, scene, game, winter, detailed, terrainWeather)
      : movingModel(root, scene, detailed, winter, state.mobile, waterEnabled, wake);
    return { root, scene, pose };
  }

  const actors = new Map<string, ReturnType<typeof spawn>>();
  let nextCheck = 0;
  // Wake geometry depends on the water preference. Keep the voyage and all
  // other deadlines intact if it changes while a boat is crossing the bay.
  function setWater(value: boolean) {
    if (value === waterEnabled) return;
    waterEnabled = value;
    for (const [id, actor] of actors) if (isAmbientSeaActor(actor.scene.kind)) {
      removeScene(actor.root);
      actors.set(id, spawn(actor.scene));
    }
  }
  // Construction, upgrades and robber moves can change routes. Keep all other
  // actors running and preserve the original deadlines of rare encounters.
  function setGame(next: CatanView) {
    game = next;
    herd.setBlocked(game.robberHex);
    residents.setGame(game);
    scheduler.prune(scene => ambientSceneValid(scene, game));
    nextCheck = -1;
  }

  function update(seconds: number, blocked = false, viewport?: ReturnType<typeof visibleIsland>, menuOpen = false) {
    const ms = seconds * 1000;
    if (ms >= nextCheck) {
      state.mobile = compact?.matches ?? false;
      state.blocked = blocked;
      const plan = (kind: AmbientKind) => create(kind, viewport?.(flightHeight(kind)) ?? bounds);
      let scenes = scheduler.tick(ms, state, plan);
      if (previewKind && nextCheck === 0) scenes = scheduler.preview(previewKind, ms, state, plan);
      nextCheck = ms + 320;
      for (const scene of scenes) {
        nextCheck = Math.min(nextCheck, scene.startedAt + scene.duration);
        if (!actors.has(scene.id)) actors.set(scene.id, spawn(scene));
      }
      for (const [id, actor] of actors) if (!scenes.some(scene => scene.id === id)) {
        removeScene(actor.root);
        actors.delete(id);
      }
      residents.choose(seconds, blocked, state.mobile, viewport?.() ?? bounds, scenes);
    }
    residents.pose(seconds);
    cargo?.(seconds, menuOpen || blocked, waterEnabled);
    herd.update(seconds, blocked, viewport?.());
    sky(ms, state.mobile, blocked, waterEnabled, game.robberHex);
    terrainWeather?.clearWind();
    if (wake) wake.wakeStrength.value = 0;
    for (const { scene, pose } of actors.values()) {
      const elapsed = ms - scene.startedAt;
      pose(elapsed / 1000, elapsed / scene.duration);
    }
  }
  return { group, update, setGame, setWater, dispose: () => scheduler.dispose() };
}
