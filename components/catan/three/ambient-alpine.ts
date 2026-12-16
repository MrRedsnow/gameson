import { MathUtils } from "three";
import { Miniature, sides } from "./ambient-model";

const ink = 0x221b32, ivory = 0xfff1cf, honey = 0xffb521;
const ease = MathUtils.smoothstep;

// Each twelve-unit approach and departure has three strides. The middle
// of the encounter is stationary, with both feet planted for a look around.
function strides(p: number) {
  return Math.min(3, p * 10) + Math.max(0, p * 10 - 7);
}

export function owl(model: Miniature, winter: boolean) {
  const mantle = winter ? 0xd4e3ff : 0xb05721;
  const tips = winter ? 0x3f506c : 0x602942;
  const breast = winter ? 0xffffff : ivory;
  const body = model.part();
  body.oval(mantle, [-.62, 0, 0], [3.54, 3.74, 3.34], .34);
  body.oval(breast, [1.01, -.15, 0], [2.41, 3.16, 2.71]);
  body.oval(tips, [-4.26, -1.29, 0], [2.95, .63, 1.67], .31);
  const head = model.part(body, [.59, 4.12, 0]);
  head.rotation.order = "YXZ";
  head.oval(mantle, [0, 0, 0], [3.6, 3.41, 4.09]);
  const eyes = model.part(head, [0, .25, 0]);
  const wings = sides.map(side => {
    body.taper(honey, [.11, -2.31, side * 1.29], [.45, -3.64, side * 1.32], .54, .38);
    body.oval(honey, [.62, -3.64, side * 1.32], [1.48, .55, .81]);
    head.taper(tips, [-.54, 1.76, side * 2.55], [-1.46, 4.07, side * 3.77], 1.29, .12);
    head.oval(breast, [2.22, -.04, side * 1.76], [1.7, 2.54, 2.25], .06, 0, -side * .31);
    eyes.oval(tips, [3.34, 0, side * 2.1], [1.13, 1.76, 1.72]);
    eyes.oval(honey, [3.74, 0, side * 2.29], [1, 1.55, 1.47]);
    eyes.oval(ink, [4.06, .08, side * 2.33], [.98, 1.17, 1.05]);
    eyes.oval(0xffffff, [4.81, .59, side * 2.54], [.37, .39, .38]);
    if (model.detailed) {
      head.taper(tips, [3.16, 1.53, side * .69], [2.96, 2.52, side * 3.61], .38, .08);
      for (let i = 0; i < 3; i++) {
        body.oval(tips, [3 - .17 * i, .16 - .79 * i, side * .9], [.33, .24, .52], 0, side * .54);
        body.oval(honey, [1.5, -3.75, side * (.7 + i * .6)], [.83, .4, .27]);
      }
    }

    const wing = model.part(body, [-.23, 1.32, side * 2.49]);
    wing.oval(mantle, [-.95, -1.3, side * .52], [2.92, 1.97, 1.09], .48);
    for (let i = 0; i < 3; i++) {
      wing.oval(tips, [-4 + 1.25 * i, -2.57 - .44 * i, side * .65], [2.14, .79, .64], .41 + .31 * i);
      if (model.detailed) wing.oval(breast, [-2.7 + 1.41 * i, -1.63 - .35 * i, side * 1.42], [.43, .29, .24], .43);
    }
    return { wing, side };
  });
  head.taper(0xf58307, [3.08, .1, 0], [4.74, -.88, 0], .89, .41);
  head.taper(honey, [4.74, -.88, 0], [4.39, -1.76, 0], .49, .04);
  model.motions.push((t, p) => {
    const step = strides(p);
    const phase = step - Math.floor(step);
    const lift = Math.max(0, 1 - ((phase - .5) / .37) ** 2);
    const hop = Math.sin(Math.PI * step) ** 2;
    const ruffle = ease(p, .49, .54) - ease(p, .6, .66);
    const spread = hop * (1.24 + .42 * Math.sin(step * Math.PI * 2)) + ruffle * (.81 + .47 * Math.cos(18 * t));
    for (const { wing, side } of wings) wing.rotation.x = -side * (.1 + spread);
    const look = ease(p, .29, .38) - ease(p, .61, .7);
    const toward = -Math.cos(model.root.parent?.rotation.y ?? 0);
    body.position.x = 4 * (ease(phase, .08, .92) - phase);
    body.position.y = 4.11 + 2.42 * lift;
    body.rotation.z = .24 * lift * (1 - 2 * phase);
    head.rotation.z = .34 + .14 * Math.sin(4 * t) + look * .19;
    head.rotation.y = toward * (.44 + 1.05 * look + .17 * Math.cos(5 * t));
    head.rotation.x = look * .39 * Math.tanh(4 * Math.sin(4.5 * t));
    eyes.scale.y = .99 - .92 * Math.max(0, 1 - Math.abs(t % 2.9 - 1.26) * 11);
  });
}

export function ibex(model: Miniature, winter: boolean) {
  const coat = winter ? 0x956048 : 0xc36a27;
  const mane = winter ? 0x533447 : 0x783522;
  const body = model.part();
  body.oval(coat, [0, .66, 0], [5.59, 2.68, 2.56]);
  body.oval(ivory, [-.34, -.22, 0], [4.49, 1.94, 2.37]);
  body.oval(mane, [-.27, 2.74, 0], [4.19, .67, .91]);
  body.oval(ivory, [-4.36, 1.09, 0], [1.49, 1.87, 1.94]);
  body.taper(mane, [-4.57, 1.4, 0], [-6.38, 2.88, 0], .74, .39);
  const neck = model.part(body, [2.35, 1.11, 0]);
  neck.taper(coat, [0, 0, 0], [1.87, 2.39, 0], 2.29, 1.6);
  const head = model.part(neck, [2.04, 2.51, 0]);
  head.rotation.order = "YXZ";
  head.oval(coat, [0, 0, 0], [2.15, 2.13, 2.13]);
  head.oval(ivory, [1.77, -.71, 0], [1.74, 1.31, 1.58], -.36);
  head.oval(ink, [3.08, -.73, 0], [.65, .56, .87]);
  head.taper(mane, [1.32, -1.56, 0], [.62, -3.6, 0], .81, .12);
  const legs = sides.flatMap(side => {
    head.oval(mane, [-.87, .21, side * 2.28], [.84, .55, 1.49], 0, -side * .41, -side * .32);
    head.oval(0xffbb83, [-.65, .48, side * 2.63], [.51, .28, .98], 0, -side * .41, -side * .32);
    head.oval(ivory, [1.03, .31, side * 1.58], [.93, 1.06, .77]);
    head.oval(ink, [1.39, .36, side * 1.87], [.74, .83, .69]);
    head.oval(0xffffff, [1.84, .79, side * 2.14], [.25, .26, .26]);

    // Each horn curves out and back from the brow and narrows past the tip
    // of the ear. Gold ridges keep the silhouette visible against dark rock.
    const count = model.detailed ? 8 : 5;
    let start: [number, number, number] = [0, 1.28, side * 1.08];
    for (let i = 1; i <= count; i++) {
      const u = i / count, angle = u * 2.34;
      const next: typeof start = [3.53 * (Math.cos(angle) - 1), 1.28 + 4.21 * Math.sin(angle), side * (1.08 + 2.19 * u)];
      const radius = 1.08 - u;
      head.taper(0x563441, start, next, radius + 1 / count, radius);
      if (i < count) head.oval(i % 2 ? 0xe9ae56 : 0xae683f, next, [radius + .14, radius + .14, radius + .14]);
      start = next;
    }
    return sides.map(end => {
      const leg = model.part(body, [2.84 * end, 0, 1.27 * side]);
      const knee = -.32 * end;
      leg.taper(coat, [0, .71, 0], [knee, -2.03, 0], 1.21, .59);
      leg.taper(mane, [knee, -1.91, 0], [0, -3.64, 0], .62, .43);
      leg.oval(ink, [.16, -3.67, 0], [.79, .53, .59]);
      return { leg, side, end };
    });
  });
  model.motions.push((t, p) => {
    const step = strides(p), phase = step % 3;
    const leap = Math.max(0, 1 - ((phase - 1.5) / .65) ** 2);
    const gait = 1 - ease(p, .27, .3) + ease(p, .7, .73);
    const swing = .174 * Math.asin(Math.sin(step * Math.PI * 2));
    const lift = Math.cos(step * Math.PI * 2) * gait;
    for (const { leg, side, end } of legs) {
      leg.rotation.z = side * end * swing * (1 - leap) + leap * (.55 * end + .16 * side);
      leg.position.y = (.62 * Math.max(0, side * end * lift) - 1.87 * swing ** 2) * (1 - leap);
    }
    const browse = ease(p, .34, .44) - ease(p, .55, .64);
    const turn = ease(p, .25, .33) - ease(p, .62, .73);
    body.position.y = 4.16 + 2.24 * leap;
    body.rotation.z = .43 * leap * (1.5 - phase);
    neck.rotation.z = -browse * (1.43 + .06 * Math.sin(12 * t));
    head.rotation.z = .17 - .17 * leap + .33 * browse + .08 * Math.cos(5 * t);
    head.rotation.y = -Math.cos(model.root.parent?.rotation.y ?? 0) * (.16 + .22 * turn - .19 * browse + .04 * Math.sin(t * 3));
  });
}
