import type { DirectionalLight, HemisphereLight } from "three";
import type { IslandTime } from "@/lib/catan-time-of-day";

// Keep the same light objects and shadow map while the clock changes. The
// low sun moves from east to west and casts longer shadows across the board.
export function lightIsland(sun: DirectionalLight, sky: HemisphereLight, time: IslandTime, winter: boolean, detailed: boolean) {
  const festive = winter && detailed;
  switch (time) {
    case "morning":
      sun.position.set(570, 340, -290);
      sun.color.setHex(0xffbf83);
      sun.intensity = 2.85;
      sky.color.setHex(0xffdfec);
      sky.groundColor.setHex(0x9aa3dc);
      sky.intensity = 1.48;
      break;
    case "evening":
      sun.position.set(-590, 270, -330);
      sun.color.setHex(0xff883e);
      sun.intensity = 3.2;
      sky.color.setHex(0xe4add9);
      sky.groundColor.setHex(0x9c7ab6);
      sky.intensity = 1.25;
      break;
    case "night":
      sun.position.set(290, 595, -365);
      sun.color.setHex(0xa6caff);
      sun.intensity = 1.38;
      sky.color.setHex(0x879fe3);
      sky.groundColor.setHex(0x706099);
      sky.intensity = .98;
      break;
    case "noon":
      sun.position.set(-420, 590, 275);
      sun.color.setHex(festive ? 0xffe8c5 : winter ? 0xfff5e5 : 0xffefcf);
      sun.intensity = 2.45;
      sky.color.setHex(festive ? 0xb9d7ff : winter ? 0xd8ecff : 0xfff9f2);
      sky.groundColor.setHex(winter ? 0x9caee3 : 0x9b839f);
      sky.intensity = 1.74;
  }
}

export const seaLighting: Record<IslandTime, number> = { noon: 0, morning: 1, evening: 2, night: 3 };

// Both ocean shaders call this in display space. Keep the reflection in
// world coordinates so panning reveals different parts of its broken path.
export const skyReflection = `
  uniform int daylight;
  uniform float nightSpan;
  uniform sampler2D nightMap;
  vec3 reflectedSky(vec3 waterColor, vec2 p, float depth, float facet) {
    if (daylight == 0) return waterColor;
    bool night = daylight == 3;
    bool dawn = daylight == 1;
    vec2 axis = normalize(night ? vec2(.55, -.83) : vec2(dawn ? .86 : -.86, -.5));
    vec2 q = p / span;
    float along = dot(q, axis);
    float across = dot(q, vec2(-axis.y, axis.x));
    float offshore = smoothstep(0., 75., depth);
    float horizon = smoothstep(.03, .52, along);
    float lane = across + .036 * facet + .009 * sin(p.y * .34 + p.x * .02);
    float path = exp(-48. * lane * lane) * horizon;
    float gleam = smoothstep(.05, .75, facet + waterColor.g - .32);
    if (night) {
      vec3 sea = waterColor * vec3(.24, .39, .59) + vec3(.012, .012, .068);
      sea += vec3(.04, .25, .26) * (1. - offshore) * waterColor.g;
      // Shore lamps catch the nearest wave faces and the winter ice.
      if (nightSpan > 0. && depth < 45.) {
        vec2 uvLight = .5 + p * vec2(1., -1.) / nightSpan;
        float lantern = texture2D(nightMap, uvLight).r;
        sea += vec3(.49, .24, .06) * lantern * (.48 + .52 * gleam);
      }
      return sea + vec3(.62, .83, 1.) * path * (.15 + .55 * gleam);
    }
    vec3 tint = dawn ? vec3(.89, .84, .99) : vec3(.71, .47, .83);
    vec3 sea = waterColor * tint + (dawn ? vec3(.09,.03,.07) : vec3(.16,.018,.05));
    vec3 sky = dawn ? vec3(.98,.61,.49) : vec3(1.,.33,.16);
    float reflection = horizon * (.12 + .55 * offshore) + .17 * path;
    sea = mix(sea, sky * (.83 + .32 * waterColor.g), reflection);
    return sea + path * vec3(1., .77, .35) * (.13 + .67 * gleam);
  }
`;
