import * as THREE from "three";
import { kilnGeometry } from "./kiln";
import { scarecrowGeometry } from "./scarecrow";
import { glowDiscs, type LanternLight } from "./time-scenery";
import type { Point } from "./pieces-model";

export type FieldSite = { kind: "brick" | "grain"; id: number; x: number; z: number; side: number };
type Glow = Parameters<typeof glowDiscs>[0][number];

// The model, the visible glow and the light on the ground share the same anchor.
function point(frame: THREE.Matrix4, local: Point): Point {
  return new THREE.Vector3(...local).applyMatrix4(frame).toArray();
}

function batch(parent: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.Material,
  count: number, shadows = false) {
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = shadows;
  parent.add(mesh);
  return mesh;
}

function kilns(group: THREE.Group, sites: FieldSite[], winter: boolean, detailed: boolean,
  lights: LanternLight[], glows: Glow[]) {
  const { body, fire } = kilnGeometry(winter, detailed);
  const clay = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x30110a });
  const hot = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const domes = batch(group, "kilns", body, clay, sites.length, detailed);
  const flames = batch(group, "kiln-fire", fire, hot, sites.length);
  const count = detailed ? 10 : 3;
  const sparks = batch(group, "kiln-sparks", new THREE.OctahedronGeometry(.32),
    new THREE.MeshBasicMaterial({ color: 0xffbb38 }), sites.length * count);
  sparks.frustumCulled = false;
  const frames = sites.map(({ x, z, side }, i) => {
    const frame = new THREE.Matrix4().makeRotationY(-side * .53).setPosition(x, 0, z);
    domes.setMatrixAt(i, frame);
    flames.setMatrixAt(i, frame);
    const opening = point(frame, [0, 4.45, 10]);
    lights.push({ kind: "kiln", point: opening });
    glows.push({ point: opening, color: 0xff6611, radius: 13.5 },
      { point: point(frame, [0, 13.4, -1]), color: 0xff6222, radius: 7.8 });
    return frame;
  });

  const ember = new THREE.Matrix4(), tint = new THREE.Color();
  return (seconds: number) => {
    for (let i = 0; i < frames.length; i++) {
      const t = seconds + sites[i].id * 1.35;
      flames.setColorAt(i, tint.setScalar(.91 + .14 * Math.sin(t * 7.2)));
      for (let j = 0; j < count; j++) {
        const rise = (t * .42 + j * .38) % 1;
        const size = Math.sin(Math.PI * rise);
        ember.makeScale(size, size * 1.65, size)
          .setPosition(1.7 * Math.sin(t + j * 4.3) - 3.4 * rise, 13 + rise * 9.5, 1.27 * Math.cos(2*t + j*2.7))
          .premultiply(frames[i]);
        sparks.setMatrixAt(i * count + j, ember);
      }
    }
    sparks.instanceMatrix.needsUpdate = true;
    if (flames.instanceColor) flames.instanceColor.needsUpdate = true;
  };
}

function scarecrows(group: THREE.Group, sites: FieldSite[], winter: boolean, detailed: boolean,
  lights: LanternLight[], glows: Glow[]) {
  const { coat, head, lantern } = scarecrowGeometry(winter, detailed);
  const cloth = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  // Keep the stitched face readable in the shadow of the brim.
  cloth.customProgramCacheKey = () => "scarecrow";
  cloth.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>",
      "outgoingLight += .27 * diffuseColor.rgb;\n#include <opaque_fragment>");
  };
  const glass = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const pose = new THREE.Object3D();
  const updates: Array<(seconds: number) => void> = [];
  // Reflect the whole batch, not individual instance matrices. Three.js
  // determines the front face once per draw call, including in the shadow pass.
  for (const side of [-1, 1]) {
    const row = sites.filter(site => site.side === side);
    if (!row.length) continue;
    const field = new THREE.Group();
    field.scale.x = side;
    group.add(field);
    const coats = batch(field, "scarecrows", coat, cloth, row.length, detailed);
    const heads = batch(field, "straw-hats", head, cloth, row.length, detailed);
    const lamps = batch(field, "harvest-lanterns", lantern, glass, row.length);
    const frames = row.map(({ x, z }, i) => {
      const frame = new THREE.Matrix4().makeRotationY(-.13).setPosition(x * side, 0, z);
      coats.setMatrixAt(i, frame);
      const bulb = point(frame, [7.87, 8.42, 2.4]);
      bulb[0] *= side;
      lights.push({ kind: "harvest", point: bulb });
      glows.push({ point: bulb, color: 0xffc239, radius: 15 });
      return frame;
    });
    updates.push(seconds => {
      for (let i = 0; i < frames.length; i++) {
        const t = seconds + row[i].id * 1.35;
        const sway = Math.sin(t * 1.3);
        pose.position.set(-.26, 15.34, .32);
        pose.rotation.set(-.58, .075, .09 + .028 * sway, "YXZ");
        pose.updateMatrix();
        heads.setMatrixAt(i, pose.matrix.premultiply(frames[i]));
        pose.position.set(7.87, 12.41, 2.4);
        pose.rotation.set(.064 * sway, 0, .111 * Math.sin(t * 1.72), "XYZ");
        pose.updateMatrix();
        lamps.setMatrixAt(i, pose.matrix.premultiply(frames[i]));
      }
      heads.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
    });
  }
  return (seconds: number) => { for (const update of updates) update(seconds); };
}

export function makeFieldLights(sites: FieldSite[], winter: boolean, detailed: boolean) {
  const group = new THREE.Group(), lights: LanternLight[] = [], glows: Glow[] = [];
  const clay = sites.filter(site => site.kind === "brick");
  const grain = sites.filter(site => site.kind === "grain");
  const heat = clay.length ? kilns(group, clay, winter, detailed, lights, glows) : undefined;
  const breeze = grain.length ? scarecrows(group, grain, winter, detailed, lights, glows) : undefined;
  if (glows.length) group.add(glowDiscs(glows, true));
  function update(seconds: number) {
    heat?.(seconds);
    breeze?.(seconds);
  }
  update(0);
  return { group, lights, update };
}
