import * as THREE from "three";
import { Miniature, sides } from "./ambient-model";

type Point = [number, number];
const skin = 0x60ce83, flipper = 0x2dad78, spots = 0x197759, cream = 0xffedac;

/** Five vertebral plates meet alternating pairs of side plates. Each shares
 * its outer vertices with its neighbours, leaving a continuous golden seam
 * on the domed shell. All plates draw together on one mesh. */
function shell(model: Miniature) {
  const positions: number[] = [], colors: number[] = [];
  const color = new THREE.Color();
  function vertex([x, z]: Point, lift: number, tint: number) {
    positions.push(-4 + 19 * x, 1 + 9 * (1 - x * x - z * z) + lift, 14 * z);
    color.setHex(tint);
    colors.push(color.r, color.g, color.b);
  }
  function plate(points: Point[], tint: number) {
    const x = points.reduce((v, p) => v + p[0], 0) / points.length;
    const z = points.reduce((v, p) => v + p[1], 0) / points.length;
    const inset = points.map(([u, v]): Point => [u * .86 + x * .14, v * .86 + z * .14]);
    points.forEach(([u, v], i) => {
      const j = (i + 1) % points.length;
      const forward = (u - x) * (points[j][1] - z) < (v - z) * (points[j][0] - x);
      const [a, b] = forward ? [i, j] : [j, i];
      vertex(points[a], 0, 0xf6c858); vertex(points[b], 0, 0xf6c858); vertex(inset[b], .34, 0xe7a834);
      vertex(points[a], 0, 0xf6c858); vertex(inset[b], .34, 0xe7a834); vertex(inset[a], .34, 0xe7a834);
      vertex(inset[a], .34, tint); vertex(inset[b], .34, tint); vertex([x, z], .95, tint);
    });
  }
  const axis = [-1, -.6, -.2, .2, .6, 1];
  const seam = (i: number, side: number): Point => [axis[i], side * [0, .17, .22, .22, .17, 0][i]];
  const peak = (i: number, side: number): Point => [i * .4 - .8, side * [.28, .36, .39, .36, .28][i]];
  const rim = (x: number, side: number): Point => [x, side * Math.sqrt(1 - x * x)];
  for (let i = 0; i < 5; i++) {
    const corners = [seam(i, 1), peak(i, 1), seam(i + 1, 1)];
    if (i < 4) corners.push(seam(i + 1, -1));
    corners.push(peak(i, -1));
    if (i > 0) corners.push(seam(i, -1));
    plate(corners, [0x619935, 0x88b938, 0xb0cc44, 0x90ba33, 0x649c36][i]);
  }
  for (const side of sides) {
    for (let i = 0; i <= 5; i++) {
      const corners: Point[] = [seam(i, side)];
      if (i > 0) corners.push(peak(i - 1, side), rim((i - 3) * .4, side));
      if (i > 0 && i < 5) corners.push(rim(axis[i], side));
      if (i < 5) corners.push(rim((i - 2) * .4, side), peak(i, side));
      plate(corners, i % 2 ? 0x248753 : 0x449d47);
    }
    // Close the edge over the pale belly, also on the coarser body mesh.
    for (let i = 0; i < 10; ++i) {
      const a = rim((i - 5) * .2 * side, side), b = rim((i - 4) * .2 * side, side);
      vertex(a, 0, cream); vertex(b, -2, cream); vertex(b, 0, cream);
      vertex(a, 0, cream); vertex(a, -2, cream); vertex(b, -2, cream);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, model.material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function turtleSurface(p: number) {
  const u = Math.max(0, Math.min(1, p / .16, (.99 - p) / .17));
  return u * u * (3 - 2 * u);
}

export function seaTurtle(model: Miniature, water: boolean) {
  const body = model.part();
  body.oval(cream, [-4, -.35, 0], [19.5, 4.65, 14.45]);
  body.taper(skin, [-19, .45, 0], [-28.5, 0, 0], 2.45, .2);
  body.add(shell(model));
  const head = model.part(body, [11, .38, 0]);
  head.oval(flipper, [4.1, 0, 0], [7, 3.7, 3.98]);
  head.oval(skin, [10, 1.5, 0], [7.6, 6.35, 6.48]);
  head.oval(cream, [11.4, -.88, 0], [6.9, 3.46, 5.96]);
  head.oval(skin, [14, 1.34, 0], [4.86, 2.48, 4.65]);
  for (const side of sides) {
    head.oval(cream, [12.41, 3.23, side * 4.96], [2.4, 2.48, 1.59]);
    head.oval(0x173544, [12.92, 3.5, side * 5.4], [1.73, 1.94, 1.49]);
    head.oval(0xffffff, [13.66, 4.37, side * 6.3], [.53, .58, .48]);
    head.oval(spots, [17.36, 2.86, side * 1.56], [.61, .48, .54]);
    head.oval(spots, [8, 6.57, side * 2.75], [1.1, .63, .93]);
    if (model.detailed) {
      head.taper(spots, [18.1, .04, 0], [17.36, .12, side * 2.45], .18);
      head.taper(spots, [17.36, .12, side * 2.45], [16.34, .41, side * 3.78], .18, .14);
      head.oval(spots, [9.09, 5.42, side * 4.72], [.83, .67, .59]);
      head.oval(spots, [7.25, 4.33, side * 4.96], [.49, .54, .72]);
    }

    // Broad front paddles drive both sides together. Their tips fold back
    // during recovery while the short rear flippers steer.
    const arm = model.part(body, [6, 0, side * 9.5]);
    arm.oval(flipper, [.31, .12, side * 3.29], [4.57, 1.83, 6.89]);
    const tip = model.part(arm, [0, 0, side * 7.6]);
    tip.oval(skin, [-1.34, .12, side * 2.9], [3.18, 1.44, 5.93], 0, 0, side * -.48);
    tip.oval(spots, [-.23, 1.36, side * 2.4], [1.18, .42, 1.2]);
    if (model.detailed) {
      arm.oval(spots, [1.4, 1.71, side * 4.8], [1.45, .4, 1.23]);
      tip.oval(spots, [-2.26, 1.34, side * 4.73], [.82, .31, .9]);
    }
    const foot = model.part(body, [-16, .08, side * 7.2]);
    foot.oval(flipper, [-4.3, 0, side * 3.68], [8, 1.66, 3.4], 0, 0, side * .59);
    model.motions.push(t => {
      const stroke = t * 2.76 + .13 * side;
      arm.rotation.x = side * (.1 - .41 * Math.cos(stroke));
      arm.rotation.y = side * (-.1 + .5 * Math.sin(stroke));
      tip.rotation.x = -.21 * side * Math.cos(stroke - .59);
      tip.rotation.y = side * (-.14 + .3 * Math.sin(stroke - .61));
      foot.rotation.y = .3 * side * Math.sin(stroke * .5);
      foot.rotation.z = .24 * Math.sin(stroke - .8);
    });
  }
  model.motions.push((t, p) => {
    const surface = turtleSurface(p);
    const breath = Math.max(0, Math.cos((p - .47) * Math.PI * 2)) ** 2;
    body.position.y = 1.12 + .52 * Math.cos(t * 2.76) - 21 * (1 - surface);
    body.rotation.x = .095 * Math.sin(t * 1.38);
    body.rotation.z = .04 * Math.sin(t * 2.76) + (p < .5 ? 1 : -1) * surface * (1 - surface);
    head.rotation.z = .09 + .41 * breath + .06 * Math.sin(t * 2.76);
    head.rotation.y = .26 * Math.sin(t * 1.17);
  });
  if (!water) return;
  const wash = model.part();
  wash.castShadow = false;
  for (const side of sides) {
    wash.oval(0xdcffff, [5, .47, 15 * side], [2.23, .42, .69], 0, 0, side * .42);
    wash.oval(0xbbf8fa, [2.38, .32, 16.3 * side], [1.18, .36, .54], 0, 0, side * .35);
    if (!model.detailed) {
      wash.oval(0xbbf8fa, [-8, .48, side * 14.1], [6.4, .52, .81], 0, 0, side * -.22);
      wash.oval(0xdcffff, [-20, .58, side * 9.16], [4.64, .48, .72], 0, 0, side * -.56);
    }
  }
  const bubbles = model.part();
  bubbles.castShadow = false;
  for (const side of sides) for (let i = 0; i < (model.detailed ? 5 : 3); i++) {
    const radius = .48 + .24 * Math.sin(2.4 * i + side);
    bubbles.oval(0xd0ffff, [-2.14 * i, .6 + .81 * Math.cos(i * 3.8), side * (4 + 1.42 * i)], [radius, radius, radius]);
  }
  model.motions.push((t, p) => {
    const surface = turtleSurface(p);
    const push = .5 - .5 * Math.cos(t * 2.76);
    wash.scale.set(1, surface * (.38 + 1.28 * push), .91 + .14 * push);
    wash.position.set(1.63 * Math.sin(t * 2.76), -6 * (1 - surface), 0);
    const phase = (t * .91) % 1;
    bubbles.position.set(26 - 12 * phase, .4 - 7 * (1 - surface), 0);
    bubbles.scale.set(1, 1.48 * Math.sin(phase * Math.PI) * surface, 1);
    bubbles.visible = surface > .4;
  });
}
