import * as THREE from "three";
import { ambientRandom, type AmbientBounds, type AmbientScene } from "@/lib/catan-ambient";
import { atmosphereCloudFrame, atmosphereFogFrame, createAtmosphere } from "@/lib/catan-atmosphere";
import type { CatanView } from "@/lib/catan";
import { chimneyTop } from "./pieces";

// Smoke, clouds and drifting particles are clusters of translucent volumes. Each cluster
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

export function weather(group: THREE.Group, game: CatanView, bounds: AmbientBounds, detailed: boolean, preview: boolean) {
  const spec = createAtmosphere(game.board, bounds, game.id);
  const random = ambientRandom(game.id + ":sky");
  const clouds = spec.clouds.map((cloud, index) => {
    const { mesh, place } = cluster(group, 0xffffff, 7, detailed);
    mesh.name = "cloud";
    // Cream sunlit tops and a shared blue underside give a single cloud
    // silhouette without adding a lighting pass for each puff.
    const vertices = mesh.geometry.attributes.position;
    const shade = new THREE.Color(0x87bce1), light = new THREE.Color(0xfffdf0);
    const colors = new THREE.Float32BufferAttribute(new Float32Array(vertices.count * 3), 3);
    const color = new THREE.Color();
    for (let i = 0; i < vertices.count; i++) {
      color.lerpColors(shade, light, THREE.MathUtils.smoothstep(vertices.getY(i) - .3 * vertices.getX(i), -.8, .45));
      colors.setXYZ(i, color.r, color.g, color.b);
    }
    mesh.geometry.setAttribute("color", colors);
    mesh.material.vertexColors = true;
    for (let i = 0; i < mesh.count; i++) {
      const radius = [.086, .14, .21, .16, .19, .13, .075][i] * (.89 + .24 * random());
      place(i, (index ? 1 : -1) * (i - 3) * .14, radius * .58, .08 * (random() - .5), radius, radius * .76, radius * .67);
    }
    return (ms: number, mobile: boolean) => {
      mesh.visible = !mobile || index === 0;
      if (!mesh.visible) return;
      const { point, width, opacity } = atmosphereCloudFrame(cloud, ms, 1, mobile);
      mesh.position.set(point.x, 80, point.y);
      mesh.scale.setScalar(width * .86);
      // Fade as the cloud passes over the projected playing area. The
      // camera tilts around 45°, so the ground beneath it appears farther up.
      let distanceSq = Infinity;
      for (const tile of game.board.hexes) {
        distanceSq = Math.min(distanceSq, (tile.x - point.x) ** 2 + (tile.y - point.y + 80) ** 2);
      }
      const offshore = THREE.MathUtils.smoothstep(distanceSq, (50 + width * .26) ** 2, (85 + width * .45) ** 2);
      mesh.material.opacity = opacity * (.16 + .89 * offshore);
    };
  });
  const fog = spec.fog && cluster(group, 0xc8e4ed, 7, detailed);
  if (fog) {
    fog.mesh.name = "sea-fog";
    fog.mesh.visible = false;
    for (let i = 0; i < 7; i++) fog.place(i, (i - 3) * .1, 0, .35 * Math.sin(i), .16, .22, .45);
  }
  return (ms: number, mobile: boolean, blocked: boolean) => {
    for (const cloud of clouds) cloud(ms, mobile);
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
        const radius = size * (1.61 + 3.28 * phase);
        place(i, origin.x + chimney.x + phase ** 2 * 12, chimney.y + 29 * phase,
          origin.y + chimney.z + Math.sin(t * 3 + i) * .55, radius, radius, radius);
      } else if (fields) {
        const field = fields[index];
        const angle = phase * Math.PI * 2;
        place(i, field.x - 31 + 62 * phase, (field.resource === "wood" ? 38 : 14) + Math.sin(angle + i) * 4,
          field.y + Math.sin(2.48 * i) * 21, size * 2.8, size * .46, size * .89, angle);
      } else if (scene.hexId !== undefined) {
        const field = game.board.hexes[scene.hexId];
        const radius = phase * 5 + 2;
        place(i, field.x - 9 + p * 18 + Math.cos(i + t * 5) * radius, 1 + phase * 18,
          field.y + 37 + Math.sin(i + t * 5) * radius, size * 2.5, size * 1.4, size * 1.81);
      }
    }
  };
}
