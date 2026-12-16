import { MathUtils } from "three";
import { Miniature, sides } from "./ambient-model";

const ink = 0x171327, slate = 0x272944, ivory = 0xfff8e6, biscuit = 0xffedc4;
const copper = 0xd36024, honey = 0xf6a345;
const { smoothstep } = MathUtils;

function canine(model: Miniature, fox: boolean, winter: boolean) {
  const fur = fox ? winter ? 0xffbb64 : honey : slate;
  const bib = fox ? biscuit : ivory;
  const body = model.part();
  body.oval(fur, [-.42, 0, 0], [4.6, 2.34, 2.24]);
  body.oval(bib, [1.73, -.05, 0], [2.29, 2.37, 2.3], .37);
  body.oval(fur, [-2.57, .09, 0], [2.23, 2.39, 2.36]);
  if (!fox) {
    body.taper(winter ? 0xcf112a : 0xf32418, [2.08, .35, 0], [2.97, .86, 0], 2.58, 2.46);
    if (model.detailed) {
      body.oval(0xffc225, [3.84, -1.32, 0], [.36, .56, .48]);
      for (const side of sides) body.taper(ivory, [1.44, .68, 1.65 * side], [.28, .54, 2.72 * side], .77, .08);
    }
  }

  const tail = model.part(body, [fox ? -3.64 : -4.06, .46, 0]);
  tail.oval(fox ? copper : slate, [-2.21, .22, 0], [3.07, fox ? 1.82 : 1.38, fox ? 1.55 : 1.18], -.15);
  tail.oval(bib, [-4.38, .79, 0], [1.75, 1.08, .98], -.42);
  tail.taper(bib, [-4.74, .94, 0], [-6.04, 2.09, 0], .87, .07);
  if (model.detailed) tail.oval(fur, [-2.64, .89, 0], [1.64, .92, .95], -.22);

  const head = model.part(body, [4.1, 1.93, 0]);
  head.oval(fur, [0, 0, 0], [2.63, 2.67, 2.94]);
  if (!fox) {
    head.oval(ivory, [.35, 1.71, 0], [1.93, 1.04, .74], -.27);
    head.oval(ivory, [1.93, .69, 0], [.79, 1.83, .68], .36);
    head.oval(ink, [2.46, -1.24, 0], [1.46, .74, 1.33]);
  }
  for (const side of sides) {
    if (fox) {
      // Wide shells open toward the face, so their pink insides read from above.
      head.taper(copper, [-.55, 1.85, side * 1.97], [-1.41, 7.39, side * 3.11], 2.14, .22);
      head.taper(0xff8172, [.52, 2.27, side * 2.96], [-.91, 6.61, side * 3.31], 1.21, .11);
      head.oval(fur, [-.04, 1.91, side * 2.06], [1.69, .88, 1.81]);
      head.oval(biscuit, [.86, -.72, side * 1.59], [1.76, 1.38, 1.44], -.15);
    } else {
      head.oval(ink, [-.58, 2.16, side * 2.26], [1.42, 1.87, 1.05], .22, side * .35);
      head.oval(0x393455, [.03, 2.92, side * 2.94], [1.21, .97, .97]);
      head.taper(slate, [.51, 2.96, side * 2.99], [1.12, 1.51, side * 3.52], .91, .21);
    }
    head.oval(bib, [2.67, -.61, side * .64], [1.46, .94, .94]);
    head.oval(ivory, [1.84, .54, side * 1.81], [.95, 1.06, .9]);
    head.oval(0x1b1022, [2.12, .61, side * 2.02], [.88, .99, .87]);
    head.oval(0xffffff, [2.51, 1.12, side * 2.47], [.32, .33, .32]);
    if (model.detailed) head.oval(fox ? biscuit : 0xd58446, [1.52, 1.72, side * 1.41], [.46, .33, .71]);
  }
  head.oval(ink, [4, -.22, 0], [.53, .58, .77]);
  if (model.detailed) head.oval(0x787284, [4.25, .16, .08], [.18, .16, .33]);
  const tongue = fox ? null : model.part(head, [3.04, -1.29, 0]);
  tongue?.oval(0xff6578, [.46, -.58, 0], [.51, 1.13, .67], .55);

  // The paws are the pivots. Stretch each shank back to the shoulder as the
  // chest lowers, so the hind feet stay planted throughout the play bow.
  const legs: { leg: typeof body; end: number; side: number }[] = [];
  for (const end of sides) for (const side of sides) {
    const leg = model.part();
    leg.oval(bib, [0, 0, 0], [.91, .52, .66]);
    leg.taper(bib, [-.18, -.03, 0], [-.25, 2.33, 0], .49, .6);
    leg.oval(end < 0 ? fur : bib, [-.21, 2.74, 0], [.95, 1.68, .87], -.13 * end);
    legs.push({ leg, end, side });
  }
  const sand = fox ? model.part() : null;
  if (sand) {
    sand.castShadow = false;
    for (let i = 0; i < (model.detailed ? 9 : 5); i++) {
      const size = .22 + (i % 3) * .1;
      sand.oval(winter ? 0xf0faff : [0xffda73, 0xc36a27, 0xffedac][i % 3],
        [Math.sin(i * 3.62) * 1.68, Math.cos(i * 1.59) * .91, .61 * Math.sin(i * 1.92)], [size, size, size]);
    }
  }

  model.motions.push((t, p) => {
    const rest = smoothstep(p, .265, .3) - smoothstep(p, .7, .735);
    const walk = 1 - rest;
    const bend = smoothstep(p, .32, .39) - smoothstep(p, fox ? .59 : .51, fox ? .65 : .57);
    const look = rest - bend;
    const side = Math.cos(model.root.parent?.rotation.y ?? 0) >= 0 ? -1 : 1;
    const step = t * (fox ? 8.8 : 7.85);
    const rake = (p - .38) * 36;
    const beat = Math.sin(rake * Math.PI);
    const dip = bend * (fox ? .95 + .05 * Math.cos(2 * rake * Math.PI) : .93 + .07 * Math.cos(t * 11));
    body.position.y = 4.29 + .19 * walk * Math.abs(Math.sin(step)) - .78 * dip;
    body.rotation.z = -.46 * dip + .03 * walk * Math.sin(step * 2);
    head.rotation.z = .24 + (fox ? -.05 : .54) * dip + (fox ? .07 : .23) * look + .065 * Math.cos(2 * step);
    head.rotation.y = side * (.25 + (fox ? .16 : .58) * look + (fox ? -.23 : .28) * bend) + .13 * Math.sin(t * 3.5);
    head.rotation.x = (fox ? .048 : .27) * Math.sin(t * 4.5) * look + (fox ? .093 * beat * bend : 0);
    tail.rotation.y = Math.sin(t * (fox ? 4.1 : 10.1)) * (fox ? .27 : .53 + .15 * rest);
    tail.rotation.z = (fox ? .12 : -.48) + .12 * Math.cos(t * 6.12);
    if (tongue) tongue.scale.y = .55 + .26 * rest + .18 * Math.sin(t * 14);
    for (const { leg, end, side } of legs) {
      const stride = end * side;
      const swing = walk * stride * Math.asin(Math.sin(step)) * (fox ? .57 : .64);
      const lift = .75 * walk * Math.max(0, stride * Math.cos(step));
      const scratch = fox && end > 0 ? bend * side : 0;
      const reach = end > 0 ? bend * (fox ? .87 : 2.36) : 0;
      const footX = end * 2.55 + swing + reach + scratch * 1.31 * beat;
      const footY = .49 + lift + Math.max(0, scratch * Math.cos(rake * Math.PI));
      const dx = footX - end * 2.55 * Math.cos(body.rotation.z);
      const dy = body.position.y + end * 2.55 * Math.sin(body.rotation.z) - footY;
      leg.position.set(footX, footY, 1.43 * side);
      leg.rotation.z = Math.atan2(dx, dy);
      leg.scale.y = Math.hypot(dx, dy) / 3.8;
    }
    if (sand) {
      const age = rake - Math.floor(rake);
      sand.visible = rake > 0 && rake < 8;
      sand.position.set(3.43 - 7.75 * age, .35 + 9 * age * (1 - age), (2 + 1.87 * age) * (Math.floor(rake) % 2 ? -1 : 1));
      sand.scale.setScalar(Math.sin(Math.PI * age));
    }
  });
}

export function sheepdog(model: Miniature, winter: boolean) { canine(model, false, winter); }
export function fennec(model: Miniature, winter: boolean) { canine(model, true, winter); }
