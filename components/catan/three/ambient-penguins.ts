import * as THREE from "three";
import { Miniature, sides } from "./ambient-model";

const ink = 0x14203a, charcoal = 0x233555, down = 0x8298ad, ivory = 0xfff8e6;
const tangerine = 0xff9018, gold = 0xffbe37, red = 0xeb3026, pine = 0x008564;

// The ice has no shadow map. Keep each footprint on the ice as the bird
// rocks above it, and stretch the chick's shadow along its slide.
function footprints(model: Miniature) {
  const disk = new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(disk.attributes.position.count * 4).fill(1), 4);
  for (let i = 1; i < colors.count; i++) colors.setW(i, 0);
  disk.setAttribute("color", colors);
  const material = new THREE.MeshBasicMaterial({ color: 0x193864, vertexColors: true, transparent: true, depthWrite: false });
  const shadows = new THREE.InstancedMesh(disk, material, 3);
  shadows.frustumCulled = false;
  model.root.add(shadows);
  const matrix = new THREE.Matrix4();
  model.motions.push((t, p) => {
    material.opacity = .64 * Math.min(1, t * 2.5, (1 - p) * 24);
    shadows.instanceMatrix.needsUpdate = true;
  });
  return (index: number, x: number, z: number, size: number, slide: number) => {
    matrix.makeScale((8.6 + 4.6 * slide) * size, 1, 6.7 * size).setPosition(x + slide, .36, z);
    shadows.setMatrixAt(index, matrix);
  };
}

function skid(model: Miniature, bird: THREE.Group) {
  const snow = model.part(bird, [-4, .31, 0]);
  snow.castShadow = false;
  for (const side of sides) {
    snow.taper(0xf1ffff, [0, 0, side * 2], [-14, 0, side * 3.8], .51, .08);
    for (let i = 0; i < (model.detailed ? 5 : 2); i++) {
      snow.oval(0xe1faff, [-3 - i * 1.8, .74 + Math.sin(i * 2 + side) * .68, side * (3.4 + i * .65)], [.68, .47, .44]);
    }
  }
  return snow;
}

export function penguins(model: Miniature) {
  model.root.scale.setScalar(1.18);
  const shadow = footprints(model);
  // The chick follows in a separate lane, clear of the adults' feet.
  for (const [index, scarf] of [red, 0, pine].entries()) {
    const chick = index === 1;
    const size = chick ? .78 : index === 0 ? 1.08 : 1;
    const bird = new THREE.Group();
    bird.scale.setScalar(size);
    model.root.add(bird);
    const body = model.part(bird);
    body.oval(chick ? down : charcoal, [0, 0, 0], [5.36, 7.13, 5.41]);
    body.oval(ivory, [2.28, -.16, 0], [3.77, 6.44, 4.84]);
    body.taper(chick ? down : ink, [-2.41, -2.95, 0], [-7.31, -5.73, 0], 2.43, .21);
    const head = model.part(body, [.66, 7.86, 0]);
    head.oval(ink, [0, 0, 0], [5.47, 5.43, 5.74]);
    head.taper(tangerine, [4.39, -.54, 0], [8.14, -.96, 0], 1.62, .28);
    head.taper(gold, [4.47, -.11, 0], [8.28, -.74, 0], 1.48, .19);
    if (chick) {
      head.scale.setScalar(1.09);
      head.oval(red, [-.88, 4.21, 0], [4.71, 3.84, 5.06], .24);
      head.oval(ivory, [-.29, 2.64, 0], [5.68, 1.15, 5.96], .14);
      head.oval(ivory, [-2.31, 8.07, 0], [1.73, 1.78, 1.73]);
    } else {
      body.oval(scarf, [.42, 4.69, 0], [5.62, 1.75, 5.76]);
      body.taper(scarf, [-2.45, 4.73, 0], [-9.94, 3.5, 0], 1.46, 1.1);
      body.taper(ivory, [-8.28, 3.77, 0], [-9, 3.65, 0], 1.24, 1.2);
    }
    const limbs = sides.map(side => {
      head.oval(ivory, [3.29, -.23, side * 2.35], [2.46, 3.38, 2.56]);
      head.oval(0x0c1425, [4.93, .93, side * 3.5], [.93, 1.08, .95]);
      head.oval(0xffffff, [5.45, 1.48, side * 3.92], [.34, .35, .34]);
      if (model.detailed) head.oval(chick ? 0xff9b89 : gold, [3.78, -.57, side * 4.74], [1.06, .55, .28]);
      const wing = model.part(body, [0, 2.83, side * 4.45]);
      wing.oval(chick ? 0x516781 : ink, [-.58, -3.64, 0], [1.88, 4.67, .99], -.21);
      const foot = model.part(bird);
      foot.oval(tangerine, [0, 0, 0], [2.84, .83, 1.73], 0, 0, -side * .19);
      return { side, wing, foot };
    });
    const snow = chick ? skid(model, bird) : null;
    model.motions.push((t, p) => {
      const step = t * (chick ? 14.7 : 11.6) + index * 2.21;
      const slide = chick ? THREE.MathUtils.smoothstep(p, .22, .29) - THREE.MathUtils.smoothstep(p, .62, .69) : 0;
      const walk = 1 - slide;
      const sway = Math.sin(step) * walk;
      const pop = chick && p > .6 ? 4 * slide * walk : 0;
      const lean = 1.37 * slide;
      bird.position.x = chick ? -5 + 9 * THREE.MathUtils.smoothstep(p, .26, .64) : (1 - index) * 25;
      bird.position.z = (chick ? 8 : -5) + .93 * sway + slide * Math.sin(t * 3.2);
      shadow(index, bird.position.x, bird.position.z, size, slide);
      body.position.y = 7.69 - 1.66 * slide + .47 * sway ** 2 + 1.96 * pop;
      body.rotation.x = .119 * sway + .067 * slide * Math.cos(t * 3.2);
      body.rotation.z = -lean - .07 * walk;
      // Counter-rotate the head so the chick looks ahead throughout its dive.
      head.rotation.z = lean + .46 + .12 * Math.sin(t * 3.1 + index);
      head.rotation.y = .49 * Math.sin(t * 1.81 + index * 2.6);
      if (snow) {
        snow.visible = slide > 0;
        snow.scale.set(slide * (.93 + .14 * Math.sin(t * 11)), slide * (1.2 + .75 * Math.cos(t * 13)), slide);
      }
      for (const { side, wing, foot } of limbs) {
        const swing = Math.cos(step) * side;
        const lift = Math.max(0, swing);
        // A triangular stride holds the planted foot nearly still in world space.
        foot.position.set(1.35 - 9 * slide + 1.43 * side * Math.asin(Math.sin(step)) * walk,
          .71 + 1.12 * lift * walk + slide * (5.8 + swing) + 1.96 * pop, side * 2.1);
        foot.rotation.z = .24 * lift - slide;
        wing.rotation.x = -side * (.35 + .21 * swing + .88 * slide + .44 * pop);
        wing.rotation.z = -.14 - side * sway * .28;
      }
    });
  }
}
