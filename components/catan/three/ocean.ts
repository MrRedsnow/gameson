import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from "three";
import { ambientRandom } from "@/lib/catan-ambient";

// One periodic patch of wind waves. RG = slope, B = height, A = light
// concentrated on the seabed. The same patch drives displacement and shading.
export function oceanTexture() {
  const size = 256, mask = size - 1;
  const random = ambientRandom("open-water");
  const slopes = new Float32Array(size * size * 4);
  const sine = Float32Array.from({ length: size }, (_, i) => Math.sin(2 * Math.PI * i / size));

  // Integer wave vectors wrap seamlessly. Different directions and phases
  // keep crests short, with most of the energy travelling with the wind.
  for (let i = 0; i < 64; i++) {
    const angle = (random() - .5) * 2.45;
    const k = 4 + random() * 10;
    const u = Math.round(k * Math.sin(angle)), v = Math.round(k * Math.cos(angle));
    const phase = Math.floor(random() * size);
    for (let y = 0, j = 0; y < size; y++) {
      let a = phase + y * v;
      for (let x = 0; x < size; x++, j += 4, a += u) {
        const slope = sine[(a + size / 4) & mask] * .056 / k;
        slopes[j] += slope * u;
        slopes[j + 1] += slope * v;
        slopes[j + 2] += sine[a & mask] * .42 / k;
      }
    }
  }

  // Refract parallel rays through the wave slopes and accumulate where
  // they converge. Do this once, then let the shader advect the caustics.
  for (let y = 0, j = 0; y < size; y++) for (let x = 0; x < size; x++, j += 4) {
    const px = x + slopes[j] * 14, py = y + slopes[j + 1] * 14;
    const left = Math.floor(px), top = Math.floor(py);
    const dx = px - left, dy = py - top;
    for (let v = 0; v <= 1; v++) for (let u = 0; u <= 1; u++) {
      const index = ((top + v) & mask) * size + ((left + u) & mask);
      slopes[index * 4 + 3] += (u ? dx : 1 - dx) * (v ? dy : 1 - dy);
    }
  }
  const bytes = new Uint8ClampedArray(slopes.length);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = i % 4 === 3 ? 47 * slopes[i] : 127.5 + 127.5 * slopes[i];
  }
  const map = new DataTexture(new Uint8Array(bytes.buffer), size, size);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = LinearMipmapLinearFilter;
  map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

const waves = `
  uniform sampler2D waves;
  vec3 swell(vec2 p) {
    return texture2D(waves, (p + time * vec2(-3.1, 10.1)) / 480.).rgb * 2. - 1.;
  }
  const mat2 crossWind = mat2(.8, .6, -.6, .8);
  vec3 chop(vec2 p) {
    return texture2D(waves, (crossWind * p + time * vec2(2.2, 6.8)) / 190.).rgb * 2. - 1.;
  }
  // Long, cross-running waves still have readable faces at island scale.
  vec3 groundswell(vec2 p) {
    vec3 wave = texture2D(waves, (p * crossWind + time * vec2(3., 19.)) / 1460.).rgb * 2. - 1.;
    return vec3(crossWind * wave.xy, wave.z);
  }
`;

export const oceanVertex = waves + `
  #include <common>
  #include <shadowmap_pars_vertex>
  void main() {
    vec2 p = position.xz;
    vec2 water = coastAt(p);
    float openSea = smoothstep(13., 98., water.x) * smoothstep(.98, 1.7, water.y);
    vec3 a = swell(p), b = chop(p);
    point = position;
    // Shift energy to the long waves without lifting the sea over passing boats.
    float height = a.z + .42 * b.z;
    if (overview > 0.) height = mix(height, .66 * height + .84 * groundswell(p).z, offshoreWeight(water));
    point.y += mix(.74, 3.65, openSea) * height;
    vec4 worldPosition = modelMatrix * vec4(point, 1.);
    vec3 transformedNormal = normalMatrix * vec3(0., 1., 0.);
    #include <shadowmap_vertex>
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

export const oceanFragment = waves + `
  uniform bool receiveShadow;
  uniform vec4 wakePose;
  uniform float wakeStrength;
  uniform vec2 swimmer;
  #include <common>
  #include <packing>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  void main() {
    vec2 p = point.xz;
    vec2 water = coastAt(p);
    float d = water.x, hull = water.y;

    // Short waves ride across the longer swell. Sample in world space so
    // panning, zooming and stopping the animation never move the shoreline.
    vec3 a = swell(p), b = chop(p);
    vec3 wind = texture2D(waves, (p + time * vec2(-1., 4.)) / 2300.).xyz * 2. - 1.;
    float offshore = offshoreWeight(water);
    vec3 roll = overview > 0. ? groundswell(p) : vec3(0.);
    vec2 drift = 2.2 * a.xy + 1.3 * b.xy;
    vec4 c = texture2D(waves, (p + drift + time * vec2(1.3, 3.8)) / 74.);
    vec4 f = texture2D(waves, ((p + drift * .68) * crossWind + time * vec2(-.8, 2.2)) / 26.);
    vec2 ripples = (c.xy - .5) * .68 + crossWind * (f.xy - .5) * .44;
    vec2 slopes = a.xy * .41 + (b.xy * crossWind) * .29 + ripples + .17 * wind.xy;
    slopes = mix(slopes, .66 * slopes + .32 * roll.xy, offshore);
    slopes *= (.53 + .41 * smoothstep(2., 86., d)) * (.66 + .34 * smoothstep(.8, 1.65, hull));
    vec3 normal = normalize(vec3(-slopes.x, 1., -slopes.y));

    // The camera is orthographic. All sight lines share its backward axis.
    vec3 eye = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
    vec3 reflected = reflect(-eye, normal);
    float fresnel = .0204 + .9796 * pow(1. - clamp(dot(eye, normal), 0., 1.), 5.);
    vec3 sky = mix(vec3(1., 1.18, 1.32), vec3(.13, .39, .87), smoothstep(0., .98, reflected.y));

    // Shallow sand shows through the turquoise shelf. Red and green light
    // are absorbed faster than blue as the optical path grows longer.
    float undulation = .8 * a.z + .45 * b.z + .3 * (c.z - .5);
    float depth = max(0., d + 6. * undulation + 7. * slopes.y);
    vec3 transmission = exp(-vec3(.086, .025, .014) * depth);
    vec3 sand = vec3(.55, .81, .59);
    float sunlit = .92 + .34 * undulation + .74 * slopes.x - .52 * slopes.y + .31 * wind.z;
    vec3 body = mix(vec3(.001, .052, .126), sand, transmission) * max(.25, sunlit);
    float caustics = c.a * .72 + f.a * .28;
    body += vec3(.19, .45, .34) * (caustics - .15) * exp(-.029 * depth);
    body *= .66 + .34 * smoothstep(0., 6., d);

    // Reflected sky and the broad halo around a tighter sun reflection.
    vec3 sun = normalize(vec3(-.37, .61, -.8));
    float spec = clamp(dot(reflected, sun), 0., 1.);
    float light = .073 * pow(spec, 24.) + .31 * pow(spec, 280.) + 2.4 * pow(spec, 1600.);
    // Sun breaks through in patches. Subdue tiny highlights when the view
    // covers many wavelets per pixel, especially in the phone overview.
    float footprint = max(length(dFdx(p)), length(dFdy(p)));
    light *= (1. - .68 * smoothstep(1., 4., footprint)) * (.24 + .76 * smoothstep(-.55, .25, wind.z - .72 * p.y / span));
    if (overview > 0.) {
      // The coast map ends at 128 units. Farther out, sample the same
      // seamless height field at fixed coordinates for submerged banks.
      vec2 q = p / span;
      vec3 bed = texture2D(waves, q * .137 + vec2(.23, .64)).rgb * 2. - 1.;
      float shoal = texture2D(waves, crossWind * q * .62 + .036 * bed.xy).z * 2. - 1.;
      float coral = texture2D(waves, q * 2.81 + .064 * bed.xy).z * 2. - 1.;
      float bank = sandbanks(q, shoal + .24 * coral);
      float relief = .67 * bed.z + .28 * shoal + .18 * coral + .09 * undulation + .54 * bank;
      float shelf = smoothstep(.26, .65, relief);
      vec3 deep = mix(vec3(.001,.023,.10), vec3(.001,.12,.25), smoothstep(-.48, .42, relief));
      vec3 sandbar = mix(vec3(.002,.24,.31), vec3(.055,.54,.48), smoothstep(.4,.91,relief));
      float shade = .9 + .55 * roll.z + .47 * roll.x - .4 * roll.y + .41 * wind.z;
      vec3 bottom = mix(deep, sandbar, shelf) * max(.24, .52 * shade + .48 * sunlit);
      bottom += vec3(.063,.22,.19) * shelf * (caustics + .65 * coral);
      body = mix(body, bottom, offshore);

      // A broken path of sunlight, wider and softer than the tiny glints.
      float sunPath = sunlight(q, wind.xz);
      light *= 1. + offshore * (2.9 * sunPath - .34);
      light += offshore * sunPath * (.025 + .27 * pow(spec, 58.));
      // Crests break in groups. The shorter waves interrupt the foam.
      float crest = .41 * roll.z + .37 * a.z + .29 * b.z + .36 * (c.z - .5);
      float cap = smoothstep(.36,.57,crest + .13 * shelf) * smoothstep(-.08,.32,roll.y + a.y * .68);
      body = mix(body, vec3(.68,.91,1.), cap * offshore * (.47 + .5 * c.a));
    }
    vec3 color = mix(body, sky, fresnel) + light * vec3(1., .97, .87);
    color *= .27 + .73 * smoothstep(.78, 1.51, hull);

    // Thin broken wash, a following breaker, and disturbed water under bows.
    float foamNoise = .42 * c.z + .58 * f.z + .37 * caustics;
    float shore = d + 4.1 * undulation + 1.2 * sin(time * 1.42 + a.z * 3.) + 2. * (f.z - .5);
    float breaker = abs(shore - 9. - 3.5 * sin(time * 1.1 + b.z * 2.));
    float foam = 1. - smoothstep(.8, 6., shore);
    foam += .41 * (1. - smoothstep(0., 3.5, breaker));
    foam = max(foam, .36 * (1. - smoothstep(.02, .24, abs(hull - 1.03 + .21 * undulation))));
    // Let the same moving ripples that light the water break up the bow wave
    // and the widening, gradually dispersing wash behind the stern.
    if (wakeStrength > 0.) {
      vec2 relative = p - wakePose.xy;
      vec2 course = wakePose.zw;
      float along = dot(relative, course);
      float aft = 31. - along;
      float side = abs(dot(relative, vec2(-course.y, course.x)) + 2.8 * (f.z - .5) + 1.8 * a.x);
      if (swimmer.x > 0.) {
        // A faint silhouette follows the animal under the water. Only the
        // part breaking the surface churns up a ribbon of foam on each side.
        if (abs(along) < 70. && side < 36.) {
          float outline = length(vec2(along / 48., side / swimmer.x));
          float contact = swimmer.y;
          float shade = 1. - smoothstep(.44, 1.45, outline);
          color *= 1. - wakeStrength * shade * (.29 + .27 * contact);
          float wash = 1. - smoothstep(.02, .38, abs(outline - 1.));
          float tail = smoothstep(18., 42., -along) * (1. - smoothstep(42., 70., -along));
          wash = max(wash, tail * (1. - smoothstep(1., swimmer.x, side)) * .7);
          foam = max(foam, wash * contact * wakeStrength * (.28 + .54 * f.a));
        }
      } else if (aft > 0. && aft < 96. && side < 30.) {
        float fade = wakeStrength * smoothstep(0., 8., aft) * (1. - smoothstep(52., 96., aft));
        float width = 8. * smoothstep(0., 18., aft) + .16 * aft;
        float crest = 1. - smoothstep(.4, 3.4 + .045 * aft, abs(side - width));
        float trail = smoothstep(43., 61., aft) * (1. - smoothstep(1., 16., side));
        float froth = max(crest, trail * .82) * fade;
        color = mix(color, vec3(.07,.53,.64), froth * .68);
        foam = max(foam, froth * (.75 + .4 * (f.a - .5)));
      }
    }
    float bubbles = smoothstep(.69, 1.26, foam + foamNoise) * min(1., 1.65 * foam);
    color = mix(color, vec3(.81, .97, 1.), bubbles * .92);
    // Reuse the island's sun shadow for piers, sails and coastal buildings.
    color *= mix(vec3(.29, .45, .54), vec3(1.), getShadowMask());
    gl_FragColor = vec4(color, 1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb = reflectedSky(gl_FragColor.rgb, p, d, 2.8 * slopes.y + .5 * wind.x);
  }
`;
