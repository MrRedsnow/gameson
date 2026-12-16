import * as THREE from "three";
import { ambientRandom, type AmbientBounds, type AmbientScene } from "@/lib/catan-ambient";
import { atmosphereCloudFrame, atmosphereFogFrame, atmosphereSurfFrame, createAtmosphere } from "@/lib/catan-atmosphere";
import type { CatanView } from "@/lib/catan";
import { chimneyTop } from "./pieces";

// Smoke, clouds and foam are clusters of translucent volumes. Each cluster
// submits one instanced draw, regardless of how many puffs it contains.
function cluster(group: THREE.Group, color: number, count: number, detailed: boolean) {
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, detailed ? 1 : 0),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }), count);
  mesh.frustumCulled = false;
  group.add(mesh);
  const pivot = new THREE.Object3D();
  function place(index: number, x: number, y: number, z: number, width: number, height: number, depth: number, angle = 0) {
    pivot.position.set(x, y, z);
    pivot.scale.set(width, height, depth);
    pivot.rotation.z = angle;
    pivot.updateMatrix();
    mesh.setMatrixAt(index, pivot.matrix);
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { mesh, place };
}

export function weather(group: THREE.Group, game: CatanView, bounds: AmbientBounds, detailed: boolean, surf: boolean, preview: boolean) {
  const spec = createAtmosphere(game.board, bounds, game.id);
  const random = ambientRandom(game.id + ":sky");
  const clouds = spec.clouds.map((cloud, index) => {
    const { mesh, place } = cluster(group, 0xfffcf4, 10, detailed);
    mesh.name = "cloud";
    for (let i = 0; i < mesh.count; i++) {
      const radius = .076 + .077 * random();
      place(i, i * .086 - .39, .03 * random(), .11 * (random() - .5), radius, radius * .42, radius * .71);
    }
    return (ms: number, mobile: boolean) => {
      mesh.visible = !mobile || index === 0;
      if (!mesh.visible) return;
      const { point, width, opacity } = atmosphereCloudFrame(cloud, ms, 1, mobile);
      mesh.position.set(point.x, 62, point.y);
      mesh.scale.setScalar(width * .81);
      mesh.material.opacity = opacity * .19;
    };
  });
  const fog = spec.fog && cluster(group, 0xc8e4ed, 7, detailed);
  if (fog) {
    fog.mesh.name = "sea-fog";
    fog.mesh.visible = false;
    for (let i = 0; i < 7; i++) fog.place(i, (i - 3) * .1, 0, .35 * Math.sin(i), .16, .22, .45);
  }
  const waves = (surf ? spec.surf : []).map((wave) => {
    const { mesh, place } = cluster(group, 0xeefffa, 18, detailed);
    mesh.name = "shore-foam";
    mesh.rotation.y = -Math.atan2(wave.tangent.y, wave.tangent.x);
    for (let i = 0; i < mesh.count; i++) place(i, (i - 8.5) * 2.17, 0, 1.14 * Math.sin(i * .61) + random(), 1.2 + random(), .3, .46 + random());
    return (ms: number) => {
      const frame = atmosphereSurfFrame(wave, ms);
      const offset = 2.1 + frame.crestOffset + frame.foamOffset;
      mesh.material.opacity = (frame.crestOpacity + frame.foamOpacity) * .74;
      mesh.visible = mesh.material.opacity > .01;
      mesh.scale.set(frame.foamScale, 1, 1 + frame.foamOffset * .6);
      mesh.position.set(wave.shore.x + wave.outward.x * offset, -3.76, wave.shore.y + wave.outward.y * offset);
    };
  });
  return (ms: number, mobile: boolean, blocked: boolean) => {
    for (const cloud of clouds) cloud(ms, mobile);
    for (const wave of waves) wave(ms);
    if (fog && spec.fog) {
      const frame = atmosphereFogFrame(spec.fog, ms, preview);
      fog.mesh.position.set(frame.point.x, -1, frame.point.y);
      fog.mesh.scale.set(frame.width, frame.height, frame.height);
      fog.mesh.visible = frame.opacity > .001 && (!blocked || fog.mesh.visible);
      fog.mesh.material.opacity = frame.opacity;
    }
  };
}

export function fieldEffect(group: THREE.Group, scene: AmbientScene, game: CatanView, winter: boolean, detailed: boolean) {
  const smoke = scene.kind === "smoke";
  const wind = scene.kind === "wind";
  const origin = scene.vertexId !== undefined ? game.board.vertices[scene.vertexId] : undefined;
  const chimney = origin?.building ? chimneyTop(origin.building) : null;
  const color = smoke ? 0xf0f1eb : winter ? 0xe7fbff : wind ? 0xffdf6c : 0xe8a359;
  const { mesh, place } = cluster(group, color, smoke ? 7 : detailed ? 22 : 12, detailed);
  const fields = scene.windFields?.map(id => game.board.hexes[id]);
  // The gust reaches successive fields with the same stagger as the map.
  const fieldCount = fields?.length ?? 1;
  const sweep = scene.duration / 1000 - .65 * (fieldCount - 1);
  return (t: number, p: number) => {
    const strength = Math.min(1, p * 6, (1 - p) * 6);
    mesh.material.opacity = (wind ? .91 : smoke ? .49 : .32) * strength;
    for (let i = 0; i < mesh.count; i++) {
      const index = i % fieldCount;
      const local = fields ? THREE.MathUtils.clamp((t - .65 * index) / sweep, 0, 1) : p;
      const phase = (local * 1.62 + i / mesh.count) % 1;
      const size = (.05 + Math.sin(phase * Math.PI)) * (fields ? Math.min(1, local * 6, (1 - local) * 6) : 1);
      if (smoke && origin && chimney) {
        const radius = size * (1.11 + 2.24 * phase);
        place(i, origin.x + chimney.x + phase ** 2 * 8, chimney.y + 21 * phase,
          origin.y + chimney.z + Math.sin(t * 3 + i) * .55, radius, radius, radius);
      } else if (fields) {
        const field = fields[index];
        const angle = phase * Math.PI * 2;
        place(i, field.x - 31 + 62 * phase, (field.resource === "wood" ? 22 : 7) + Math.sin(angle + i) * 3,
          field.y + Math.sin(2.48 * i) * 21, size * 1.96, size * .29, size * .56, angle);
      } else if (scene.hexId !== undefined) {
        const field = game.board.hexes[scene.hexId];
        const radius = phase * 5 + 2;
        place(i, field.x - 9 + p * 18 + Math.cos(i + t * 5) * radius, 1 + phase * 14,
          field.y + 37 + Math.sin(i + t * 5) * radius, size * 1.68, size, size * 1.29);
      }
    }
  };
}
