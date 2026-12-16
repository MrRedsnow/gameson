import * as THREE from "three";
import type { Hex } from "@/lib/catan";
import { ambientRandom, pointInAmbientBounds, type AmbientBounds, type AmbientGame, type AmbientScene } from "@/lib/catan-ambient";
import { ibex, owl } from "./ambient-alpine";
import { fennec, sheepdog } from "./ambient-canines";
import { beaver, hen } from "./ambient-farm";
import { contactPatch, Miniature } from "./ambient-model";

const residents = { owl, ibex, beaver, hen, sheepdog, fennec };
const habitats = { wood: "owl", ore: "ibex", brick: "beaver", grain: "hen", wool: "sheepdog", desert: "fennec" } as const;
const duration = 8;
const { smoothstep } = THREE.MathUtils;

// Keep the articulated rig on the CPU. All joints use the same material, so
// the renderer can draw the entire animal with a single multi-draw command.
function resident(resource: Hex["resource"], detailed: boolean, winter: boolean) {
  const model = new Miniature(detailed);
  const rig = new THREE.Group();
  rig.add(model.root);
  const species = habitats[resource];
  residents[species](model, winter);
  model.finish();
  model.material.transparent = true;
  const vertices = model.parts.reduce((sum, part) => sum + part.geometry.attributes.position.count, 0);
  const mesh = new THREE.BatchedMesh(model.parts.length, vertices, 0, model.material);
  mesh.name = species;
  mesh.castShadow = mesh.receiveShadow = detailed;
  mesh.frustumCulled = mesh.perObjectFrustumCulled = mesh.sortObjects = false;
  const joints = model.parts.map(part => mesh.addInstance(mesh.addGeometry(part.geometry)));
  const shadow = contactPatch(resource === "wood" ? 5 : 8, 4.1, winter);
  mesh.add(shadow);
  const turn = resource === "grain" || resource === "brick" ? .32 : .19;
  function pose(hex: Hex, direction: number, time: number) {
    const p = Math.min(1, time / duration);
    // Two short walks separated by a pause to feed, dig or look around.
    const stride = Math.min(0, p - .3) + Math.max(0, p - .7);
    const rest = smoothstep(p, .22, .3) - smoothstep(p, .7, .78);
    const yaw = .07 + (turn - .07) * rest;
    rig.rotation.y = direction === 1 ? -yaw : yaw - Math.PI;
    mesh.position.set(hex.x + direction * stride * 40, 0, hex.y + clearing(hex) - 38 * stride * stride);
    model.pose(time, p);
    rig.updateMatrixWorld();
    for (let i = 0; i < model.parts.length; i++) {
      const part = model.parts[i];
      mesh.setVisibleAt(joints[i], part.visible);
      if (part.visible) mesh.setMatrixAt(joints[i], part.matrixWorld);
    }
    model.material.opacity = smoothstep(Math.min(time, duration - time), 0, .45);
    shadow.material.opacity = .58 * model.material.opacity;
    shadow.rotation.y = rig.rotation.y;
  }
  return { mesh, pose };
}

// The desert has a flat center between the dunes. On productive fields the
// open strip in front of the number is clear of the relief and grazing sheep.
function clearing(hex: Hex) { return hex.resource === "desert" ? 0 : 38; }

export function fieldResidents(group: THREE.Group, game: AmbientGame, detailed: boolean, winter: boolean) {
  const random = ambientRandom(game.id + ":residents");
  const fields = game.board.hexes.map(hex => ({ hex, last: random() - 1 }));
  const rotation = Array.from(new Set(fields.map(field => field.hex.resource)), resource => ({
    resource, fields: fields.filter(field => field.hex.resource === resource), last: random() - 1,
  }));
  const models = new Map<Hex["resource"], ReturnType<typeof resident>>();
  const active = new Map<number, { model: ReturnType<typeof resident>; hex: Hex; start: number; direction: number }>();
  let next = .7;

  function clear(hex: Hex) {
    if (game.robberHex === hex.id) return false;
    // A tall building on the near corner can hide the entire animal.
    return hex.resource === "desert" || !game.board.vertices[hex.vertices[2]].owner;
  }
  function hide(id: number) {
    active.get(id)!.model.mesh.visible = false;
    active.delete(id);
  }
  function setGame(nextGame: AmbientGame) {
    game = nextGame;
    for (const [id, { hex }] of active) if (!clear(hex)) hide(id);
  }
  function choose(now: number, blocked: boolean, mobile: boolean, view: AmbientBounds, scenes: AmbientScene[]) {
    const limit = detailed && !mobile ? 2 : 1;
    for (const [id, { hex, start }] of active) {
      if (now >= start + duration || active.size > limit || !pointInAmbientBounds(hex, view, -54)) hide(id);
    }
    if (blocked || active.size >= limit || now < next) return;
    // Rotate among visible habitats first, then among their individual tiles.
    // Each species has one reusable rig regardless of the island size.
    for (const habitat of rotation.sort((a, b) => a.last - b.last)) {
      const { resource } = habitat;
      let model = models.get(resource);
      if (model?.mesh.visible) continue;
      const field = habitat.fields.sort((a, b) => a.last - b.last).find(({ hex }) =>
        clear(hex) && !scenes.some(scene => scene.hexId === hex.id) &&
        pointInAmbientBounds({ x: hex.x, y: hex.y + clearing(hex) }, view, 23));
      if (!field) continue;
      if (!model) {
        model = resident(resource, detailed, winter);
        models.set(resource, model);
        group.add(model.mesh);
      }
      model.mesh.visible = true;
      field.last = habitat.last = now;
      active.set(field.hex.id, { model, hex: field.hex, start: now, direction: random() < .5 ? 1 : -1 });
      next = now + duration / limit + random() * 1.1;
      return;
    }
  }
  function pose(now: number) {
    for (const { hex, model, direction, start } of active.values()) model.pose(hex, direction, now - start);
  }
  return { setGame, choose, pose, occupied: (id: number) => active.has(id) };
}
