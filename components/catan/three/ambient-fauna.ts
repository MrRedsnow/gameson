import * as THREE from "three";
import type { WildlifeSpecies } from "@/lib/catan-ambient";
import { Miniature, sides } from "./ambient-model";

const ink = 0x181632;
const cream = 0xffefd2;
const coat = {
  sheep: 0xffefcb, deer: 0xd38135, stag: 0xac5123, fox: 0xfc6117, boar: 0x744030,
  salamander: 0x192844, toad: 0x99be31, newt: 0x209065, hare: 0xdc9556,
  field_mouse: 0x966d5c, pheasant: 0xc04b15, squirrel: 0xe05818, badger: 0x545b76, hedgehog: 0x80462b,
};

export function animal(model: Miniature, species: WildlifeSpecies | "sheep", winter: boolean) {
  const wool = species === "sheep";
  const deer = species === "deer" || species === "stag";
  const amphibian = species === "salamander" || species === "newt" || species === "toad";
  const bird = species === "pheasant";
  const rodent = species === "squirrel" || species === "field_mouse";
  const compact = rodent || species === "hedgehog" || species === "hare";
  const longEars = species === "hare";
  const darkFace = wool || species === "badger";
  const fur = winter && longEars ? 0xeee7db : coat[species];
  const hip = amphibian ? .72 : compact ? 1.16 : deer ? 3.8 : 2;
  const height = amphibian ? 1 : compact ? 1.65 : wool ? 2.45 : 1.92;
  const length = amphibian && species !== "toad" ? 2.8 : compact || amphibian ? 2.45 : 3.8;
  const breadth = wool ? 2.45 : amphibian ? 1.14 : 1.65;
  const body = model.part();
  body.oval(fur, [0, height * .42, 0], [length, height, breadth]);
  const neckTop = deer || bird ? 3.5 : wool ? 1.57 : height * .55;
  const head = model.part(body, [length * (wool ? .94 : .85), neckTop, 0]);
  head.scale.setScalar(wool ? 1.21 : 1.14);
  const headTint = darkFace ? 0x38293c : bird ? 0x007360 : species === "hedgehog" ? 0xeaac72 : fur;
  head.oval(headTint, [0, 0, 0], [1.58, amphibian ? .78 : 1.37, 1.37]);
  head.taper(bird ? 0xf2bd47 : darkFace ? ink : headTint, [.49, -.21, 0], [2.26, -.56, 0], .84, bird ? 0 : .46);
  if (!bird) head.oval(species === "boar" ? 0xbd8174 : ink, [2.22, -.53, 0], [.35, .29, .41]);

  if (deer || bird) body.taper(fur, [1.6, .76, 0], [3.15, 3.36, 0], 1.39, .87);
  if (bird) {
    body.taper(cream, [2.77, 2.69, 0], [2.94, 2.98, 0], .98, .93);
    body.taper(0x753820, [-2, 1, 0], [-9, 2.65, 0], 1, .2);
  }
  if (wool) {
    // Warm white curls, dark masks and a vermilion collar read against
    // green grass and snow even when the island is fitted to a phone.
    head.oval(0xfffcf1, [-.31, 1.09, 0], [1.43, .75, 1.47]);
    head.oval(0x965c56, [1.58, -.41, 0], [.76, .59, .87]);
    body.taper(0xd52f21, [2.28, 1.14, 0], [3.05, 1.28, 0], 2.22, 2.04);
    body.taper(0xffad00, [3, .15, 0], [3, -.99, 0], .32, .68);
    body.oval(cream, [-3.6, 1.3, 0], [.8, .91, .86]);
    body.oval(0xfffff8, [-.9, 2.63, 0], [1.83, 1.2, 1.65]);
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
      for (let i = 0; i < 4; ++i) body.oval(species === "newt" ? 0xed843c : 0xe9bf44, [i - 1.5, 1.18, side * .56], [.34, .18, .24]);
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
      body.taper(i % 3 ? 0x87512c : 0xc49966, [x, 1.14, z], [x - .77, 3.15 - .21 * x * x, z * 1.4], .45, .04);
    }
  }
  if (species === "fox" || rodent || (amphibian && species !== "toad")) {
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
    model.motions.push((t) => { tail.rotation.y = Math.sin(t * 4) * .32; });
  }

  for (const side of sides) for (const end of sides) {
    if (bird && end === -1) continue;
    const leg = model.part(body, [bird ? 0 : length * .53 * end, 0, side * breadth * .56]);
    const foot = wool || darkFace ? ink : bird ? 0xd59832 : fur;
    const lateral = amphibian ? 1.31 * side : 0;
    const knee = (longEars || species === "toad") && end === -1 ? .86 : -.16;
    leg.taper(foot, [0, .24, 0], [knee, -hip * .56, lateral], deer ? .34 : .49, .28);
    leg.taper(foot, [knee, -hip * .56, lateral], [0, -hip + .21, lateral], .28, .21);
    leg.oval(amphibian ? foot : ink, [.19, -hip + .19, lateral], [longEars ? .8 : .51, .25, .36]);
    model.motions.push((t, p) => { leg.rotation.z = Math.sin(t * (compact ? 12 : 7.6)) * .39 * side * end * (wool ? p : 1); });
  }
  model.motions.push((t, p) => {
    const stride = wool ? p : 1;
    body.position.y = hip + (longEars ? .87 : .12) * Math.abs(Math.sin(t * (compact ? 12 : 7.6))) * stride;
    head.rotation.z = wool ? -.1 - .23 * (1 + Math.cos(3 * t)) * stride : .08 * Math.cos(6 * t);
    head.rotation.y = .22 * Math.sin(2.6 * t) * stride;
  });
}

// Flock members share one articulated sheep. Only the grazing member needs
// its joint matrices changed during a frame.
export function flock(group: THREE.Group, sheep: { hexId: number; sheepIndex: number; point: { x: number; y: number } }[], detailed: boolean, winter: boolean) {
  const model = new Miniature(detailed);
  animal(model, "sheep", winter);
  model.finish();
  const meshes = model.parts.map((part) => {
    const mesh = new THREE.InstancedMesh(part.geometry, part.material, sheep.length);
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
    sheep.length,
  );
  contact.name = "sheep";
  contact.frustumCulled = false;
  group.add(contact);
  const put = (index: number, x: number, z: number, yaw: number, t: number, stride = 0) => {
    model.root.position.set(x, 0, z);
    model.root.scale.setScalar((index + sheep[index].hexId) % 4 === 0 ? 1.44 : 1.7);
    model.root.rotation.y = yaw;
    model.pose(t, stride);
    model.root.updateMatrixWorld();
    contact.setMatrixAt(index, model.root.matrixWorld);
    contact.instanceMatrix.needsUpdate = true;
    meshes.forEach((mesh, i) => {
      mesh.setMatrixAt(index, model.parts[i].matrixWorld);
      mesh.instanceMatrix.needsUpdate = true;
    });
  };
  const restYaw = (id: number) => (id % 2 !== sheep[id].hexId % 2 ? Math.PI + .54 : -.54) + .42 * Math.cos(id * 1.61);
  const rest = (index: number) => {
    const { point } = sheep[index];
    put(index, point.x, point.y, restYaw(index), 0);
  };
  sheep.forEach((_, index) => rest(index));
  return { put, rest, restYaw };
}

export function flyer(model: Miniature, kind: "gull" | "forest_bird" | "butterfly", mobile: boolean) {
  const gull = kind === "gull";
  const butterfly = kind === "butterfly";
  for (let i = 0; i < (gull ? mobile ? 2 : 3 : 1); ++i) {
    const wing = gull ? 0xfffdf3 : butterfly ? 0xffb200 : 0x067cc5;
    const chest = model.part(model.root, [-i * 13, 0, (i % 2 ? 1 : -1) * i * 7]);
    chest.oval(butterfly ? ink : gull ? cream : 0xffac42, [0, 0, 0], [butterfly ? 1.77 : 3.8, butterfly ? .39 : 1.3, butterfly ? .39 : 1.46]);
    if (!butterfly) {
      chest.oval(wing, [2.56, .6, 0], [1.37, 1.34, 1.33]);
      chest.taper(0xe99124, [3.09, .61, 0], [5.21, .5, 0], .54, 0);
      chest.oval(wing, [-3.75, .24, 0], [2.32, .25, 1.52], -.17);
    }
    for (const side of sides) {
      const feather = model.part(chest);
      if (butterfly) {
        feather.oval(ink, [.45, 0, 2.45 * side], [2.29, .24, 2.53]);
        feather.oval(wing, [.45, .06, 2.23 * side], [1.99, .25, 2.07]);
        feather.oval(0xff4226, [-1.47, 0, 1.76 * side], [1.42, .25, 1.74]);
        feather.oval(ink, [1, .22, 3.25 * side], [.57, .15, .55]);
        feather.oval(0xfff8db, [1.17, .32, 3.24 * side], [.31, .14, .3]);
      } else {
        chest.oval(ink, [3.14, .88, 1.03 * side], [.32, .32, .27]);
        feather.oval(wing, [0, .23, 3.49 * side], [1.72, .4, 4.09], 0, -.12 * side);
        feather.oval(gull ? 0x374957 : 0x123859, [-1.21, .44, 7.25 * side], [1.24, .29, 2.91], 0, .12 * side, -.54 * side);
      }
      model.motions.push((t) => {
        feather.rotation.x = -side * (.28 + Math.sin(t * (gull ? 5 : butterfly ? 17 : 12) + i) * (gull ? .37 : .84));
      });
    }
    model.motions.push((t) => { chest.position.y = Math.sin(t * 2 + i) * 1.3; });
  }
}
