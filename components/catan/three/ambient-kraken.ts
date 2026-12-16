import { Miniature, sides } from "./ambient-model";

const coral = 0xee5342, red = 0xbf3844, apricot = 0xff9560;
const ivory = 0xfff2c5, ink = 0x321f39;

// Each pair of arms breaks the surface at a different point in the dive.
export function krakenSurface(p: number) {
  const u = Math.max(0, Math.min(1, (p - .025) / .145, (.965 - p) / .17));
  return u * u * (3 - 2 * u);
}

type Joint = [number, number, number, number];
function tentacle(part: ReturnType<Miniature["part"]>, joints: Joint[], color: number) {
  for (let i = 1; i < joints.length; ++i) {
    const [x, y, z, radius] = joints[i - 1];
    const [a, b, c, tip] = joints[i];
    part.taper(color, [x, y, z], [a, b, c], radius, tip);
    part.oval(color, [a, b, c], [tip, tip, tip]);
  }
}

function arms(model: Miniature) {
  for (const side of sides) for (let i = 0; i < 4; ++i) {
    const angle = side * [21, 58, 122, 157][i] * Math.PI / 180;
    const phase = i * 1.53 + side * .94;
    const arm = model.part(model.root, [9 * Math.cos(angle), 0, 9 * Math.sin(angle)]);
    arm.rotation.order = "YXZ";
    if (i === 0 || i === 3) {
      // The long outer arms lift, then roll their tapered ends back in.
      tentacle(arm, [[0, 0, 0, 5], [7, -2, 0, 4.4], [13, -2.6, 0, 3.9], [18, 0, 0, 3.4]], red);
      const tip = model.part(arm, [18, 0, 0]);
      tentacle(tip, [[0, 0, 0, 3.4], [4, 5, 0, 3.1], [4.5, 11, 0, 2.7], [2, 16, 0, 2.1],
        [-2, 17, 0, 1.65], [-5, 15, 0, 1.3], [-5.4, 12, 0, .8]], coral);
      for (const face of sides) {
        for (const [x, y, radius] of [[2.3, 3, 1.36], [3.8, 7.3, 1.2], [3.6, 11, 1], [1.7, 14.8, .83], [-1.6, 16.3, .61]]) {
          const z = face * radius * 2.25;
          tip.oval(ivory, [x, y, z], [radius, radius, .54]);
          if (model.detailed) tip.oval(apricot, [x, y, z + face * .43], [.58 * radius, .58 * radius, .2]);
        }
      }
      model.motions.push(t => {
        tip.rotation.z = .35 * Math.sin(t * 2.03 + phase) + (i === 0 ? -.21 : -.08);
        tip.rotation.x = .27 * Math.cos(t * 1.71 + phase);
      });
    } else {
      // The shorter, paired paddling arms curl horizontally at the waterline.
      const bend = i === 1 ? side : -side;
      tentacle(arm, [[0, 0, 0, 5], [6, -.7, -bend, 4.25], [11, -2, -bend, 3.5],
        [16, -1.6, 2 * bend, 2.8], [18, 0, 6 * bend, 2], [16, 1.3, 9 * bend, 1.4], [13, 1.7, 9 * bend, .82]], coral);
      for (const [x, y, z, r] of [[10, 1.57, -.8, 1.16], [14, 1.19, 1, 1], [16.5, 1.4, 3.4, .85], [17.6, 2, 6, .69]]) {
        arm.oval(ivory, [x, y, z * bend], [r, .48, r]);
      }
    }
    model.motions.push((t, p) => {
      const lift = krakenSurface(p + .02 - i * .014 - side * .004);
      arm.position.y = 3.2 + 1.26 * Math.sin(2.12 * t + phase) - 40 * (1 - lift);
      arm.rotation.y = -angle + .065 * Math.cos(1.69 * t + phase);
      arm.rotation.z = .14 * Math.sin(2.03 * t + phase + 1.31) + (i === 3 ? .13 : 0);
    });
  }
}

function wash(model: Miniature) {
  if (!model.detailed) {
    const foam = model.part();
    foam.castShadow = false;
    for (let i = 0; i < 20; ++i) {
      const angle = i * Math.PI / 10;
      foam.oval(0xd5fcff, [33 * Math.sin(angle), 0, 25 * Math.cos(angle)], [3.6, .58, .86], 0, 0, angle);
    }
    model.motions.push((t, p) => {
      const u = krakenSurface(p);
      foam.scale.set(.5 + .5 * u, u, .58 + u * (.42 + .05 * Math.sin(3 * t)));
      foam.position.y = .45 - 7 * (1 - u) ** 3;
    });
  }
  for (const side of sides) {
    const spray = model.part();
    spray.castShadow = false;
    for (let i = 0; i < (model.detailed ? 12 : 6); ++i) {
      const size = .43 + .26 * (i % 3);
      spray.oval(i % 2 ? 0x96edff : 0xe7ffff, [4.3 * Math.sin(3.42 * i), 1.4 + (i * 3) % 7, 4.2 * Math.cos(2.25 * i)], [size, size * 1.05, size]);
    }
    model.motions.push((t, p) => {
      const u = krakenSurface(p);
      const progress = (t * .91 + (side > 0 ? .5 : 0)) % 1;
      const rise = u * Math.sin(progress * Math.PI);
      spray.position.set(24 - 11 * progress, .29 - 8 * (1 - u), side * (13 + 8 * progress));
      spray.scale.set(rise, rise * (1.2 - .38 * u), rise);
    });
  }
}

export function kraken(model: Miniature, water: boolean) {
  const head = model.part();
  head.oval(red, [0, 4, 0], [15.2, 8.4, 14]);
  head.oval(coral, [-2.4, 17.4, 0], [16, 16.9, 14.8], .18);
  head.oval(0xff7146, [6.8, 11, 0], [10, 9.5, 12.2]);
  const eyes = model.part(head, [0, 16, 0]);
  for (const side of sides) {
    head.oval(apricot, [-10.2, 29, side * 6.72], [3.05, 2.08, 2.54]);
    head.oval(0xffb565, [-4.7, 31.52, side * 5.37], [1.78, 1.78, 1.78]);
    head.oval(apricot, [9.5, 10.4, side * 10.51], [3.36, 1.5, 1.64], .2);
    eyes.oval(red, [10, -.4, side * 8.5], [5.82, 6.12, 5.84]);
    eyes.oval(ivory, [11.2, .62, side * 9.45], [5.4, 5.6, 5.32]);
    eyes.oval(ink, [14.12, 2.76, side * 10.91], [3.34, 3.66, 3.21]);
    eyes.oval(0xffffff, [15.32, 5.01, side * 12.93], [1.19, 1.19, 1.19]);
    if (model.detailed) {
      eyes.oval(0x9deaff, [16.72, 2.63, side * 12.82], [.58, .58, .58]);
      head.oval(apricot, [-14.45, 22.67, side * 8.5], [1.69, 1.69, 1.69]);
    }
    head.taper(ink, [16.94, 10.16, 0], [16.51, 10.78, side * 2.71], .62, .53);
    head.taper(ink, [16.51, 10.78, side * 2.71], [16.23, 12.1, side * 3.86], .53, .36);
  }
  model.motions.push((t, p) => {
    const breath = Math.sin(t * 2.12);
    head.position.y = 1.8 * breath - 43 * (1 - krakenSurface(p));
    // Glance toward the player as the body follows a bend in the course.
    head.rotation.y = .2 * Math.sin(1.44 * t) - .21 * Math.cos(model.root.parent?.rotation.y ?? model.root.rotation.y);
    head.rotation.z = .16 + .09 * Math.cos(2.12 * t);
    head.scale.set(1 - .025 * breath, 1 + .044 * breath, 1 - .025 * breath);
    eyes.scale.y = 1 - .93 * Math.max(0, 1 - 8 * Math.abs(t % 3.9 - 2.6));
  });
  arms(model);
  if (water) wash(model);
}
