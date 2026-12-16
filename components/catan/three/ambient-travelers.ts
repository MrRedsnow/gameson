import type { IceActorKind, SeaCreatureKind } from "@/lib/catan-ambient";
import { Miniature, sides } from "./ambient-model";

const gold = 0xffbb16;
const cream = 0xfff3cf;
const scarlet = 0xe83925;
const charcoal = 0x20203a;
const timber = 0x6a3923;
const leather = 0x7d4422;

export function traveler(model: Miniature, winter: boolean, skating = false) {
  const torso = model.part();
  const cloth = winter ? scarlet : 0x008993;
  torso.taper(cloth, [0, -.34, 0], [0, 3.42, 0], 1.53, 1.21);
  torso.taper(leather, [0, .54, 0], [0, .95, 0], 1.52, 1.5);
  torso.oval(0xe19a68, [0, 4.82, 0], [1.69, 1.89, 1.69]);
  torso.oval(timber, [-.62, 5.08, 0], [1.34, 1.75, 1.79]);
  torso.oval(winter ? 0x18588b : 0xdf7c0c, [0, 6.34, 0], [2.02, 1.48, 2.02]);
  torso.oval(winter ? cream : gold, [0, 5.95, 0], [winter ? 2.13 : 2.79, .46, winter ? 2.13 : 2.79]);
  if (winter) torso.oval(cream, [-.39, 7.95, 0], [.9, .91, .9]);
  else torso.oval(scarlet, [0, 6.43, 0], [2.09, .43, 2.09]);
  torso.oval(winter ? gold : scarlet, [0, 3.33, 0], [1.74, .59, 1.74]);
  if (skating) torso.taper(gold, [-1.25, 3.33, 0], [-4.6, 3.05, .8], .51, .33);
  else {
    torso.block(leather, [-1.58, 1.98, 0], [1.73, 2.45, 2.63]);
    torso.taper(cream, [-1.55, 3.42, -1.65], [-1.55, 3.42, 1.65], .55);
  }
  for (const side of sides) {
    torso.oval(charcoal, [1.43, 4.94, side * .79], [.24, .33, .24]);
    torso.oval(0xe6654f, [1.29, 4.54, side * .98], [.24, .14, .21]);
    const arm = model.part(torso, [0, 2.72, side * 1.24]);
    arm.taper(cloth, [0, 0, 0], [0, -2.35, side * .41], .58, .48);
    arm.oval(winter ? charcoal : 0xe19a68, [.3, -2.68, side * .4], [.59, .63, .55]);
    const leg = model.part(torso, [0, 0, side * .67]);
    leg.taper(charcoal, [0, .19, 0], [-.3, -2.91, 0], .56, .39);
    leg.oval(timber, [.06, -2.92, 0], [.91, .52, .45]);
    if (skating) leg.block(0x9cdbec, [.09, -3.51, 0], [2.26, .21, .29]);
    model.motions.push((t) => {
      const stride = Math.sin(t * (skating ? 4.3 : 7.55)) * side;
      leg.rotation.z = .53 * stride;
      leg.rotation.x = skating ? -side * (.28 - .27 * stride) : 0;
      arm.rotation.z = -.48 * stride + .19;
      arm.rotation.x = skating ? -side * 1.16 : 0;
    });
  }
  model.motions.push((t) => {
    torso.position.y = (skating ? 3.33 : 3.09) + .3 * Math.cos(t * (skating ? 8.6 : 15.1));
    torso.rotation.z = skating ? -.23 : -.04;
    torso.rotation.x = Math.cos(t * (skating ? 4.3 : 7.55)) * (skating ? .24 : .06);
  });
}

function sled(model: Miniature) {
  const seat = model.part();
  seat.block(timber, [-7, 1.83, 0], [13, .86, 5.56]);
  seat.block(0x1d6174, [-9, 3.64, 0], [6.63, 3.5, 5.42]);
  seat.oval(scarlet, [-4.12, 5.32, 0], [2, 2.9, 1.98]);
  seat.oval(0xb77241, [-3.34, 7.91, 0], [1.63, 1.73, 1.69]);
  seat.oval(cream, [-3.55, 8.98, 0], [1.81, .94, 1.93]);
  for (const side of sides) {
    seat.taper(0xbd6e37, [-15, .41, 2.61 * side], [1, .41, 2.61 * side], .37);
    seat.taper(0xbd6e37, [1, .41, 2.61 * side], [3.42, 1.83, 2.61 * side], .37, .22);
    seat.taper(0xbd6e37, [-10, .41, 2.61 * side], [-12, 5.63, 2.61 * side], .35);
    seat.taper(0xbd6e37, [0, .41, 2.61 * side], [-.83, 2.41, 2.61 * side], .36);
    seat.taper(cream, [-3, 5, 1.53 * side], [11, 3, 2.45 * side], .12);
    const dog = model.part(seat, [9, 3.17, 2.58 * side]);
    dog.oval(charcoal, [0, 0, 0], [3.66, 1.56, 1.41]);
    dog.oval(cream, [.42, -.52, 0], [3.55, 1.15, 1.25]);
    dog.oval(charcoal, [3.16, 1.48, 0], [1.81, 1.55, 1.55]);
    dog.oval(cream, [4.57, 1.19, 0], [1.41, .81, .86]);
    dog.taper(scarlet, [.61, 0, 0], [1.21, 0, 0], 1.63);
    dog.taper(cream, [-3.12, 0, 0], [-5.62, 1.55, 0], .75, .23);
    for (const paw of sides) {
      dog.taper(charcoal, [2.72, 2.44, .75 * paw], [2.36, 4.13, 1.13 * paw], .72, 0);
      const legs = model.part(dog, [paw * 1.92, 0, 0]);
      for (const leg of sides) legs.taper(cream, [0, 0, .88 * leg], [.18 * paw, -3.1, leg], .49, .28);
      model.motions.push((t) => { legs.rotation.z = Math.cos(10 * t + side) * .63 * paw; });
    }
    model.motions.push((t) => {
      dog.position.y = 3.06 + .29 * Math.sin(t * 10 + side);
      dog.rotation.z = .12 * Math.cos(t * 10 + side);
    });
  }
}

function vessel(model: Miniature, pirate: boolean, ice: boolean, wakes: boolean) {
  const boat = model.part();
  if (ice) {
    boat.block(0xb16034, [0, 1.46, 0], [18, 1.46, 2.74]);
    boat.block(timber, [1.55, 1.21, 0], [2.23, .95, 14]);
    for (const side of sides) boat.block(charcoal, [1.55, .55, side * 6.68], [6.5, 1.13, .56]);
    boat.block(charcoal, [-7.31, .55, 0], [4.55, 1.13, .56]);
    boat.oval(scarlet, [-4, 3, 0], [2.28, 1.78, 1.19]);
    boat.oval(cream, [-4.9, 5.35, 0], [1.28, 1.31, 1.27]);
  } else {
    boat.oval(pirate ? charcoal : 0xa82b23, [0, 1.18, 0], [12.87, 3.5, 4.35]);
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
      boat.taper(timber, [-4.9, 5, 0], [-4.9, 16, 0], .27, .18);
      boat.fabric(0x393246, [[-5, 15], [-10, 13], [-11, 8], [-5, 8]]);
    }
  }
  boat.taper(timber, [1.75, 1, 0], [1.75, 20, 0], .4, .19);
  const sail = model.part(boat, [1.6, 0, 0]);
  sail.fabric(pirate ? 0x252044 : cream, [[-.21, 18.42], [-.21, 5], [-8.71, 5.46], [-6.15, 11.77]]);
  sail.fabric(ice ? 0x087ad6 : pirate ? 0x51436b : 0xffbe38, [[.76, 17], [.76, 5], [9.05, 5.24]]);
  for (const side of sides) {
    if (pirate) {
      sail.oval(cream, [-2.7, 10.36, side * .125], [1.33, 1.35, .19]);
      sail.block(cream, [-2.7, 9.18, side * .125], [1.39, .88, .18]);
      for (const eye of sides) {
        sail.oval(charcoal, [-2.7 + .49 * eye, 10.39, side * .28], [.33, .45, .11]);
        sail.block(cream, [-2.7, 7.69, side * .14], [4.22, .31, .11], .32 * eye);
      }
    } else {
      sail.fabric(ice ? 0x087ad6 : scarlet, [[-.3, 6.87], [-7.98, 7.14], [-7.03, 9.52], [-.3, 9.28]], .12 * side);
      sail.fabric(ice ? 0x087ad6 : scarlet, [[-.3, 11.18], [-6.25, 11.59], [-4.95, 13.02], [-.3, 12.77]], .12 * side);
    }
  }
  sail.fabric(scarlet, [[0, 20.86], [-6.91, 19.27], [0, 18.52]]);
  const size = pirate ? 2.49 : 1.52;
  boat.scale.setScalar(size);
  if (wakes && !ice) {
    const foam = model.part();
    for (const side of sides) {
      foam.taper(0xf1fffa, [-5, .39, side * 3.55], [-20, .36, side * 7.71], .84, .19);
      foam.taper(0x9feef5, [-6, .31, side * 3.75], [-15, .31, side * 5.2], .62, .18);
    }
    model.motions.push((t) => { foam.scale.set(size * (.99 + .09 * Math.sin(t * 3.9)), 1, size); });
  }
  model.motions.push((t) => {
    sail.rotation.y = .37 + .16 * Math.sin(t * 1.65);
    if (!ice) {
      boat.rotation.x = Math.sin(t * 2.3) * .081;
      boat.rotation.z = Math.cos(t * 1.77) * .044;
      boat.position.y = wakes ? Math.sin(t * 2.46) * .61 : 0;
    }
  });
}

function swimmer(model: Miniature, kind: "dolphin" | SeaCreatureKind) {
  if (kind === "sea_serpent") {
    const head = model.part();
    head.oval(0x209566, [19, 9, 0], [5, 11, 4.82], -.33);
    head.oval(0x70c851, [25, 18, 0], [7, 5.3, 5.37]);
    head.oval(0xffcd6b, [30, 16.77, 0], [5.25, 2.12, 3.78]);
    for (const side of sides) {
      head.taper(gold, [22, 21, side * 2], [18, 27, side * 4], 1.86, 0);
      head.oval(gold, [27, 19, side * 4.8], [1.42, 1.44, .85]);
      head.oval(charcoal, [27.23, 19, side * 5.32], [.42, 1.04, .5]);
    }
    model.motions.push((t) => { head.position.y = Math.sin(t * 2.36) * 1.4; });
    for (let i = 0; i < 11; i++) {
      const segment = model.part(model.root, [15 - i * 4.63, 0, 0]);
      const radius = 5.05 - i * .25;
      segment.oval(0x29a16d, [0, 0, 0], [4.92, radius, radius]);
      segment.taper(0xe4b165, [0, radius * .64, 0], [-1.56, radius + 2.14, 0], 1.36, .05);
      model.motions.push((t) => {
        segment.position.y = .9 + 3.9 * Math.sin(t * 2.36 - i * .95);
        segment.position.z = 3.18 * Math.sin(t * 1.72 - i * .65);
      });
    }
    return;
  }
  const dolphin = kind === "dolphin";
  const blue = dolphin ? 0x5898de : 0x453e89;
  const body = model.part();
  body.oval(blue, [1.3, 0, 0], [6.81, 3.11, 2.94]);
  body.oval(0xe8feff, [2, -.97, 0], [6.29, 2.28, 2.62]);
  if (dolphin) body.oval(blue, [7.6, -.35, 0], [2.9, .88, 1.21]);
  else body.oval(blue, [5.47, 0, 0], [4.13, 2.83, 3.18]);
  body.taper(blue, [-1.43, 2, 0], [-3.33, 5.29, 0], 1.38, 0);
  const tail = model.part(body, [-2.91, 0, 0]);
  tail.taper(blue, [0, 0, 0], [-6.14, 0, 0], 2.3, .64);
  for (const side of sides) {
    body.oval(blue, [.2, -.83, side * 3.48], [1.12, .53, 2.48], 0, .41 * side, -.7 * side);
    body.oval(dolphin ? charcoal : gold, [5.82, .72, side * (dolphin ? 2.03 : 3)], [.71, .74, .59]);
    body.oval(0xffffff, [6.02, .99, side * (dolphin ? 2.48 : 3.46)], [.22, .25, .23]);
    tail.oval(blue, [-6.45, 0, side * 1.71], [1.25, .48, 2.39], 0, -.21 * side, -.49 * side);
  }
  if (!dolphin) body.scale.setScalar(3.43);
  model.motions.push((t, p) => {
    tail.rotation.z = Math.sin(t * (dolphin ? 6.4 : 2.83)) * .34;
    const jump = Math.max(0, 1 - ((p - .5) * 4) ** 2);
    body.position.y = dolphin ? -.86 + 10 * jump : -1.26 + 2 * Math.sin(1.42 * t);
    body.rotation.z = dolphin ? Math.sin(p * Math.PI * 2) * Math.sqrt(jump) : Math.cos(t * 1.42) * .11;
  });
}

export function marine(model: Miniature, kind: "sailboat" | "pirate_ship" | "dolphin" | SeaCreatureKind | IceActorKind, water: boolean) {
  // Keep the enlarged actors within their route planner's clearances.
  if (kind === "dog_sled" || kind === "ice_skater") model.root.scale.setScalar(1.59);
  else if (kind === "dolphin") model.root.scale.setScalar(1.79);
  else if (kind === "leviathan" || kind === "sea_serpent") model.root.scale.setScalar(1.17);
  if (kind === "ice_skater") traveler(model, true, true);
  else if (kind === "dog_sled") sled(model);
  else if (kind === "sailboat" || kind === "pirate_ship" || kind === "ice_sailboat") vessel(model, kind === "pirate_ship", kind === "ice_sailboat", water);
  else swimmer(model, kind);
}
