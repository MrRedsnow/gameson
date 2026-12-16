import type { IceActorKind, SeaCreatureKind } from "@/lib/catan-ambient";
import { Miniature, sides } from "./ambient-model";

const gold = 0xffbb16;
const cream = 0xfff3cf;
const scarlet = 0xe83925;
const charcoal = 0x20203a;
const timber = 0x6a3923;
const leather = 0x7d4422;
const spray = 0xd5fcff;
const blueCoat = 0x226484;

export function traveler(model: Miniature, winter: boolean, skating = false) {
  const torso = model.part();
  const cloth = skating ? blueCoat : winter ? scarlet : 0x008993;
  const strideRate = skating ? 4.3 : 7.55;
  torso.taper(cloth, [0, -.34, 0], [0, 3.42, 0], 1.53, 1.21);
  torso.taper(leather, [0, .54, 0], [0, .95, 0], 1.52, 1.5);
  if (model.detailed) torso.block(gold, [1.49, .74, 0], [.23, .53, .69]);
  torso.oval(0xe19a68, [0, 4.82, 0], [1.69, 1.89, 1.69]);
  torso.oval(timber, [-.62, 5.08, 0], [1.34, 1.75, 1.79]);
  torso.oval(skating ? cream : winter ? 0x18588b : 0xdf7c0c, [0, 6.34, 0], [2.02, 1.48, 2.02]);
  torso.oval(winter ? cream : gold, [0, 5.95, 0], [winter ? 2.13 : 2.79, .46, winter ? 2.13 : 2.79]);
  if (winter) torso.oval(cream, [-.39, 7.95, 0], [.9, .91, .9]);
  else torso.oval(scarlet, [0, 6.43, 0], [2.09, .43, 2.09]);
  torso.oval(winter && !skating ? gold : scarlet, [0, 3.33, 0], [1.74, .59, 1.74]);
  if (skating) {
    torso.taper(blueCoat, [0, -1.02, 0], [0, .56, 0], 2.07, 1.46);
    torso.taper(cream, [0, -1.17, 0], [0, -.86, 0], 2.13, 2.04);
    const scarf = model.part(torso, [-1.25, 3.33, 0]);
    scarf.fabric(scarlet, [[0, .56], [-3, .78], [-5.64, -.24], [-3, -.36], [0, -.53]]);
    model.motions.push(t => {
      scarf.rotation.y = Math.sin(t * strideRate) * .44;
      scarf.rotation.z = .24 + .12 * Math.cos(t * 7);
    });
  } else {
    torso.block(leather, [-1.58, 1.98, 0], [1.73, 2.45, 2.63]);
    torso.taper(cream, [-1.55, 3.42, -1.65], [-1.55, 3.42, 1.65], .55);
  }
  for (const side of sides) {
    torso.oval(charcoal, [1.43, 4.94, side * .79], [.24, .33, .24]);
    torso.oval(0xe6654f, [1.29, 4.54, side * .98], [.24, .14, .21]);
    const arm = model.part(torso, [0, 2.72, side * 1.24]);
    arm.taper(winter ? cloth : cream, [0, 0, 0], [0, -2.35, side * .41], .58, .48);
    if (winter) arm.oval(cream, [0, -2.09, side * .36], [.6, .32, .61]);
    arm.oval(winter ? charcoal : 0xe19a68, [.3, -2.68, side * .4], [.59, .63, .55]);
    const leg = model.part(torso, [0, 0, side * .67]);
    leg.taper(charcoal, [0, .19, 0], [-.3, -2.91, 0], .56, .39);
    leg.oval(timber, [.06, -2.92, 0], [.91, .52, .45]);
    if (skating) leg.block(0x9cdbec, [.09, -3.51, 0], [2.26, .21, .29]);
    model.motions.push((t, p) => {
      const stride = Math.sin(t * strideRate) * side * Math.min(1, (1 - p) * 24);
      leg.rotation.z = skating ? .26 - .93 * Math.max(0, -stride) : .53 * stride;
      leg.rotation.x = skating ? -side * (.28 - .27 * stride) : 0;
      arm.rotation.z = (skating ? -.96 : -.48) * stride + .19;
      arm.rotation.x = skating ? -side * .79 : 0;
    });
  }
  model.motions.push((t, p) => {
    const sway = Math.sin(t * strideRate) * Math.min(1, (1 - p) * 24);
    torso.position.y = (skating ? 3.57 : 3.39) - (skating ? .08 : .31) * sway ** 2;
    torso.position.z = skating ? -1.41 * sway : 0;
    torso.rotation.z = skating ? -.29 : -.04;
    torso.rotation.x = sway * (skating ? -.18 : .06);
  });
}

// Each pair of blades cuts narrow, fading grooves in the ice.
function iceTrail(model: Miniature, rear: number, track: number, length: number) {
  const trail = model.part(model.root, [rear, .23, 0]);
  trail.castShadow = false;
  for (const side of sides) {
    trail.taper(spray, [0, 0, side * track], [-length, 0, side * track], .33, .045);
    if (model.detailed) trail.taper(0x639ec0, [0, 0, side * (track + .36)], [-length * .7, 0, side * (track + .36)], .17, .03);
  }
  model.motions.push(t => { trail.scale.x = .91 + .09 * Math.sin(t * 6.8); });
}

function driver(seat: ReturnType<Miniature["part"]>, x: number, y: number, coat: number, size: number) {
  seat.oval(coat, [x, y, 0], [1.32 * size, 1.91 * size, 1.31 * size], -.25);
  seat.oval(scarlet, [x + .41 * size, y + 1.44 * size, 0], [1.34 * size, .53 * size, 1.32 * size]);
  seat.oval(0xc78255, [x + .56 * size, y + 2.44 * size, 0], [1.15 * size, 1.23 * size, 1.16 * size]);
  seat.oval(charcoal, [x + .28 * size, y + 3.47 * size, 0], [1.33 * size, .93 * size, 1.32 * size]);
  seat.oval(cream, [x + .42 * size, y + 3.07 * size, 0], [1.39 * size, .44 * size, 1.43 * size]);
  for (const side of sides) {
    seat.oval(charcoal, [x + 1.51 * size, y + 2.59 * size, side * .56 * size], [.22, .29, .22]);
    seat.taper(coat, [x, y + .81 * size, side * size], [x + 1.85 * size, y, side * size], .51 * size);
    seat.oval(charcoal, [x + 1.92 * size, y, side * size], [.63 * size, .65 * size, .63 * size]);
  }
}

function sled(model: Miniature) {
  const seat = model.part();
  seat.block(timber, [-7, 1.83, 0], [13, .86, 5.56]);
  seat.block(0x1d6174, [-9, 3.64, 0], [6.63, 3.5, 5.42]);
  driver(seat, -4.92, 4.93, 0xdf8125, 1.48);
  iceTrail(model, -11.2, 2.61, 6);
  for (const side of sides) {
    if (model.detailed) seat.block(leather, [-9 + side * 1.79, 3.71, 0], [.45, 3.59, 5.57]);
    seat.taper(0xbd6e37, [-15, .41, 2.61 * side], [1, .41, 2.61 * side], .37);
    seat.taper(0xbd6e37, [1, .41, 2.61 * side], [3.42, 1.83, 2.61 * side], .37, .22);
    seat.taper(0xbd6e37, [-10, .41, 2.61 * side], [-12, 5.63, 2.61 * side], .35);
    seat.taper(0xbd6e37, [0, .41, 2.61 * side], [-.83, 2.41, 2.61 * side], .36);
    seat.taper(leather, [-2.26, 5, 1.53 * side], [10, 4, 2.45 * side], .16);
    const dog = model.part(seat, [9, 3.17, 2.58 * side]);
    dog.oval(charcoal, [0, 0, 0], [3.66, 1.56, 1.41]);
    dog.oval(cream, [.42, -.52, 0], [3.55, 1.15, 1.25]);
    dog.oval(charcoal, [3.16, 1.48, 0], [1.81, 1.55, 1.55]);
    dog.oval(cream, [4.57, 1.19, 0], [1.41, .81, .86]);
    dog.oval(charcoal, [5.82, 1.33, 0], [.39, .38, .44]);
    dog.taper(scarlet, [.61, 0, 0], [1.21, 0, 0], 1.63);
    dog.taper(cream, [-3.12, 0, 0], [-4.62, 1.73, 0], .67, .78);
    dog.taper(cream, [-4.62, 1.73, 0], [-3.12, 2.42, 0], .78, .23);
    for (const paw of sides) {
      dog.taper(charcoal, [2.72, 2.44, .75 * paw], [2.36, 4.13, 1.13 * paw], .72, 0);
      dog.oval(cream, [4, 1.71, 1.11 * paw], [.74, .61, .38]);
      dog.oval(charcoal, [4.3, 1.89, 1.32 * paw], [.25, .26, .21]);
      const legs = model.part(dog, [paw * 1.92, 0, 0]);
      for (const leg of sides) {
        legs.taper(cream, [0, 0, .88 * leg], [.18 * paw, -3.1, leg], .49, .28);
        if (model.detailed) legs.oval(cream, [.18 * paw + .18, -3.04, leg], [.53, .29, .38]);
      }
      model.motions.push((t) => { legs.rotation.z = Math.cos(10 * t + side) * .63 * paw; });
    }
    model.motions.push((t) => {
      dog.position.y = 3.06 + .29 * Math.sin(t * 10 + side);
      dog.rotation.z = .12 * Math.cos(t * 10 + side);
    });
  }
}

function vesselWake(model: Miniature, size: number) {
  // Keep the foam level with the sea while the hull rolls independently.
  const foam = model.part();
  foam.castShadow = false;
  foam.scale.setScalar(size);
  const wash = 0x78d9e8;
  // The detailed ocean shades the continuous wash on the waves themselves.
  if (!model.detailed) {
    foam.oval(wash, [-14, .26, 0], [5.36, .44, 1.53]);
    foam.oval(spray, [-13.84, .53, 0], [3.65, .34, .87]);
  }
  for (const side of sides) {
    // The bow wave curls around the hull, then breaks into a widening V.
    foam.oval(spray, [10.26, .48, side * 2.67], [3.92, .54, .77], 0, 0, side * .53);
    if (model.detailed) {
      foam.oval(spray, [4.82, .53, side * 4.39], [2.67, .28, .37], 0, 0, side * .11);
    } else {
      foam.oval(wash, [5.51, .32, side * 4.12], [4.57, .41, .74], 0, 0, side * .15);
      foam.oval(wash, [-8.85, .29, side * 4.98], [8.14, .52, 1.12], 0, 0, side * .2);
      foam.oval(spray, [-7.52, .58, side * 5.11], [5.71, .42, .73], 0, 0, side * .23);
      foam.oval(spray, [-14.14, .46, side * 6.78], [3.68, .34, .52], 0, 0, side * .26);
      foam.oval(spray, [-19.17, .39, side * 7.72], [1.73, .29, .31], 0, 0, side * .18);
    }

    // Stagger the two sides. Each burst shrinks away before it loops.
    const bow = model.part(foam);
    const crest = model.part(foam);
    bow.castShadow = crest.castShadow = false;
    bow.oval(spray, [0, 0, 0], [.78, .48, .58], 0, 0, side * .49);
    bow.oval(0xffffff, [.53, .68, side * .51], [.28, .36, .29]);
    crest.oval(0xffffff, [0, 0, 0], [2.37, .43, .69], 0, 0, side * .23);
    crest.oval(spray, [-2.46, -.09, side * .32], [.79, .29, .43]);
    if (model.detailed) {
      bow.oval(spray, [-.88, .37, side * .86], [.36, .29, .26]);
      bow.oval(0xffffff, [-.35, 1.01, side * .17], [.19, .23, .19]);
      crest.oval(spray, [.85, -.16, -side * 1.64], [1.16, .32, .42], 0, 0, side * .18);
    }
    const offset = side > 0 ? .43 : 0;
    model.motions.push(t => {
      const burst = (t * 1.19 + offset) % 1;
      const arc = Math.sin(Math.PI * burst);
      bow.position.set(12.32 - 5.12 * burst, .53 + 1.14 * arc, side * (1.78 + 3.73 * burst));
      bow.scale.setScalar(arc);
      const trail = (t * .62 + offset) % 1;
      crest.position.set(-4.32 - 15.91 * trail, .78, side * (4.38 + 3.37 * trail));
      crest.scale.setScalar(Math.sin(Math.PI * trail));
    });
  }
}

function vessel(model: Miniature, pirate: boolean, ice: boolean, wakes: boolean, heading: number) {
  const boat = model.part();
  if (ice) {
    boat.block(0xb16034, [0, 1.46, 0], [18, 1.46, 2.74]);
    boat.block(timber, [1.55, 1.21, 0], [2.23, .95, 14]);
    for (const side of sides) boat.block(charcoal, [1.55, .55, side * 6.68], [6.5, 1.13, .56]);
    boat.block(charcoal, [-7.31, .55, 0], [4.55, 1.13, .56]);
    boat.taper(leather, [1.75, 19, 0], [9, 2.1, 0], .12);
    boat.block(timber, [-8.42, 3.39, 0], [.51, 3.47, 2.67], .34);
    driver(boat, -6.24, 3.81, blueCoat, 1.17);
    iceTrail(model, -2, 10.15, 15);
  } else {
    boat.oval(pirate ? 0x502e24 : 0xa82b23, [0, 1.18, 0], [12.87, 3.5, 4.35]);
    boat.oval(gold, [0, 2.69, 0], [12.18, 1.09, 4.35]);
    boat.oval(0xbd7747, [0, 3.37, 0], [11.84, 1.07, 4.12]);
    if (model.detailed) for (const side of sides) for (let i = -2; i <= 2; i++) {
      const z = side * (4.27 - .26 * i * i);
      boat.oval(pirate ? gold : cream, [i * 3.46, 1.83, z], [.65, .63, .34]);
      boat.oval(charcoal, [i * 3.46, 1.83, z + .18 * side], [.44, .42, .29]);
    }
    if (pirate) {
      boat.block(timber, [-7.16, 4.86, 0], [5.87, 3.14, 5.78]);
      boat.block(0x3e3134, [-7.16, 6.44, 0], [6.15, .48, 6.19]);
      for (const side of sides) for (let i = 0; i < 3; i++) boat.block(gold, [-9 + i * 1.9, 5.12, 2.93 * side], [.85, 1.11, .13]);
      boat.taper(timber, [9.6, 3.35, 0], [16.4, 6, 0], .39, .15);
      boat.taper(timber, [-7.6, 5, 0], [-7.6, 16, 0], .31, .18);
      boat.fabric(0x393246, [[-5.3, 15], [-10, 14], [-11, 8], [-4.9, 8]]);
      boat.taper(timber, [-10.54, 13.89, 0], [-4.86, 15.11, 0], .23);
      boat.taper(0xb65a28, [-11.27, 8, 0], [-4.63, 8, 0], .21);
      boat.taper(timber, [1.75, 17.4, 0], [1.75, 18.39, 0], .79, 1.28);
      boat.taper(gold, [1.75, 18.34, 0], [1.75, 18.59, 0], 1.34);
      if (model.detailed) for (const side of sides) {
        boat.taper(leather, [1.75, 17.4, 0], [8.52, 3.4, side * 2.82], .094);
        boat.taper(leather, [-7.6, 15, 0], [-10, 6.39, side * 2.88], .087);
        boat.taper(timber, [-9.74, 6.42, side * 2.52], [-9.74, 7.7, side * 2.52], .17);
        boat.oval(gold, [-9.74, 7.46, side * 2.52], [.41, .58, .41]);
      }
    } else {
      for (const side of sides) boat.block(0xf6b562, [6.18 * side, 4.17, 0], [1.81, .39, 6.07]);
      boat.taper(timber, [11.42, 1.41, 0], [12.53, 5.36, 0], .37, .22);
    }
  }
  boat.taper(timber, [1.75, 1, 0], [1.75, 20, 0], .4, .19);
  const sail = model.part(boat, [1.6, 0, 0]);
  if (pirate) {
    sail.fabric(0x252044, [[-3.77, 17], [3.77, 17], [5.61, 6.42], [-5.61, 6.42]]);
    // The jib stays tied to the bow even when the square sail swings across.
    boat.fabric(0x393246, [[6.06, 15.73], [7.69, 6.3], [15.26, 6.36]]);
    if (model.detailed) boat.taper(leather, [1.75, 18.34, 0], [6.06, 15.73, 0], .095);
    sail.taper(timber, [-4.45, 17, 0], [4.45, 17, 0], .27);
    sail.taper(0xb65a28, [-5.87, 6.42, 0], [5.87, 6.42, 0], .24);
    const flag = model.part(sail);
    flag.fabric(charcoal, [[0, 21.03], [-5.81, 20.86], [-4.69, 19.89], [-6.15, 18.87], [0, 18.95]]);
    model.motions.push(t => {
      flag.rotation.y = .28 * Math.sin(t * 5.4) + .12 * Math.sin(t * 8.6);
      flag.scale.x = .94 + .06 * Math.cos(t * 10.8);
    });
    for (const side of sides) {
      sail.oval(cream, [0, 13.46, side * .4], [1.98, 1.86, .32]);
      sail.block(cream, [0, 11.93, side * .43], [2.24, 1.31, .25]);
      for (const eye of sides) {
        sail.oval(charcoal, [.78 * eye, 13.34, side * .71], [.55, .64, .18]);
        sail.block(cream, [0, 9.43, side * .42], [6.22, .49, .22], .42 * eye);
      }
    }
  } else {
    sail.fabric(cream, [[-.21, 18.42], [-.21, 5], [-8.71, 5.46], [-6.15, 11.77]]);
    sail.taper(timber, [0, 5, 0], [-8.85, 5.46, 0], .19);
    if (!ice) sail.fabric(0xffda87, [[.76, 17], [.76, 5], [9.05, 5.24]]);
    for (const side of sides) {
      if (!ice) sail.fabric(scarlet, [[-.3, 6.87], [-7.98, 7.14], [-7.03, 9.52], [-.3, 9.28]], .12 * side);
      sail.fabric(scarlet, [[-.3, 11.18], [-6.25, 11.59], [-4.95, 13.02], [-.3, 12.77]], .12 * side);
    }
    sail.fabric(scarlet, [[0, 20.86], [-6.91, 19.27], [0, 18.52]]);
  }
  const size = pirate ? 2.49 : 1.52;
  boat.scale.setScalar(size);
  if (ice) {
    const tack = heading % 3 === 2 ? -.61 : .61;
    model.motions.push(t => { sail.rotation.y = tack + .16 * Math.sin(t * 1.65); });
    return;
  }
  if (wakes) vesselWake(model, size);
  // Keep the same face of the sail in view for the whole passage. Trim to
  // the actual course as the hull turns, without flipping at a vertical heading.
  const course = -heading * Math.PI / 3;
  const face = Math.round(course / Math.PI) * Math.PI;
  const limit = pirate ? 1.31 : .95;
  model.motions.push((t) => {
    const turn = face - (model.root.parent?.rotation.y ?? course);
    const alignment = Math.cos(turn);
    const trim = Math.atan2(Math.sin(turn), alignment) * .76 + .31 * alignment;
    sail.rotation.y = Math.max(-limit, Math.min(limit, trim + .13 * Math.sin(t * 1.65)));
    const chop = wakes ? Math.sin(t * 3.74) : 0;
    boat.rotation.x = Math.sin(t * 2.3) * .081 + .018 * chop;
    boat.rotation.z = Math.cos(t * 1.77) * .044 + .012 * chop;
    boat.position.y = wakes ? Math.sin(t * 1.77) * .63 - .16 * Math.cos(t * 3.74) : 0;
  });
}

function serpent(model: Miniature) {
  const head = model.part();
  head.oval(0x209566, [19, 9, 0], [5, 11, 4.82], -.33);
  head.oval(0xffcd6b, [22.2, 8, 0], [2.67, 10.1, 3.62], -.33);
  head.oval(0x70c851, [25, 18, 0], [7, 5.3, 5.37]);
  head.oval(0xffcd6b, [30, 16.03, 0], [5.25, 1.63, 3.78]);
  head.oval(0x70c851, [30, 17.96, 0], [5.9, 1.71, 3.84]);
  for (const side of sides) {
    head.taper(gold, [22, 21, side * 2], [18, 27, side * 4], 1.86, 0);
    head.oval(gold, [27, 19, side * 4.8], [1.42, 1.44, .85]);
    head.oval(charcoal, [27.23, 19, side * 5.32], [.42, 1.04, .5]);
    head.oval(0x175543, [33.54, 19.02, side * 1.4], [.78, .31, .46]);
    if (model.detailed) head.taper(0x175543, [25, 21, side * 4.1], [29.12, 20.25, side * 3.64], .79, .39);
  }
  model.motions.push((t) => {
    head.position.y = Math.sin(t * 2.36) * 1.4;
    head.position.z = 3.18 * Math.sin(t * 1.72);
  });
  const count = model.detailed ? 11 : 8;
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const segment = model.part(model.root, [15 - u * 46.3, 0, 0]);
    const radius = 5.05 - u * 2.5;
    segment.oval(0x29a16d, [0, 0, 0], [model.detailed ? 5.25 : 7.5, radius, radius]);
    segment.taper(0xe4b165, [0, radius * .64, 0], [-1.56, radius + 2.14, 0], 1.36, .05);
    model.motions.push((t) => {
      segment.position.y = .9 + 3.9 * Math.sin(t * 2.36 - u * 9.5);
      segment.position.z = 3.18 * Math.sin(t * 1.72 - u * 6.5);
    });
  }
}

function leviathan(model: Miniature) {
  const slate = 0x527993;
  const dark = 0x24465f;
  const body = model.part();
  body.oval(slate, [1, 1, 0], [26, 12, 11.7]);
  body.oval(slate, [19, 2, 0], [14, 9, 10]);
  body.oval(dark, [18, -1.9, 0], [15.1, 5.7, 10.13]);
  for (let i = 0; i < 4; i++) {
    const x = 12 - i * 6.5;
    body.taper(dark, [x, 9, 0], [x - 5, 18 - i * 1.35, 0], 3.57, .09);
  }
  const tail = model.part(body, [-17, 1, 0]);
  tail.taper(slate, [0, 0, 0], [-13, 1, 0], 8.13, 2.18);
  for (const side of sides) {
    body.oval(gold, [21, 5.54, 9.12 * side], [1.56, 1.29, .89]);
    body.oval(charcoal, [21.37, 5.55, 9.82 * side], [.64, .89, .58]);
    body.oval(dark, [20, 7.23, side * 8.16], [3.77, .97, .81], -.15);
    body.oval(dark, [1, .63, side * 12.44], [9, 2.39, 3.97], .32, 0, side * .56);
    tail.oval(dark, [-14.45, 1.58, side * 5], [4.5, 1.46, 7.37], 0, side * -.38, side * -.57);
    if (model.detailed) for (let i = 0; i < 4; ++i) {
      const x = -13 + i * 4.26;
      body.oval(0x9ebec6, [x, 7.77, side * (9.67 - .013 * x * x)], [2.04, .55, .81], .35);
    }
  }
  model.motions.push(t => {
    body.position.y = 1.05 + 2.1 * Math.sin(1.42 * t);
    body.rotation.z = Math.cos(t * 1.42) * .084;
    tail.rotation.z = Math.sin(t * 2.83) * .39;
  });
}

function creatureWake(model: Miniature, wide: boolean) {
  const foam = model.part();
  foam.castShadow = false;
  for (const side of sides) {
    for (let i = 0; i < 4; ++i) {
      const z = (wide ? 12 : 7) - (i === 0 || i === 3 ? 3 : 0);
      foam.oval(spray, [23 - i * 17, .49, z * side], [5.4 + (i % 2) * 2.2, .54, .71], 0, 0, side * (.24 - .15 * i));
      if (model.detailed) foam.oval(0x97e2ef, [19 - i * 17, .32, (z + 2.6) * side], [3.6, .32, .47], 0, 0, side * (.28 - .17 * i));
    }
  }
  model.motions.push(t => { foam.scale.z = 1 + .11 * Math.sin(t * 2.7); });
}

function dolphin(model: Miniature, water: boolean) {
  const blue = 0x5898de;
  const body = model.part();
  body.oval(blue, [1.3, 0, 0], [6.81, 3.11, 2.94]);
  body.oval(0xe8feff, [2, -.97, 0], [6.29, 2.28, 2.62]);
  body.oval(blue, [7.6, -.35, 0], [2.9, .88, 1.21]);
  body.taper(blue, [-1.43, 2, 0], [-3.33, 5.29, 0], 1.38, 0);
  const tail = model.part(body, [-2.91, 0, 0]);
  tail.taper(blue, [0, 0, 0], [-6.14, 0, 0], 2.3, .64);
  for (const side of sides) {
    body.oval(blue, [.2, -.83, side * 3.48], [1.12, .53, 2.48], 0, .41 * side, -.7 * side);
    body.oval(charcoal, [5.82, .72, side * 2.03], [.71, .74, .59]);
    body.oval(0xffffff, [6.02, .99, side * 2.48], [.22, .25, .23]);
    tail.oval(blue, [-6.45, 0, side * 1.71], [1.25, .48, 2.39], 0, -.21 * side, -.49 * side);
  }
  model.motions.push((t, p) => {
    tail.rotation.z = Math.sin(t * 6.4) * .34;
    const arc = Math.max(0, Math.min(1, (p - .25) * 2)) * Math.PI;
    body.position.y = -.86 + 10 * Math.sin(arc) ** 2;
    body.rotation.z = .92 * Math.sin(2 * arc);
  });
  if (!water) return;
  // The takeoff and landing never overlap, so both can reuse one ripple.
  const ring = model.part();
  ring.castShadow = false;
  const count = model.detailed ? 14 : 8;
  for (let i = 0; i < count; ++i) {
    const a = i * Math.PI * 2 / count;
    const x = 5.6 * Math.sin(a), z = 5.6 * Math.cos(a);
    ring.oval(spray, [x, 0, z], [15 / count, .39, .32], 0, 0, a);
    if (model.detailed && i % 2 === 0) ring.oval(spray, [x * .81, 1.65 + Math.sin(i), z * .81], [.31, .59, .31]);
  }
  model.motions.push((_, p) => {
    const launch = p < .5;
    const phase = (p - (launch ? .27 : .66)) * 5;
    ring.visible = phase >= 0 && phase < 1;
    if (!ring.visible) return;
    const radius = .32 + .66 * phase;
    ring.scale.set(radius, .08 + 1.14 * Math.sin(phase * Math.PI), radius);
    ring.position.set((launch ? -1.42 : 3.73) - 3.73 * phase, .32 - .46 * phase ** 2, 0);
  });
}

export function marine(model: Miniature, kind: "sailboat" | "pirate_ship" | "dolphin" | SeaCreatureKind | IceActorKind, water: boolean, heading = 0) {
  // Keep the enlarged actors within their route planner's clearances.
  if (kind === "dog_sled" || kind === "ice_skater") model.root.scale.setScalar(1.59);
  else if (kind === "dolphin") model.root.scale.setScalar(1.79);
  else if (kind === "leviathan" || kind === "sea_serpent") model.root.scale.setScalar(1.17);
  if (kind === "ice_skater") {
    traveler(model, true, true);
    iceTrail(model, -.75, .87, 7.71);
  } else if (kind === "dog_sled") sled(model);
  else if (kind === "sailboat" || kind === "pirate_ship" || kind === "ice_sailboat") vessel(model, kind === "pirate_ship", kind === "ice_sailboat", water, heading);
  else if (kind === "dolphin") dolphin(model, water);
  else {
    if (kind === "sea_serpent") serpent(model);
    else leviathan(model);
    if (water) creatureWake(model, kind === "leviathan");
  }
}
