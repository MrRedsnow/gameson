import { MathUtils } from "three";
import { Miniature, sides } from "./ambient-model";

const ink = 0x221b36, cream = 0xffebb2, ivory = 0xfffbef;
const chestnut = 0x9a4826, cocoa = 0x542a2a, biscuit = 0xf6ac5a;
const scarlet = 0xf72d20, amber = 0xffa11b, teal = 0x145467;
const { smoothstep } = MathUtils;

// The field crossing stops between 30% and 70%. Keep the little props
// planted in the dirt while the animal works, then leave them behind.
function pause(p: number) {
  return smoothstep(p, .3, .35) - smoothstep(p, .65, .7);
}

export function beaver(model: Miniature, winter: boolean) {
  const body = model.part();
  body.oval(chestnut, [-.56, 0, 0], [3.71, 3.78, 3.14]);
  body.oval(biscuit, [1.32, -.3, 0], [1.87, 2.96, 2.55]);
  if (winter) {
    body.oval(0x008479, [1.27, 1.96, 0], [2.89, 1.1, 3.12], -.19);
    body.oval(amber, [3.6, 1.28, 0], [.65, .72, .68]);
  }
  const tail = model.part(model.root, [-2.4, 1.42, 0]);
  tail.oval(0x472230, [-3.34, 0, 0], [3.69, .66, 2.12]);
  const head = model.part(body);
  head.oval(0xbd6332, [0, 0, 0], [3.22, 3.21, 3.38]);
  head.oval(ink, [3.58, .08, 0], [.76, .59, .8]);
  const paws = model.part(body, [1.6, .21, 0]);
  const feet = sides.map(side => {
    if (model.detailed) {
      for (let i = 0; i < 3; i++) {
        const x = -4.72 + i * 1.32;
        tail.taper(0x7d4442, [x - .68, .56, -side * 1.13], [x + .68, .56, side * 1.13], .12);
      }
    }
    head.oval(cocoa, [-1.12, 2.2, side * 2.14], [.98, 1.18, 1.01]);
    head.oval(biscuit, [-.74, 2.54, side * 2.27], [.66, .73, .67]);
    head.oval(cream, [2.87, -.61, side * .83], [1.11, 1.11, 1.25]);
    head.block(ivory, [3.52, -1.8, side * .39], [.56, 1.46, .71], .13);
    head.oval(biscuit, [2, .74, side * 2.08], [1.03, 1.25, 1.07]);
    head.oval(ink, [2.29, .72, side * 2.37], [.9, 1.03, .86]);
    head.oval(0xffffff, [2.8, 1.15, side * 2.81], [.36, .36, .36]);
    paws.taper(chestnut, [0, 0, side * 2.01], [1.45, -1.25, side * 2.46], 1.09, .88);
    paws.taper(chestnut, [1.45, -1.25, side * 2.46], [3.5, -2.22, side * 1.48], .88, .68);
    paws.oval(cocoa, [3.59, -2.24, side * 1.39], [1.18, .85, .87]);
    const foot = model.part();
    foot.oval(cocoa, [0, 0, 0], [1.75, .76, 1.06]);
    if (model.detailed) {
      head.oval(0xffc66c, [1.59, -.53, side * 2.74], [.66, .47, .54]);
      for (let i = -1; i <= 1; i++) foot.oval(0xca844b, [1.41, -.07, i * .43], [.49, .24, .22]);
    }
    return foot;
  });
  const clay = model.part(model.root, [5.66, 0, 0]);
  clay.oval(0xe35424, [0, .99, 0], [2.58, 1.05, 2.27]);
  if (model.detailed) clay.oval(0xff9140, [.58, 1.51, -.51], [1.38, .57, 1.01]);
  model.motions.push((t, p) => {
    const rest = pause(p);
    const walk = smoothstep(Math.abs(p - .5), .2, .25);
    const step = t * 7.42;
    const sway = Math.sin(step) * walk;
    // Both paws press together. Each strike leaves the clay a little flatter.
    const rhythm = (p - .49) * 10;
    const press = Math.abs(rhythm) < 1.25 ? Math.max(0, Math.cos(rhythm * Math.PI * 2)) ** 2 : 0;
    const squash = .21 * rest * smoothstep(p, .38, .6) + .29 * press;
    body.position.y = 4.18 + .26 * sway ** 2 - .16 * rest - .24 * press;
    body.rotation.x = .087 * sway;
    head.position.set(2.45 - rest * .72, 3.72 - press * .48, 0);
    head.rotation.z = .34 + .07 * Math.cos(2 * step) * walk - .38 * rest - .37 * press;
    head.rotation.y = .32 * Math.sin(t * 2.63) * (1 - press);
    paws.rotation.z = -.35 + .09 * sway + rest * (.7 - .4 * press);
    tail.rotation.y = .19 * Math.sin(t * 3.71);
    tail.rotation.z = .064 + .033 * sway - .39 * press;
    clay.visible = rest > 0;
    clay.scale.set(rest + squash * .42, rest - squash, rest + squash * .42);
    for (let i = 0; i < feet.length; i++) {
      const side = sides[i], lift = Math.max(0, side * Math.cos(step)) * walk;
      feet[i].position.set(-.93 + side * .72 * sway, .71 + lift, side * 1.85);
      feet[i].rotation.z = lift * .3;
    }
  });
}

export function hen(model: Miniature, winter: boolean) {
  const body = model.part();
  body.oval(winter ? 0xf5a953 : ivory, [-.41, 0, 0], [4.71, 3.36, 3.59], -.2);
  body.oval(teal, [-5.28, 2.68, 0], [3.44, 1.26, 1.18], -.87);
  const head = model.part(body, [2.4, .35, 0]);
  head.taper(cream, [0, -.45, 0], [1.26, 3.53, 0], 2.49, 1.92);
  head.oval(ivory, [1.34, 3.58, 0], [2.49, 2.43, 2.42]);
  for (let i = 0; i < 3; i++) {
    head.oval(scarlet, [-.04 + i * 1.25, 5.85, 0], [.97, i === 1 ? 1.57 : 1.11, .71], -.33);
  }
  head.oval(0xc51729, [3.21, 1.92, 0], [.77, 1.22, .71]);
  head.taper(amber, [3.12, 3.42, 0], [5.12, 3.25, 0], .96, .08);
  const limbs = sides.map(side => {
    head.oval(amber, [2.46, 4.01, side * 1.77], [.94, 1.02, .87]);
    head.oval(ink, [2.56, 4.07, side * 2.09], [.78, .81, .77]);
    head.oval(0xffffff, [2.87, 4.48, side * 2.59], [.29, .3, .29]);
    body.oval(0x193354, [-5.38, 1.63, side * 1.35], [3.36, 1.21, 1.12], -.5, 0, side * .19);
    const wing = model.part(body, [.54, 1.03, side * 2.46]);
    wing.oval(winter ? 0xc04921 : 0xf08727, [-.98, -.49, side * .42], [3.32, 1.89, 1.1], .14);
    if (model.detailed) {
      head.oval(0xf37946, [1.89, 2.94, side * 2.18], [.54, .41, .32]);
      for (let i = 0; i < 3; i++) wing.oval(i === 2 ? ivory : cream,
        [-2.1 - i * .43, -1.36 + i * .81, side * 1.04], [1.49, .52, .43], .17);
    }
    const foot = model.part();
    foot.taper(0xe87816, [0, 0, 0], [-.46, 2.73, 0], .31, .48);
    for (let i = -1; i <= 1; i++) foot.taper(amber, [-.3, 0, 0], [1.68 - .36 * Math.abs(i), 0, i * .78], .32, .13);
    return { wing, foot, side };
  });
  const kernels = model.part();
  for (let i = 0; i < (model.detailed ? 5 : 3); i++) {
    kernels.oval(i % 2 ? cream : amber, [Math.cos(i * 2.4), 0, Math.sin(i * 2.4) * 1.44], [.59, .39, .36], 0, 0, i * 1.4);
  }
  model.motions.push((t, p) => {
    const step = t * 10.83;
    const walk = smoothstep(Math.abs(p - .5), .2, .24);
    const sway = Math.sin(step) * walk;
    // A quick double peck, a look up, then one last bite and a wing shake.
    const bite = Math.min(Math.abs(p - .38), Math.abs(p - .45), Math.abs(p - .59));
    const peck = 1 - smoothstep(bite, 0, .036);
    const flutter = smoothstep(p, .59, .62) - smoothstep(p, .68, .72);
    body.position.y = 4.45 + .22 * sway ** 2 - .53 * peck;
    body.rotation.x = .073 * sway;
    head.position.x = 2.4 + .44 * Math.cos(2 * step) * walk;
    head.rotation.z = .14 + .09 * sway - 1.41 * peck;
    head.rotation.y = .28 * Math.sin(t * 3.72) * (1 - peck);
    const scatter = Math.max(0, Math.min(1, (p - (p < .45 ? .38 : p < .59 ? .45 : .59)) / .045));
    const bounce = scatter * (1 - scatter);
    const remaining = smoothstep(p, .3, .35) - smoothstep(p, .59, .64);
    kernels.visible = remaining > 0;
    kernels.position.set(7.05 + 1.96 * bounce, .35 + 5.6 * bounce, 0);
    kernels.scale.setScalar(remaining);
    kernels.rotation.y = bounce * 2.96;
    for (let i = 0; i < limbs.length; i++) {
      const { wing, foot, side } = limbs[i];
      const lift = Math.max(0, side * Math.cos(step)) * walk;
      foot.position.set(.56 * side * sway, .29 + .86 * lift, side * 1.36);
      foot.rotation.z = lift * .26;
      wing.rotation.x = -side * (.08 + flutter * (.45 + .31 * Math.cos(t * 24)) + peck * .12);
      wing.rotation.z = side * .14 * sway - .13 * peck;
    }
  });
}
