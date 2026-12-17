import * as THREE from "three";
import type { Board } from "@/lib/catan";
import type { LanternLight } from "./time-scenery";
import { buildingYaw } from "./pieces";

// A single overhead depth pass for the whole island. Each lamp then traces
// short rays through the height field, only within its own patch of ground.
// Both passes are shared by all sources, even on a fully built island.
const altitude = 80;
const layer = 1;
function lightPass(span: number, detailed: boolean) {
  const size = detailed ? 1280 : 704;
  const height = new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  // Red carries the direct lamp light, green the softer, paler disc light.
  const light = new THREE.WebGLRenderTarget(size, size, { format: THREE.RGFormat, depthBuffer: false });
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, depthPacking: THREE.BasicDepthPacking });
  const camera = new THREE.OrthographicCamera(-span/2, span/2, span/2, -span/2, 0, altitude);
  camera.layers.set(layer);
  camera.position.y = altitude;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);

  const material = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: {
      span: { value: span }, heights: { value: height.texture },
      forward: { value: new THREE.Vector2(Math.sin(buildingYaw), Math.cos(buildingYaw)) },
    },
    defines: { STEPS: detailed ? 26 : 14 },
    vertexShader: `
      attribute vec4 lamp;
      attribute vec3 strength;
      attribute vec2 direction;
      uniform float span;
      varying vec4 source;
      varying vec3 emission;
      varying vec2 paneNormal;
      varying vec2 offset;
      void main() {
        source = lamp;
        emission = strength;
        paneNormal = direction;
        offset = position.xy * vec2(1., -1.) * lamp.w;
        gl_Position = vec4((lamp.xz + offset) * vec2(2., -2.) / span, 0., 1.);
      }
    `,
    fragmentShader: `
      uniform sampler2D heights;
      uniform float span;
      uniform vec2 forward;
      varying vec4 source;
      varying vec3 emission;
      varying vec2 paneNormal;
      varying vec2 offset;
      float heightAt(vec2 p) {
        return texture2D(heights, .5 + p * vec2(1., -1.) / span).r * ${altitude}.;
      }
      void main() {
        float distanceXZ = length(offset);
        if (distanceXZ >= source.w) discard;
        // Let neighboring discs overlap softly at the sides of each hex,
        // fading out just before the corners.
        if (emission.z > 0.) {
          float pool = 1. - smoothstep(11., source.w, distanceXZ);
          gl_FragColor = vec4(0., emission.z * pool, 0., 1.);
          return;
        }
        bool pane = dot(paneNormal, paneNormal) > .5;
        float intensity;
        float eaves = 0.;
        if (pane) {
          float along = dot(offset, paneNormal);
          if (along <= 0.) discard;
          float across = abs(dot(offset, vec2(paneNormal.y, -paneNormal.x)));
          // Project a widening pool from the aperture, with soft edges.
          float width = 1.65 + .34 * along;
          if (across > 1.42 * width) discard;
          intensity = emission.y * (1. - smoothstep(.34, 1.42, across / width));
          // A height field records the roof above a pane as a solid.
          // Leave that short overhang open for rays leaving the wall.
          eaves = 4.2 / along;
        } else {
          float facing = dot(offset, forward) / max(.01, distanceXZ);
          intensity = emission.x + emission.y * smoothstep(-.3, .65, facing);
        }
        vec2 p = source.xz + offset;
        float h = heightAt(p);
        if (h > source.y + 2.) discard;
        float visibility = 1.;
        for (int i = 1; i < STEPS; ++i) {
          float t = float(i) / float(STEPS);
          if (1. - t < eaves) break;
          float obstacle = heightAt(p - t * offset) - mix(h, source.y, t);
          visibility = min(visibility, 1. - smoothstep(.45, 1.45, obstacle));
        }
        float falloff = 1. - smoothstep(0., source.w, distanceXZ);
        gl_FragColor = vec4(intensity * falloff * visibility, 0., 0., 1.);
      }
    `,
  });
  const patches = new THREE.Mesh(new THREE.InstancedBufferGeometry(), material);
  patches.layers.set(layer);
  patches.frustumCulled = false;
  function setLights(lights: LanternLight[]) {
    patches.geometry.dispose();
    const geometry = patches.geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([
      -1,-1,0, 1,-1,0, 1,1,0, -1,-1,0, 1,1,0, -1,1,0,
    ], 3));
    const profile = {
      house: { radius: 36, ambient: .27, cone: .45 },
      window: { radius: 38, ambient: 0, cone: 1.18 },
      road: { radius: 18, ambient: .54, cone: 0 },
      pasture: { radius: 29, ambient: .85, cone: 0 },
      mine: { radius: 16, ambient: .83, cone: 0 },
      kiln: { radius: 16, ambient: .83, cone: 0 },
      harvest: { radius: 18, ambient: .54, cone: 0 },
      token: { radius: 53, ambient: 0, cone: 0 },
    };
    const data = lights.flatMap(({ point, kind }) => [...point, profile[kind].radius]);
    const strength = lights.flatMap(({ kind }) => [profile[kind].ambient, profile[kind].cone, kind === "token" ? .33 : 0]);
    const directions = lights.flatMap(lamp => lamp.kind === "window" ? lamp.direction : [0, 0]);
    geometry.setAttribute("lamp", new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
    geometry.setAttribute("strength", new THREE.InstancedBufferAttribute(new Float32Array(strength), 3));
    geometry.setAttribute("direction", new THREE.InstancedBufferAttribute(new Float32Array(directions), 2));
    geometry.instanceCount = lights.length;
  }
  function render(renderer: THREE.WebGLRenderer, world: THREE.Scene) {
    const target = renderer.getRenderTarget();
    const previous = world.overrideMaterial;
    const shadows = renderer.shadowMap.needsUpdate;
    try {
      renderer.shadowMap.needsUpdate = false;
      world.overrideMaterial = depth;
      renderer.setRenderTarget(height);
      renderer.render(world, camera);
      renderer.setRenderTarget(light);
      renderer.render(patches, camera);
    } finally {
      renderer.setRenderTarget(target);
      world.overrideMaterial = previous;
      renderer.shadowMap.needsUpdate = shadows;
    }
  }
  function dispose() {
    patches.geometry.dispose();
    material.dispose();
    depth.dispose();
    height.dispose();
    light.dispose();
  }
  return { setLights, render, dispose, texture: light.texture };
}

export function makeNightLighting(board: Board, detailed: boolean) {
  const span = 2 * Math.max(...board.vertices.map(v => Math.max(Math.abs(v.x), Math.abs(v.y)))) + 90;
  const nightMap = { value: null as THREE.Texture | null };
  const nightSpan = { value: 0 };
  const installed = new WeakSet<THREE.Material>();
  let pass: ReturnType<typeof lightPass> | undefined;

  function receive(object: THREE.Object3D) {
    if (!(object instanceof THREE.Mesh)) return;
    const material = object.material;
    if (!(material instanceof THREE.MeshLambertMaterial || material instanceof THREE.MeshStandardMaterial)) return;
    object.layers.enable(layer);
    if (installed.has(material)) return;
    installed.add(material);
    // Keep weather, painted windows and the pieces' custom depth priority.
    const prepare = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + "-lanterns";
    material.onBeforeCompile = (shader, renderer) => {
      prepare.call(material, shader, renderer);
      Object.assign(shader.uniforms, { nightMap, nightSpan });
      shader.fragmentShader = `
        uniform sampler2D nightMap;
        uniform float nightSpan;
      ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
        if (nightSpan > 0.) {
          vec3 point = cameraPosition - vViewPosition * mat3(viewMatrix);
          vec2 uvLight = .5 + point.xz * vec2(1., -1.) / nightSpan;
          vec2 light = texture2D(nightMap, uvLight).rg;
          float power = light.r * (1. - smoothstep(5., 14., point.y));
          float diffuse = light.g * (1. - smoothstep(4., 29., point.y));
          outgoingLight += vec3(1., .77, .48) * (.085 + .6 * diffuseColor.rgb) * diffuse;
          // Keep the dark trim and player paint readable even under two lamps.
          #ifdef ISLAND_PIECE
            outgoingLight += vec3(.63, .33, .13) * (.035 + min(diffuseColor.rgb, vec3(.76))) * power;
          #else
            outgoingLight += vec3(1., .42, .105) * (.14 + 1.17 * diffuseColor.rgb) * power;
          #endif
        }
        #include <opaque_fragment>
      `);
    };
    material.needsUpdate = true;
  }
  function dispose() {
    pass?.dispose();
    pass = undefined;
    nightMap.value = null;
    nightSpan.value = 0;
  }
  function setLights(lights: LanternLight[]) {
    if (!lights.length) return dispose();
    pass ??= lightPass(span, detailed);
    pass.setLights(lights);
    nightMap.value = pass.texture;
    nightSpan.value = span;
  }
  function render(renderer: THREE.WebGLRenderer, world: THREE.Scene) {
    if (!pass) return;
    world.traverseVisible(receive);
    pass.render(renderer, world);
  }
  return { setLights, render, dispose, uniforms: { nightMap, nightSpan } };
}
