import * as THREE from "three";
import { ambientRandom, type AmbientBounds, type AmbientScene } from "@/lib/catan-ambient";
import {
  ATMOSPHERE_CLOUD_OPACITY, atmosphereCloudFrame, atmosphereFogFrame, atmosphereSurfFrame, createAtmosphere, type SurfSpec,
} from "@/lib/catan-atmosphere";
import type { CatanView } from "@/lib/catan";
import { chimneyTop } from "./pieces";

// Keep the two existing terrain draws. The living island only moves a few
// uniforms per frame, even on a large island with thousands of tree branches.
export function installWeather(ground: THREE.MeshLambertMaterial, relief: THREE.MeshLambertMaterial) {
  const shadows = [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)];
  const gusts = [new THREE.Vector2(), new THREE.Vector2(), new THREE.Vector2()];
  const breeze = new THREE.Vector3(); // phase, strength, occupied field
  const nuggets: { hexId: number; x: number; y: number; z: number }[] = [];
  const clearWind = () => { for (const gust of gusts) gust.set(0, 0); };
  for (const material of [ground, relief]) {
    material.onBeforeCompile = shader => {
      shader.uniforms.cloudShadows = { value: shadows };
      shader.uniforms.gusts = { value: gusts };
      shader.uniforms.breeze = { value: breeze };
      // The trunk/root stays fixed as the tips bend, matching the stagger of
      // the airborne leaves. A zero field number marks immovable scenery.
      shader.vertexShader = `
        varying vec2 cloudPlane;
        #ifdef USE_COLOR
          attribute float windField;
          uniform vec2 gusts[3];
          uniform vec3 breeze;
        #endif
      ` + shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        #ifdef USE_COLOR
          if (windField > 0.) {
            if (breeze.y > 0. && windField != breeze.z) {
              float wave = sin(position.x * .078 + position.z * .046 - breeze.x);
              transformed.x += wave * breeze.y * position.y * smoothstep(0., 11., position.y);
            }
            for (int i = 0; i < 3; i++) {
              if (windField == gusts[i].x) transformed.x += gusts[i].y * position.y * position.y;
            }
          }
        #endif
        // Project along the sun's rays to the plane at cloud altitude.
        cloudPlane = transformed.xz + (80. - transformed.y) * vec2(-420., 275.) / 590.;
      `);
      shader.fragmentShader = `
        varying vec2 cloudPlane;
        uniform vec4 cloudShadows[2];
        float shadeAt(vec4 cloud) {
          if (cloud.w == 0.) return 0.;
          vec2 d = (cloudPlane - cloud.xy) * cloud.z * vec2(2., 4.8);
          return cloud.w * (1. - smoothstep(.08, 1., dot(d, d)));
        }
      ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
        float shade = shadeAt(cloudShadows[0]) + shadeAt(cloudShadows[1]);
        outgoingLight *= 1. - vec3(.15, .12, .08) * shade;
        #include <opaque_fragment>
      `);
    };
  }
  return {
    shadows, gusts, clearWind, breeze, nuggets, mobile: false,
    reset() {
      clearWind();
      breeze.set(0, 0, 0);
      for (const shadow of shadows) shadow.w = 0;
    },
  };
}
export type TerrainWeather = ReturnType<typeof installWeather>;

// Put the highlights just above the actual gold seams. The peaks and other
// scenery still occlude them, and all fields share one small instance buffer.
function oreGlints(group: THREE.Group, nuggets: TerrainWeather["nuggets"]) {
  const star = new THREE.Shape();
  for (let i = 0; i < 8; ++i) {
    const angle = i * Math.PI / 4, radius = i % 2 ? .18 : 1;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
    if (i === 0) star.moveTo(x, y); else star.lineTo(x, y);
  }
  const mesh = new THREE.InstancedMesh(new THREE.ShapeGeometry(star),
    new THREE.MeshBasicMaterial({ color: 0xfff6bd, depthWrite: false }), nuggets.length);
  mesh.name = "ore-glints";
  mesh.frustumCulled = false;
  group.add(mesh);
  const pose = new THREE.Object3D();
  return (time: number, robber: number) => {
    mesh.count = 0;
    for (const point of nuggets) {
      const phase = (time + point.hexId * 3.17) % 8.5;
      if (phase > .86 || point.hexId === robber) continue;
      const size = Math.sin(Math.PI * phase / .86) ** 2;
      pose.position.set(point.x, point.y, point.z);
      pose.rotation.set(-.78, 0, .45 * (phase - .43));
      pose.scale.set(3.2 * size, 4.7 * size, 1);
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++, pose.matrix);
    }
    mesh.visible = mesh.count > 0;
    if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
  };
}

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

// Occasional breaking waves follow the same clear stretches of coast and
// timing as the map. The ocean shader handles the continuous wash underneath.
function breaker(group: THREE.Group, spec: SurfSpec, detailed: boolean) {
  const { shore, outward, tangent } = spec;
  const { mesh, place } = cluster(group, 0xe7fbff, detailed ? 23 : 15, false);
  mesh.name = "surf";
  mesh.rotation.y = -Math.atan2(tangent.y, tangent.x);
  const side = tangent.x * outward.y - tangent.y * outward.x;
  for (let i = 0; i < mesh.count; i++) {
    const u = 2 * i / (mesh.count - 1) - 1;
    const size = .9 + .32 * Math.sin(i * 1.77);
    place(i, 18 * u, .24 * Math.sin(i * 2.8), side * (3 * u * u + .69 * Math.cos(i * 2.63)),
      size * (detailed ? 1.63 : 2.1), .65 * size, size);
  }
  return (ms: number, active: boolean) => {
    const wave = atmosphereSurfFrame(spec, ms);
    const foam = wave.foamOpacity;
    mesh.visible = active && wave.crestOpacity + foam > .01;
    if (!mesh.visible) return;
    const d = 2 + wave.crestOffset + wave.foamOffset;
    mesh.position.set(shore.x + outward.x * d, -3.64 + .53 * foam, shore.y + outward.y * d);
    mesh.scale.set(wave.foamScale, 1 + 1.4 * foam, 1 + foam);
    mesh.material.opacity = Math.max(wave.crestOpacity, foam) * (detailed ? .64 : .93);
  };
}

// A loose layer among the trees and roofs, behind the near-camera snow.
// Depth testing hides flakes as they pass behind terrain or reach the ice.
function snowfall(group: THREE.Group, bounds: AmbientBounds, detailed: boolean, random: () => number) {
  const count = Math.min(120, Math.round(bounds.width * bounds.height / (detailed ? 9300 : 14000)));
  const { mesh, place } = cluster(group, 0xf1fbff, count, false);
  mesh.name = "snowfall";
  mesh.material.opacity = .76;
  const flakes = Array.from({ length: count }, () => ({
    x: bounds.x + random() * bounds.width, z: bounds.y + random() * bounds.height,
    radius: .88 + .76 * random(), period: 6000 + 5300 * random(), phase: random(),
  }));
  return (ms: number, mobile: boolean, blocked: boolean) => {
    mesh.visible = !blocked;
    if (blocked) return;
    mesh.count = mobile ? Math.ceil(count * .65) : count;
    for (let i = 0; i < mesh.count; i++) {
      const flake = flakes[i];
      const fall = (ms / flake.period + flake.phase) % 1;
      const radius = flake.radius * THREE.MathUtils.smoothstep(fall, 0, .13);
      const angle = ms * .0011 + i;
      place(i, flake.x + 14 * fall + Math.sin(angle) * 3, 104 - 112 * fall, flake.z + 2 * Math.cos(angle),
        radius, radius * .77, radius, angle);
    }
  };
}

export function weather(group: THREE.Group, game: CatanView, bounds: AmbientBounds, detailed: boolean, preview: boolean,
  terrain?: TerrainWeather, winter = false) {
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
      if (!mesh.visible) {
        if (terrain) terrain.shadows[index].w = 0;
        return;
      }
      const { point, width, opacity } = atmosphereCloudFrame(cloud, ms, 1, mobile);
      terrain?.shadows[index].set(point.x, point.y, 1 / width, opacity / ATMOSPHERE_CLOUD_OPACITY);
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
  const surf = winter ? [] : spec.surf.map(wave => breaker(group, wave, detailed));
  const glints = terrain?.nuggets.length ? oreGlints(group, terrain.nuggets) : null;
  const snow = winter ? snowfall(group, bounds, detailed, random) : null;
  const fog = spec.fog && cluster(group, 0xc8e4ed, 7, detailed);
  if (fog) {
    fog.mesh.name = "sea-fog";
    fog.mesh.visible = false;
    for (let i = 0; i < 7; i++) fog.place(i, (i - 3) * .1, 0, .35 * Math.sin(i), .16, .22, .45);
  }
  return (ms: number, mobile: boolean, blocked: boolean, water: boolean, robber: number) => {
    if (terrain) {
      terrain.mobile = mobile;
      terrain.breeze.set(ms * .00185, winter ? .026 : .038, robber + 1);
    }
    glints?.(ms / 1000, robber);
    for (const wave of surf) wave(ms, water);
    snow?.(ms, mobile, blocked);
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

export function fieldEffect(group: THREE.Group, scene: AmbientScene, game: CatanView, winter: boolean, detailed: boolean,
  terrain?: TerrainWeather) {
  const smoke = scene.kind === "smoke";
  const wind = scene.kind === "wind";
  const origin = scene.vertexId !== undefined ? game.board.vertices[scene.vertexId] : undefined;
  const chimney = origin?.building ? chimneyTop(origin.building) : null;
  const color = smoke ? 0xf0f1eb : winter ? 0xe7fbff : wind ? 0xffffff : 0xe8a359;
  const { mesh, place } = cluster(group, color, smoke ? 7 : detailed ? 22 : 12, detailed);
  const fields = scene.windFields?.map(id => ({ hex: game.board.hexes[id], progress: 0, strength: 0 }));
  // The gust reaches successive fields with the same stagger as the map.
  const fieldCount = fields?.length ?? 1;
  const sweep = scene.duration / 1000 - .65 * (fieldCount - 1);
  if (fields && !winter) {
    const leaf = new THREE.Color();
    for (let i = 0; i < mesh.count; i++) {
      const pine = fields[i % fieldCount].hex.resource === "wood";
      mesh.setColorAt(i, leaf.setHex(pine ? (i % 2 ? 0xb8e858 : 0x7dcc3d) : (i % 2 ? 0xffdf6c : 0xffbb39)));
    }
  }
  return (t: number, p: number) => {
    const strength = Math.min(1, p * 6, (1 - p) * 6);
    mesh.material.opacity = (wind ? .91 : smoke ? .49 : .32) * strength;
    fields?.forEach((field, index) => {
      const local = t - .65 * index;
      const progress = THREE.MathUtils.clamp(local / sweep, 0, 1);
      field.progress = progress;
      field.strength = terrain?.mobile && index === 2 ? 0 : Math.min(1, progress * 6, (1 - progress) * 6);
      const bend = field.hex.resource === "wood" ? .0012 : .008;
      // One full bow and recovery every 2.8 seconds, like the painted fields.
      const wave = .5 - .5 * Math.cos(local * 2 * Math.PI / 2.8);
      terrain?.gusts[index].set(field.hex.id + 1, bend * wave * field.strength);
    });
    for (let i = 0; i < mesh.count; i++) {
      const field = fields?.[i % fieldCount];
      const phase = ((field?.progress ?? p) * 1.62 + i / mesh.count) % 1;
      const size = (.05 + Math.sin(phase * Math.PI)) * (field?.strength ?? 1);
      if (smoke && origin && chimney) {
        const radius = size * (1.61 + 3.28 * phase);
        place(i, origin.x + chimney.x + phase ** 2 * 12, chimney.y + 29 * phase,
          origin.y + chimney.z + Math.sin(t * 3 + i) * .55, radius, radius, radius);
      } else if (field) {
        const { hex } = field;
        const angle = phase * Math.PI * 2;
        place(i, hex.x - 31 + 62 * phase, (hex.resource === "wood" ? 38 : 14) + Math.sin(angle + i) * 4,
          hex.y + Math.sin(2.48 * i) * 21, size * 2.8, size * .46, size * .89, angle);
      } else if (scene.hexId !== undefined) {
        const field = game.board.hexes[scene.hexId];
        const radius = phase * 5 + 2;
        place(i, field.x - 9 + p * 18 + Math.cos(i + t * 5) * radius, 1 + phase * 18,
          field.y + 37 + Math.sin(i + t * 5) * radius, size * 2.5, size * 1.4, size * 1.81);
      }
    }
  };
}
