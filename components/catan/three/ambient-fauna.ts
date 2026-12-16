import * as THREE from "three";
import type { Hex } from "@/lib/catan";
import { ambientRandom, pointInAmbientBounds, type AmbientBounds, type AmbientGame, type WildlifeSpecies } from "@/lib/catan-ambient";
import { Miniature, sides } from "./ambient-model";

const ink = 0x181632;
const cream = 0xffefd2;
const coat = {
  sheep: 0xffefcb, deer: 0xd38135, stag: 0xac5123, fox: 0xfc6117, boar: 0x744030,
  salamander: 0x192844, toad: 0xac813d, newt: 0x788448, hare: 0xdc9556,
  field_mouse: 0x966d5c, pheasant: 0xc04b15, squirrel: 0xe05818, badger: 0x545b76, hedgehog: 0x80462b,
};

// One cycle per pair of poses in the 2D atlases. The walk of a grazing
// sheep and its slower head movement have separate rhythms.
const period = {
  sheep: .9, deer: .9, stag: .9, fox: .7, boar: .7, salamander: 1.2, toad: 1.2, newt: 1.2,
  hare: .7, field_mouse: .55, pheasant: .9, squirrel: .7, badger: .9, hedgehog: 1.2,
};

export function animal(model: Miniature, species: WildlifeSpecies | "sheep", winter: boolean) {
  const wool = species === "sheep";
  const deer = species === "deer" || species === "stag";
  const crawl = species === "salamander" || species === "newt";
  const amphibian = crawl || species === "toad";
  const bird = species === "pheasant";
  const rodent = species === "squirrel" || species === "field_mouse";
  const compact = rodent || species === "hedgehog" || species === "hare";
  const longEars = species === "hare";
  const hops = longEars || species === "toad";
  const darkFace = wool || species === "badger";
  const fur = winter && longEars ? 0xeee7db : coat[species];
  const rate = 2 * Math.PI / period[species];
  const hip = amphibian ? .72 : compact ? 1.16 : deer ? 3.8 : 2;
  const height = crawl ? 1 : species === "toad" ? 1.4 : compact ? 1.65 : wool ? 2.45 : 1.92;
  const length = crawl ? 2.8 : compact || amphibian ? 2.45 : 3.8;
  const breadth = wool ? 2.45 : crawl ? 1.14 : 1.65;
  const body = model.part();
  body.oval(fur, [0, height * .42, 0], [length, height, breadth]);
  if (winter && !wool && species !== "hedgehog") {
    body.oval(0xdce9f8, [-.1, height * 1.22, 0], [length * .7, height * .24, breadth * .62]);
  }
  if (deer || longEars) body.oval(cream, [-length * .96, height * .6, 0], [.65, .71, .66]);
  const neckTop = deer || bird ? 3.5 : wool ? 1.57 : height * .55;
  const head = model.part(body, [length * (wool ? .94 : .85), neckTop, 0]);
  head.scale.setScalar(wool ? 1.21 : 1.14);
  const headTint = darkFace ? 0x38293c : bird ? 0x007360 : species === "hedgehog" ? 0xeaac72 : fur;
  head.oval(headTint, [0, 0, 0], [1.58, amphibian ? .78 : 1.37, 1.37]);
  if (!amphibian) {
    head.taper(bird ? 0xf2bd47 : darkFace ? ink : headTint, [.49, -.21, 0], [2.26, -.56, 0], .84, bird ? 0 : .46);
    if (!bird) head.oval(species === "boar" ? 0xbd8174 : ink, [2.22, -.53, 0], [.35, .29, .41]);
  }

  if (deer || bird) body.taper(fur, [1.6, .76, 0], [3.15, 3.36, 0], 1.39, .87);
  if (bird) {
    body.taper(cream, [2.77, 2.69, 0], [2.94, 2.98, 0], .98, .93);
    body.taper(0x753820, [-2, 1, 0], [-9, 2.65, 0], 1, .2);
  }
  if (species === "badger") head.oval(cream, [.69, .74, 0], [1.71, .48, .43], -.54);
  if (species === "boar") {
    body.taper(fur, [-2.4, .94, 0], [-4.26, .08, 0], .56, .12);
    for (let i = 0; i < 4; i++) body.taper(0x452a24, [i - 1, 2, 0], [i - 1.4, 3.14, 0], .65, .06);
  }
  if (wool) {
    // Warm white curls, dark masks and a vermilion collar read against
    // green grass and snow even when the island is fitted to a phone.
    head.oval(0xfffcf1, [-.31, 1.09, 0], [1.43, .75, 1.47]);
    head.oval(0x965c56, [1.58, -.41, 0], [.76, .59, .87]);
    body.taper(0xd52f21, [2.28, 1.14, 0], [3.05, 1.28, 0], 2.22, 2.04);
    body.taper(0xffad00, [3, .15, 0], [3, -.99, 0], .32, .68);
    body.oval(cream, [-3.6, 1.3, 0], [.8, .91, .86]);
    body.oval(winter ? 0xe0edf9 : 0xfffff8, [-.9, 2.63, 0], [1.83, 1.2, 1.65]);
    if (model.detailed) {
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        body.oval(i % 3 ? 0xfff8ea : 0xffe6b9, [2.28 * Math.cos(angle) - .42, 1.67, 1.67 * Math.sin(angle)], [1.39, 1.51, 1.18]);
      }
      head.oval(0xffffff, [.39, 1.35, 0], [.84, .71, .86]);
    }
  }

  for (const side of sides) {
    const eye = amphibian ? .42 : .22;
    if (wool) head.oval(0xfff8eb, [.96, eye, .96 * side], [.43, .5, .47]);
    head.oval(ink, [1.02, eye, 1.1 * side], [.36, .41, .33]);
    if (model.detailed || wool) head.oval(0xffffff, [1.15, eye + .18, 1.31 * side], [.15, .16, .15]);
    if (wool) {
      head.oval(headTint, [-.24, .38, 1.75 * side], [.61, .47, 1.15], 0, .24 * side);
      head.oval(0xff9581, [.02, .61, 1.84 * side], [.37, .25, .71], 0, .24 * side);
    } else if (bird) {
      head.oval(0xcd3d22, [.74, -.12, 1.1 * side], [.49, .28, .23]);
      body.oval(0xd79c62, [-.67, .82, side * 1.32], [2.85, 1.13, .58], -.15);
    } else if (amphibian) {
      head.oval(0xe8c556, [.77, .39, .88 * side], [.49, .45, .44]);
      if (species === "newt") body.oval(0xfd8321, [0, .35, side * .89], [2.45, .34, .27]);
      const spots = species === "newt" ? ink : species === "toad" ? 0x73502d : 0xffcb13;
      for (let i = 0; i < 4; ++i) body.oval(spots, [i - 1.5, height * 1.1, side * breadth * .54], [.34, .21, .29]);
    } else if (species !== "hedgehog") {
      const earHeight = longEars ? 2.22 : rodent ? .93 : .84;
      head.oval(fur, [-.63, .79 + .72 * earHeight, .83 * side], [.62, earHeight, .46], longEars ? .34 : .15, .29 * side);
      if (longEars || rodent) head.oval(0xe6a28e, [-.27, .79 + .72 * earHeight, .83 * side], [.32, earHeight * .74, .3], longEars ? .34 : .15, .29 * side);
    }

    if (species === "stag") {
      head.taper(0xe3bd7d, [-.43, 1, .44 * side], [-1.56, 4.77, 1.87 * side], .29, .09);
      for (let i = 0; i < 3; i++) head.taper(0xe3bd7d, [-.88 - i * .26, 2.3 + i * .8, (.96 + i * .3) * side], [.67 - i * .5, 3.43 + i * .82, (1.36 + i * .37) * side], .19, .035);
    }
    if (species === "boar") head.taper(cream, [1.28, -.8, side * .56], [2, .09, side * .94], .24, .04);
    if (species === "fox") head.oval(cream, [.54, -.73, .86 * side], [1.14, .56, .47]);
    if (species === "badger") head.oval(cream, [-.06, .94, side * .68], [1.48, .38, .32], -.16);
    if (species === "deer") for (let n = 0; n < 4; n++) body.oval(cream, [-2 + n, 2.09, side * 1.05], [.3, .19, .22]);
  }
  if (species === "hedgehog") {
    const count = model.detailed ? 19 : 8;
    for (let i = 0; i < count; ++i) {
      const x = (i % 5 - 2) * .83;
      const z = Math.sin(i * 2.4);
      body.taper(i % 3 ? 0x87512c : winter ? 0xdce9f8 : 0xc49966, [x, 1.14, z], [x - .77, 3.15 - .21 * x * x, z * 1.4], .45, .04);
    }
  }
  if (species === "fox" || rodent || crawl) {
    const tail = model.part(body, [-length * .74, .65, 0]);
    if (species === "squirrel") {
      tail.oval(fur, [-1.4, 1.77, 0], [1.2, 2.66, 1.22], .42);
      tail.oval(fur, [-1.26, 3.85, 0], [1.75, 1.29, 1.13], .07);
    } else if (species === "fox") {
      tail.oval(fur, [-2.25, .48, 0], [2.95, 1.09, 1.09], -.18);
      tail.taper(cream, [-4.3, .83, 0], [-6.1, 1.4, 0], .8, .14);
    } else {
      const color = rodent ? 0xc08474 : fur;
      tail.taper(color, [0, 0, 0], [-3, -.24, .76], rodent ? .18 : .82, .22);
      tail.taper(color, [-3, -.24, .76], [-5, -.43, .21], .22, .02);
    }
    model.motions.push((t) => {
      tail.rotation.y = Math.sin(t * rate - .85) * (crawl ? .46 : .24);
      if (species === "squirrel") tail.rotation.z = .24 * Math.cos(t * rate);
    });
  }

  const legs: { leg: typeof body; side: number; end: number }[] = [];
  for (const side of sides) for (const end of sides) {
    if (bird && end === -1) continue;
    const leg = model.part(body, [bird ? 0 : length * .53 * end, 0, side * breadth * .56]);
    legs.push({ leg, side, end });
    const foot = wool || darkFace ? ink : bird ? 0xd59832 : fur;
    const lateral = amphibian ? 1.31 * side : 0;
    const knee = hops && end === -1 ? .86 : -.16;
    if (hops && end === -1) leg.oval(fur, [.27, .08, .38 * side], [1.01, .82, .76], -.41);
    leg.taper(foot, [0, .24, 0], [knee, -hip * .56, lateral], deer ? .34 : .49, .28);
    leg.taper(foot, [knee, -hip * .56, lateral], [0, -hip + .21, lateral], .28, .21);
    leg.oval(amphibian ? foot : ink, [.19, -hip + .19, lateral], [longEars ? .8 : .51, .25, .36]);
  }
  model.motions.push((t, p) => {
    const stride = wool ? p : 1;
    const phase = t * rate;
    const swing = Math.sin(phase) * stride;
    const lift = hops ? Math.max(0, -Math.cos(phase)) : 0;
    for (const { leg, side, end } of legs) {
      // Hares and toads push off with both hind feet. Salamanders and
      // newts advance their splayed feet in the plane of the ground.
      if (hops) leg.rotation.z = lift * (.78 * end - .45 * swing);
      else if (crawl) leg.rotation.y = .53 * swing * end;
      else leg.rotation.z = .39 * swing * side * end;
    }
    if (hops) {
      body.position.y = hip + lift * (longEars ? 1.42 : 1.04);
      body.rotation.z = .42 * lift * swing;
      body.position.x = -.37 * swing;
    } else {
      body.position.y = hip + (crawl ? .04 : .12) * Math.abs(swing);
      if (crawl) body.rotation.y = .18 * swing;
    }
    if (wool) {
      // Take small bites between longer looks around, even with planted feet.
      const look = THREE.MathUtils.smoothstep(-Math.cos(1.25 * t + .42 * Math.sin(.73 * t)), .06, .82);
      const graze = (1 - look) * (1 - .87 * stride) * (.95 + .05 * Math.cos(8 * t));
      head.rotation.y = Math.sin(1.82 * t) * (.09 + .32 * look) * (1 - .72 * stride);
      head.rotation.z = .08 - 1.02 * graze - .07 * stride * Math.cos(phase * 2);
      head.position.y = neckTop + .6 - 1.18 * graze;
      head.position.x = length * .94 + .38 * graze;
      return;
    }
    head.rotation.y = .22 * Math.sin(2.6 * t);
    if (bird) {
      head.position.x = length * .85 + .34 * Math.sin(phase * 2);
      head.rotation.z = -.1 + .21 * Math.cos(phase * 2);
    } else if (crawl) {
      head.rotation.y -= .35 * swing;
    } else {
      const sniff = species === "boar" || species === "badger" || species === "hedgehog";
      head.rotation.z = sniff ? -.28 - .14 * Math.cos(phase * 2) : .1 * Math.cos(phase);
    }
  });
}

const sheepPerField = 4;

// Each field has its own clock so walks never compete with birds or boats.
function pasture(gameId: string, hex: Hex, field: number, preview: boolean) {
  const random = ambientRandom(gameId + ":pasture:" + hex.id);
  const members = Array.from({ length: sheepPerField }, (_, i) => {
    const index = field * sheepPerField + i;
    const side = i % 2 === hex.id % 2 ? -1 : 1;
    const row = i < 2 ? -1 : 1;
    const size = (index + hex.id) % sheepPerField === 0 ? 1.44 : 1.7;
    const yaw = (side > 0 ? Math.PI + .54 : -.54) + .42 * Math.cos(index * 1.61);
    // Two grass patches in this sheep's quarter, clear of the number and fence.
    const dx = side * (1.5 + 2 * random()), dz = -row * (7 + 2 * random());
    const rate = .84 + .32 * random();
    const phase = ((i + field) % sheepPerField + random()) * 1.25;
    return { index, size, yaw, dx, dz, rate, phase, onInnerPatch: false,
      x: hex.x + side * 25, z: hex.y + row * 18 };
  });
  let time = 0, walkAt = preview ? 0 : .3 + random() * 2.4;
  let walker = Math.floor(random() * members.length), duration = 0;
  function advance(dt: number, busy: boolean) {
    time += dt;
    const sheep = members[walker];
    if (duration && time >= walkAt + duration) {
      sheep.onInnerPatch = !sheep.onInnerPatch;
      walker = (walker + 1) % members.length;
      walkAt = time + .6 + random() * 1.8;
      duration = 0;
    } else if (!duration && time >= walkAt && !busy) {
      walkAt = time;
      // Allow time to turn at each end. Smaller sheep take shorter steps.
      duration = (1.1 + Math.hypot(sheep.dx, sheep.dz) / (3.3 * sheep.size)) / sheep.rate;
    }
  }
  function pose(model: Miniature, sheep: typeof members[number]) {
    const { x, z, dx, dz, yaw, onInnerPatch, size } = sheep;
    let travel = 0, stride = 0, heading = yaw;
    if (duration && members[walker] === sheep) {
      const p = (time - walkAt) / duration;
      const facing = Math.atan2(onInnerPatch ? dz : -dz, onInnerPatch ? -dx : dx);
      const edge = Math.min(p, 1 - p);
      heading += Math.atan2(Math.sin(facing - yaw), Math.cos(facing - yaw)) * THREE.MathUtils.smoothstep(edge, 0, .28);
      travel = THREE.MathUtils.smoothstep(p, .12, .88);
      stride = THREE.MathUtils.smoothstep(edge, 0, .32);
    }
    const offset = onInnerPatch ? 1 - travel : travel;
    model.root.position.set(x + dx * offset, 0, z + dz * offset);
    model.root.scale.setScalar(size);
    model.root.rotation.y = heading;
    model.pose(time * sheep.rate + sheep.phase, stride);
  }
  return { hex, members, advance, pose };
}

// One articulated model and one set of instance buffers for the entire island.
export function flock(group: THREE.Group, game: AmbientGame, detailed: boolean, winter: boolean, preview: boolean) {
  const pastures = game.board.hexes.filter(hex => hex.resource === "wool")
    .map((hex, field) => pasture(game.id, hex, field, preview));
  const count = pastures.length * sheepPerField;
  const model = new Miniature(detailed);
  animal(model, "sheep", winter);
  model.finish();
  const meshes = model.parts.map((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = "sheep";
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });
  // A contact patch anchors each animal even without dynamic shadows.
  const contact = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2).scale(4.72, 1, 2.88).translate(0, .06, 0),
    new THREE.MeshBasicMaterial({ color: winter ? 0x385987 : 0x28320d, transparent: true, opacity: .38, depthWrite: false }),
    count,
  );
  contact.name = "sheep";
  contact.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  contact.frustumCulled = false;
  group.add(contact);
  let last = 0;
  function update(seconds: number, busy: boolean, view?: AmbientBounds) {
    const dt = seconds - last;
    last = seconds;
    for (const field of pastures) {
      const { hex, members } = field;
      // Freeze local time off-screen and under the robber, including a walk in progress.
      if (hex.id === blocked || (view && !pointInAmbientBounds(hex, view, -54))) continue;
      field.advance(dt, busy);
      for (const sheep of members) {
        const { index } = sheep;
        field.pose(model, sheep);
        model.root.updateMatrixWorld();
        contact.setMatrixAt(index, model.root.matrixWorld);
        for (let i = 0; i < meshes.length; i++) meshes[i].setMatrixAt(index, model.parts[i].matrixWorld);
      }
    }
    contact.instanceMatrix.needsUpdate = true;
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true;
  }
  const shadow = new THREE.Color(0xd0d5df);
  const lit = new THREE.Color(0xffffff);
  let blocked: number | undefined;
  const setBlocked = (hexId: number) => {
    if (blocked === hexId) return;
    blocked = hexId;
    for (const mesh of meshes) {
      for (const { hex, members } of pastures) {
        for (const member of members) mesh.setColorAt(member.index, hex.id === hexId ? shadow : lit);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  update(0, true);
  setBlocked(game.robberHex);
  return { update, setBlocked };
}

export function flyer(model: Miniature, kind: "gull" | "forest_bird" | "butterfly", mobile: boolean, winter = false) {
  const gull = kind === "gull";
  const butterfly = kind === "butterfly";
  const wing = gull ? 0xfffdf3 : butterfly ? (winter ? 0xffb676 : 0xffb200) : (winter ? 0x8798ba : 0x537398);
  const tip = gull ? 0x374957 : 0x233145;
  const rate = 2 * Math.PI / (gull ? .85 : butterfly ? .24 : .55);
  for (let i = 0; i < (gull ? mobile ? 2 : 3 : 1); ++i) {
    const chest = model.part(model.root, [-i * 13, 0, (i % 2 ? 1 : -1) * i * 7]);
    chest.oval(butterfly ? ink : winter ? 0xf2f5ff : cream, [0, 0, 0], [butterfly ? 1.77 : 3.8, butterfly ? .39 : 1.3, butterfly ? .39 : 1.46]);
    if (!butterfly) {
      chest.oval(wing, [2.56, .6, 0], [1.37, 1.34, 1.33]);
      chest.taper(gull ? 0xe99124 : tip, [3.09, .61, 0], [5.21, .5, 0], .54, 0);
      chest.oval(wing, [-3.75, .24, 0], [2.32, .25, 1.52], -.17);
    }
    const wings: { feather: typeof chest; side: number }[] = [];
    for (const side of sides) {
      const feather = model.part(chest);
      wings.push({ feather, side });
      if (butterfly) {
        chest.taper(ink, [1.28, 0, 0], [2.72, .62, .89 * side], .11, .05);
        feather.oval(ink, [.45, 0, 2.45 * side], [2.29, .24, 2.53]);
        feather.oval(wing, [.45, .06, 2.23 * side], [1.99, .25, 2.07]);
        feather.oval(ink, [-1.47, 0, 1.76 * side], [1.42, .25, 1.74]);
        feather.oval(winter ? 0xee9862 : 0xff6726, [-1.43, .06, 1.74 * side], [1.14, .26, 1.36]);
        feather.oval(ink, [1, .22, 3.25 * side], [.57, .15, .55]);
        feather.oval(0xfff8db, [1.17, .32, 3.24 * side], [.31, .14, .3]);
      } else {
        chest.oval(ink, [3.14, .88, 1.03 * side], [.32, .32, .27]);
        if (model.detailed) chest.taper(gull ? 0xed9b23 : tip, [-1, -.4, .42 * side], [-2.7, -1.6, .68 * side], .18, .13);
        feather.oval(wing, [0, .23, 3.49 * side], [1.72, .4, 4.09], 0, -.12 * side);
        feather.oval(tip, [-1.21, .44, 7.25 * side], [1.24, .29, 2.91], 0, .12 * side, -.54 * side);
        if (model.detailed) for (let j = 0; j < 3; j++) {
          feather.taper(tip, [-1, .52, (5.9 + j) * side], [-3.12, .28, (7.1 + j * 1.27) * side], .36, .12);
        }
      }
    }
    model.motions.push((t) => {
      // Stagger the gulls' glides and let the butterfly close both wings
      // above its back, keeping its body clear of the fluttering edges.
      const bank = Math.sin(t * (butterfly ? 4.3 : 1.7) + i);
      const beat = Math.sin(t * rate + i * 1.76);
      const flap = gull ? .21 + .61 * beat * Math.max(0, .41 + .59 * bank)
        : butterfly ? .71 + .66 * beat : .24 + .8 * beat;
      for (const { feather, side } of wings) feather.rotation.x = -side * flap;
      chest.rotation.x = bank * (butterfly ? .38 : .24);
      chest.position.y = 1.3 * bank - .38 * beat;
      if (butterfly) chest.position.z = 1.67 * Math.cos(3.2 * t);
    });
  }
}
