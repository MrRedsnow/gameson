import * as THREE from "three";
import type { Board } from "@/lib/catan";
import { ambientRandom } from "@/lib/catan-ambient";
import { MIN_BOARD_ZOOM } from "@/lib/catan-camera";
import { harborLayouts } from "@/lib/catan-harbor";
import { oceanFragment, oceanTexture, oceanVertex } from "./ocean";
import { boatHeading } from "./pieces-harbors";
import { seaLighting, skyReflection } from "./daylight";
import type { IslandTime } from "@/lib/catan-time-of-day";

const shelf = 128;
const level = -4;

// A half-unit per shade is enough for the curl of foam around every hex.
// Only rasterize the bounds of each exposed shore, once per board.
function coastField(board: Board, detailed: boolean) {
  const { vertices, edges, hexes } = board;
  const size = detailed ? 768 : 384;
  const harbors = harborLayouts(board, "3d");
  const span = 2 * Math.max(
    ...vertices.map(v => Math.max(Math.abs(v.x), Math.abs(v.y)) + shelf + 4),
    ...harbors.map(({boat}) => Math.max(Math.abs(boat.x), Math.abs(boat.y)) + 42),
  );
  const step = span / size;
  const data = new Uint8Array(size * size * 2).fill(255);
  const pixel = (p: number) => Math.floor(p / step + size / 2);
  for (const edge of edges) {
    if (edge.hexes.length !== 1) continue;
    const a = vertices[edge.a], b = vertices[edge.b];
    const dx = b.x - a.x, dz = b.y - a.y;
    const lengthSq = dx * dx + dz * dz;
    const x0 = pixel(Math.min(a.x, b.x) - shelf), x1 = pixel(Math.max(a.x, b.x) + shelf);
    const z0 = pixel(Math.min(a.y, b.y) - shelf), z1 = pixel(Math.max(a.y, b.y) + shelf);
    for (let j = z0; j <= z1; j++) {
      const z = (j + .5) * step - span / 2 - a.y;
      for (let i = x0; i <= x1; i++) {
        const x = (i + .5) * step - span / 2 - a.x;
        const t = Math.max(0, Math.min(1, (x * dx + z * dz) / lengthSq));
        const u = x - t * dx, v = z - t * dz;
        const d = Math.round(Math.sqrt(u * u + v * v) * 255 / shelf);
        const index = (j * size + i) * 2;
        if (d < data[index]) data[index] = d;
      }
    }
  }
  // The unsigned distance also grows inland. Flatten every inland row so a
  // high crest can never break through the field or a road in the interior.
  for (const {x, y} of hexes) {
    for (let j = pixel(y - 54); j <= pixel(y + 54); j++) {
      const z = Math.abs((j + .5) * step - span / 2 - y);
      const half = Math.sqrt(3) * Math.min(27, 54 - z);
      for (let i = pixel(x - half); i <= pixel(x + half); i++) data[2 * (j * size + i)] = 0;
    }
  }
  // The second channel pins the contact shadow and the little rim of white
  // water to each hull, even on stepped coasts and in the lighter renderer.
  for (const layout of harbors) {
    const { x, y } = layout.boat;
    const heading = boatHeading(layout);
    const sin = Math.sin(heading), cos = Math.cos(heading);
    for (let j = pixel(y - 39); j <= pixel(y + 39); j++) {
      const z = (j + .5) * step - span / 2 - y;
      for (let i = pixel(x - 39); i <= pixel(x + 39); i++) {
        const u = (i + .5) * step - span / 2 - x;
        const bow = (u * cos - z * sin) / 22;
        const side = (u * sin + z * cos) / 9;
        const index = 2 * (j * size + i) + 1;
        data[index] = Math.min(data[index], Math.round(Math.sqrt(bow*bow + side*side) * 150));
      }
    }
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RGFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { map, span };
}

// Smaller, irregular facets around the island, widening out to the horizon.
// The outer rows cover a portrait/landscape viewport even at the minimum zoom.
function seaBed(span: number, detailed: boolean, ice: boolean) {
  const random = ambientRandom("tide");
  const spacing = (detailed ? 9 : 15) * (ice ? 1.65 : 1);
  const axis = [0];
  let step = spacing;
  while (axis.at(-1)! < 9000) {
    const p = axis.at(-1)!;
    if (p > span * .58) step *= 1.14;
    axis.push(p + step);
  }
  axis.unshift(...axis.slice(1).reverse().map(v => -v));
  const n = axis.length;
  const coordinates = [], triangles = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = axis[i] + (random() - .5) * spacing * .48;
    const z = axis[j] + (random() - .5) * spacing * .48;
    coordinates.push(x, level + (random() - .5) * (ice ? .82 : .38), z);
    if (!i || !j) continue;
    const a = j * n + i, b = a - n, c = b - 1, d = a - 1;
    if (random() > .5) triangles.push(c,d,a, a,b,c);
    else triangles.push(c,d,b, b,d,a);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(coordinates, 3));
  geometry.setIndex(triangles);
  return geometry;
}

const common = `
  uniform sampler2D coast;
  uniform float span;
  uniform float time;
  uniform float overview;
  varying vec3 point;
  varying vec3 swells;
  vec2 coastAt(vec2 p) { return texture2D(coast, p / span + 0.5).rg * vec2(128.0,1.7); }
  float offshoreWeight(vec2 water) {
    return overview * smoothstep(32., 120., water.x) * smoothstep(1., 1.7, water.y);
  }
  // Broken ridges of sand beyond the coastal shelf, in island coordinates.
  float sandbanks(vec2 q, float roughness) {
    vec2 bend = q + .09 * sin(q.yx * vec2(7., 9.) + q * 3.);
    float ridge = length(bend * vec2(1., .89)) + roughness * .11;
    float arc = 1. - smoothstep(.01, .15, abs(ridge - .64));
    float gaps = sin(6.4 * q.x + 3.8 * q.y) - .68 * cos(8.7 * q.y - 4.1 * q.x);
    return arc * smoothstep(-.63, .69, gaps + roughness);
  }
  float sunlight(vec2 q, vec2 wind) {
    float lane = q.x - .45 * q.y + .22 + .13 * wind.x;
    return exp(-16. * lane * lane) * smoothstep(-.14, .5, -q.y + .19 * wind.y);
  }
`;

const vertexShader = common + `
  void main() {
    point = position;
    vec2 p = position.xz;
    #ifdef ICE
      swells = vec3(sin(0.048*p.x + 0.013*p.y), cos(0.065*p.y), 0.);
    #else
      vec2 coastData = coastAt(p);
      float depth = smoothstep(20., 108., coastData.x) * smoothstep(1.,1.7,coastData.y);
      float a = dot(p,vec2(0.017,0.087)) + time * 1.18;
      float b = dot(p,vec2(-0.052,0.060)) - time * 0.87;
      float c = dot(p,vec2(0.053,0.135)) + time * 1.57;
      swells = vec3(sin(a + 0.72*cos(b)), sin(b), cos(c));
      float swell = dot(swells,vec3(0.56,0.29,0.15));
      // Steeper forward faces and a compressed lip on the crest.
      point.y += mix(.86, 3.8, depth) * (swell + 0.24*swell*swell);
      point.z += depth * 1.65*cos(a);
    #endif
    gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.);
  }
`;

// These palettes are authored in display space for the canvas, like the HUD.
// Flat triangle normals keep the changing wave faces visible from overhead.
const fragmentShader = common + skyReflection + `
  void main() {
    vec2 p = point.xz;
    vec3 n = normalize(cross(dFdx(point), dFdy(point)));
    vec2 coastData = coastAt(p);
    float d = coastData.x;
    // At great distances blend into the deep sea before the outer rows stretch.
    float detail = 1. - smoothstep(.48,.86,length(p) / span);
    float shimmer = (swells.x * 0.62 + swells.y * 0.38) * detail;
    float slope = dot(n.xz, vec2(-0.75,0.95)) * detail;
    #ifdef ICE
      #ifdef CHRISTMAS_ICE
      // Pale shore ice gives way to deep winter blue with a soft band of
      // green reflected light. Keep it anchored to the frozen surface.
      float offshore = smoothstep(4.,126.,d);
      float glow = sin(.012*p.x + .015*p.y + .76*swells.y);
      vec3 color = mix(vec3(.64,.89,.92), vec3(.08,.26,.43), offshore);
      color += vec3(.015,.13,.09)*smoothstep(-.4,1.,glow)*offshore*detail;
      #else
      vec3 color = mix(vec3(0.42,0.80,0.90), vec3(0.25,0.53,0.76), smoothstep(4.,118.,d));
      #endif
      color += vec3(0.75,0.8,0.6)*(shimmer * 0.052 + slope * 1.35);
      // Broken, sharply cut seams in the ice, strongest near the coast.
      vec2 cracks = abs(fract((p * mat2(.73,.68,-.68,.73) + 32.*swells.xy)/118.) - .5);
      float vein = 1. - smoothstep(.001,.012,min(cracks.x,cracks.y));
      color = mix(color, vec3(0.88,0.98,1.), 0.4*vein*smoothstep(-.4,.74,swells.y));
      color = mix(color, vec3(.91,.99,1.), (1.-smoothstep(3.,7.,d))*.82);
    #else
      float front = d + 2.4 * shimmer;
      vec3 lagoon = mix(vec3(.33,.90,.80), vec3(.035,.65,.77), smoothstep(4.,45.,front));
      vec3 color = mix(lagoon, vec3(.045,.37,.64), smoothstep(24.,132.,front));
      float light = clamp(slope*.41 + shimmer*.045,-.13,.19);
      color += light * vec3(.44,.88,.86);
      color += vec3(.052,.085,.075) * smoothstep(.108,.118,light);
      // Tapered bands of glancing light break into patches of white water.
      float lip = (swells.x + swells.y*.27 + swells.z*.25)*detail;
      float caps = smoothstep(1.25,1.36,lip) * smoothstep(-.085,.08,slope);
      float glint = smoothstep(.26,.31,slope) * smoothstep(-.45,.50,swells.x);
      color = mix(color, vec3(.70,.97,1.), .59*caps + glint*.23);
      // Wide and tall screens see past the fine mesh. Continue the swell in
      // world space there without stretching highlights across large faces.
      if (detail < 1.) {
        float a = sin(.063*p.y + .017*p.x + time*1.18 + .84*cos(.031*p.x - .48*time));
        float b = sin(.075*p.y - .043*p.x - time*.87 + .86*cos(.015*p.y + .027*p.x));
        float wave = .54*a + .28*b + .18*cos(.16*p.y + .011*p.x + time*1.57);
        color += vec3(.32,.68,.85)*(1.-detail)*(.081*wave + .066*smoothstep(.68,.77,wave));
      }
      if (overview > 0.) {
        // The lightweight sea uses broad analytic waves and keeps its
        // existing facets, without sampling a second texture.
        vec2 q = p / span;
        vec2 bed = sin(q * vec2(13., 21.) + 1.7 * sin(q.yx * 19.));
        float bank = sandbanks(q, .42 * bed.x * bed.y) * smoothstep(-1.3, .48, bed.x + bed.y);
        float phase = dot(p, vec2(.015, .04)) + 1.26 * time + 1.7 * sin(.019 * p.x + bed.y);
        float roll = sin(phase);
        float crossSea = sin(dot(p, vec2(-.021,.067)) - 1.35 * time + bed.x);
        float sun = sunlight(q, .32 * bed);
        // Continue the triangle highlights beyond the fine part of the mesh.
        vec2 grid = vec2(p.x + .31 * p.y, p.y) / vec2(15., 9.) + .42 * bed + .24 * vec2(crossSea, roll);
        vec2 tri = floor(grid) + step(1., dot(fract(grid), vec2(1.))) * .5;
        tri = fract(tri * vec2(.113, .137));
        float face = fract(dot(tri, tri.yx + 19.31) * (tri.x + tri.y)) - .5;
        float wave = roll * .56 + crossSea * .44 + .34 * face + .14 * shimmer;
        float crest = smoothstep(.95,1.12,wave);
        vec3 shelf = mix(color, vec3(.04,.79,.78), .67 * bank);
        shelf += vec3(.09,.19,.2) * (wave * .39 + bed.x * bed.y * .21 + face * .25 - .18);
        shelf += vec3(.95,.97,.88) * sun * (.06 + .17 * smoothstep(.76,1.,wave));
        shelf = mix(shelf, vec3(.69,.94,1.), crest * (.21 + .45 * sun + .28 * bank));
        color = mix(color, shelf, offshoreWeight(coastData));
      }
      if (d < 26.) {
        float curl = sin(.44*p.x + .26*p.y + time*.73) * sin(.31*p.y - .15*p.x);
        float edge = d + 1.8*curl + 1.6*shimmer - 1.3*sin(time);
        float foam = 1.-smoothstep(2.4,4.0,edge);
        float ripple = 1.-smoothstep(.45,1.65,abs(edge - 8. + 2.*sin(time + shimmer)));
        color = mix(color, vec3(.88,1.,.98), max(foam, ripple*smoothstep(-.48,.46,curl + shimmer)*.9));
      }
    #endif
    // Small groups of sunlit facets out at sea. Keep these in world space
    // so they travel with the waves when the player drags or zooms.
    vec2 cell = p / vec2(87.,61.);
    vec2 tile = floor(cell);
    float seed = fract(52.982 * fract(dot(tile,vec2(.06711,.005837))));
    vec2 sparkle = abs(fract(cell) - vec2(.15 + seed*.7,.21 + fract(seed*37.)*.57));
    float pulse = smoothstep(.67,1.,sin(time*1.52 + seed*45.));
    float flare = (sparkle.x + sparkle.y + 75.*sparkle.x*sparkle.y);
    color = mix(color,vec3(.95,1.,1.), .88*pulse*(1.-smoothstep(.004,.095,flare))*smoothstep(20.,81.,d));
    color *= .88 + .12*detail;
    color *= 0.62 + 0.38*smoothstep(.85,1.42,coastData.y);
    #ifndef ICE
      float bow = abs(coastData.y - 1.04 + .14*shimmer);
      color = mix(color,vec3(.85,1.,1.), (1.-smoothstep(.055,.185,bow))*(.63 + .29*swells.y));
    #endif
    gl_FragColor = vec4(reflectedSky(color, p, d, shimmer + 3. * slope), 1.);
  }
`;

export type OceanWake = {
  wakePose: { value: THREE.Vector4 };
  wakeStrength: { value: number };
  swimmer: { value: THREE.Vector2 };
};

export function makeSea(board: Board, winter: boolean, detailed: boolean) {
  const { map, span } = coastField(board, detailed);
  const waves = detailed && !winter ? oceanTexture() : null;
  const phase = { value: 0 };
  const daylight = { value: seaLighting.noon };
  const overview = { value: 0 };
  // The scheduler admits one passing ship or swimmer at a time.
  const wake: OceanWake | undefined = waves ? {
    wakePose: { value: new THREE.Vector4() }, wakeStrength: { value: 0 }, swimmer: { value: new THREE.Vector2() },
  } : undefined;
  const material = new THREE.ShaderMaterial({
    lights: !!waves,
    uniforms: {
      time: phase, coast: { value: map }, span: { value: span }, overview, daylight,
      ...wake,
      ...(waves && { waves: { value: waves }, ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights) }),
    },
    defines: winter ? { ICE: 1, ...(detailed && { CHRISTMAS_ICE: 1 }) } : {},
    vertexShader: waves ? common + oceanVertex : vertexShader,
    fragmentShader: waves ? common + skyReflection + oceanFragment : fragmentShader,
  });
  material.addEventListener("dispose", () => {
    map.dispose();
    waves?.dispose();
  });
  const surface = new THREE.Mesh(seaBed(span, detailed, winter), material);
  surface.name = winter ? "pack-ice" : "ocean";
  if (waves) {
    surface.receiveShadow = true;
    // Let the opaque island fill depth before shading the surrounding sea.
    surface.renderOrder = 1;
  }
  function setZoom(zoom: number) {
    overview.value = winter ? 0 : 1 - THREE.MathUtils.smoothstep(zoom, MIN_BOARD_ZOOM, 1.22);
  }
  function setTime(time: IslandTime) {
    daylight.value = seaLighting[time];
  }
  return { surface, phase, setZoom, setTime, wake };
}
