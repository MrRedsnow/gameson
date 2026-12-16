import * as THREE from "three";
import type { CatanView } from "@/lib/catan";
import type { BoardCameraFrame, islandProjection } from "@/lib/catan-camera";
import {
  AMBIENT_WALK_REST, AmbientSchedule, ambientPathPoint, ambientRandom, ambientSceneValid, ambientSheep, createAmbientScene,
  isAmbientIceActor, isAmbientSeaActor, isAmbientWildlifeKind, pointInAmbientBounds, type AmbientBounds, type AmbientKind, type AmbientScene,
} from "@/lib/catan-ambient";
import { animal, flock, flyer } from "./ambient-fauna";
import { Miniature } from "./ambient-model";
import { marine, traveler } from "./ambient-travelers";
import { fieldEffect, weather, type TerrainWeather } from "./ambient-weather";

const turn = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const flightHeight = (kind: AmbientKind) => kind === "forest_bird" ? 64 : kind === "gull" ? 45 : kind === "butterfly" ? 23 : 0;

// A soft contact shadow grounds small feet and runners on the ice and
// remains visible in the lightweight renderer without a shadow map.
function contactShadow(group: THREE.Group, kind: AmbientKind, winter: boolean) {
  const ice = isAmbientIceActor(kind);
  if (!ice && kind !== "pedestrian" && !isAmbientWildlifeKind(kind)) return;
  const [length, width] = kind === "dog_sled" ? [25, 10] : kind === "ice_sailboat" ? [17, 12]
    : isAmbientWildlifeKind(kind) ? [9, 5] : [5, 3.5];
  const geometry = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).fill(1), 4);
  for (let i = 1; i < colors.count; i++) colors.setW(i, 0);
  geometry.setAttribute("color", colors);
  const material = new THREE.MeshBasicMaterial({ color: winter ? 0x213f65 : 0x24172a, transparent: true, vertexColors: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = ice ? .43 : .09;
  mesh.scale.set(length, 1, width);
  group.add(mesh);
  return material;
}

function movingModel(group: THREE.Group, scene: AmbientScene, detailed: boolean, winter: boolean, mobile: boolean, water: boolean) {
  const { kind, wildlifeSpecies, path, pathKind } = scene;
  const model = new Miniature(detailed);
  if (wildlifeSpecies) animal(model, wildlifeSpecies, winter);
  else if (kind === "pedestrian") traveler(model, winter);
  else if (kind === "butterfly" || kind === "forest_bird" || kind === "gull") flyer(model, kind, mobile, winter);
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
  previewKind?: AmbientKind, previewAtmosphere = false, waterEnabled = true, terrainWeather?: TerrainWeather) {
  const group = new THREE.Group();
  group.name = "living-island";
  const { board } = game;
  const sheep = ambientSheep(board).map(member => {
    const hex = board.hexes[member.hexId];
    const point = { x: hex.x + 25 * Math.sign(member.point.x - hex.x), y: hex.y + 18 * Math.sign(member.point.y - hex.y) };
    return { ...member, point };
  });
  const herd = flock(group, sheep, detailed, winter);
  herd.setBlocked(game.robberHex);
  terrainWeather?.reset();
  if (!enabled) return {
    group, update: () => {}, setWater: () => {}, dispose: () => {},
    setGame: (next: CatanView) => herd.setBlocked(next.robberHex),
  };

  // The sky spans the island, independent of the current zoom.
  const extent = (axis: "x" | "y") => Math.max(...board.vertices.map(v => Math.abs(v[axis]))) + 174;
  const x = extent("x"), y = extent("y");
  const bounds: AmbientBounds = { x: -x, y: -y, width: 2 * x, height: 2 * y, harborView: "3d" };
  const compact = typeof window !== "undefined" ? window.matchMedia("(max-width: 639px)") : null;
  const state = { available: true, blocked: false, mobile: false, winterEnabled: winter };
  const random = ambientRandom(game.id + ":island-life");
  const scheduler = new AmbientSchedule(random);
  const sky = weather(group, game, bounds, detailed, previewAtmosphere, terrainWeather, winter);
  const create = (kind: AmbientKind, area: AmbientBounds) => {
    // The 3D desert has a ridge at the back. Its dust rises 65 units
    // farther forward than the path used by the painted tile.
    const region = kind === "desert_dust" ? { ...area, y: area.y - 65 } : area;
    const details = createAmbientScene(kind, game, region, random);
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
    if (scene.kind === "sheep" && scene.path) {
      const index = sheep.findIndex(s => s.hexId === scene.hexId && s.sheepIndex === scene.sheepIndex);
      // Move from the same grazing position used by the static flock.
      const origin = sheep[index].point;
      const start = scene.path[0];
      const path = scene.path.map(point => ({ x: point.x + origin.x - start.x, y: point.y + origin.y - start.y }));
      const rest = herd.restYaw(index);
      const outward = Math.atan2(path[0].y - path[1].y, path[1].x - path[0].x);
      const walk = (t: number, p: number) => {
        const point = ambientPathPoint(path, p, "polyline");
        const stride = Math.min(1, p * 8, (1 - p) * 8);
        const yaw = outward + Math.PI * THREE.MathUtils.smoothstep(p, .44, .56);
        herd.put(index, point.x, point.y, yaw + turn(yaw, rest) * (1 - stride), t, stride);
      };
      return { root, scene, pose: walk, reset: () => herd.rest(index) };
    }
    const pose = scene.kind === "smoke" || scene.kind === "wind" || scene.kind === "desert_dust"
      ? fieldEffect(root, scene, game, winter, detailed, terrainWeather)
      : movingModel(root, scene, detailed, winter, state.mobile, waterEnabled);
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
    scheduler.prune(scene => ambientSceneValid(scene, game));
    nextCheck = -1;
  }

  function update(seconds: number, blocked = false, viewport?: ReturnType<typeof visibleIsland>) {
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
        actor.reset?.();
        removeScene(actor.root);
        actors.delete(id);
      }
    }
    sky(ms, state.mobile, blocked, waterEnabled);
    terrainWeather?.clearWind();
    for (const { scene, pose } of actors.values()) {
      const elapsed = ms - scene.startedAt;
      pose(elapsed / 1000, elapsed / scene.duration);
    }
  }
  return { group, update, setGame, setWater, dispose: () => scheduler.dispose() };
}
