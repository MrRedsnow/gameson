import { Quaternion, Vector3 } from "three";
import { Miniature, type Point } from "./pieces-model";

const clay = ["#cf5629", "#e0723b", "#b4431c", "#c74824", "#d96b39", "#ec7e41", "#c65729"];
const radii = [8.45, 8.35, 8.25, 8.05, 7.3, 5.75, 3.8];

function dome(body: Miniature, winter: boolean, detailed: boolean) {
  const point = (angle: number, r: number, y: number): Point => [Math.sin(angle) * r, y, Math.cos(angle) * r];
  // Stagger the joints between courses. The simpler shell uses continuous
  // bands in place of the recessed mortar and individually cut bricks.
  function course(row: number, y: number, height: number, base: number, rim: number, count: number) {
    const step = Math.PI * 2 / count;
    for (let i = 0; i < count; i++) {
      const a = (i + (row % 2) * .5) * step + .0135, b = a + step - .027;
      const left = point(a, base, y), right = point(b, base, y);
      const topLeft = point(a, rim, y + height), topRight = point(b, rim, y + height);
      const insetLeft = point(a, rim - 1.6, y + height - .04), insetRight = point(b, rim - 1.6, y + height - .04);
      body.face(clay[(i + 3 * row) % clay.length], left, right, topRight, topLeft);
      body.face(winter && y > 9 && i % 3 ? "#d1e5f7" : "#f79651", topLeft, topRight, insetRight, insetLeft);
      body.face("#8f3419", left, topLeft, insetLeft, point(a, base - 1.6, y));
      body.face("#8f3419", right, topRight, insetRight, point(b, base - 1.6, y));
    }
  }

  body.round("#693824", 0, 0, -1, .88, 9.3, 9, detailed ? 13 : 9);
  for (let i = 0; i < radii.length - 1; i++) {
    const y = .44 + i * 1.72, base = radii[i], rim = radii[i + 1];
    if (detailed) {
      body.round("#472122", 0, 0, y - .18, y + 1.68, base - .33, rim - .33, 18);
      course(i, y, 1.56, base, rim, 18 - i);
    } else {
      body.round(clay[i], 0, 0, y, y + 1.72, base, rim, 10);
    }
  }
  if (detailed) {
    body.round("#693124", 0, 0, 10.15, 12.85, 3.16, 2.72);
    course(0, 10.64, 1.06, 3.65, 3.38, 11);
    course(1, 11.9, 1.15, 3.6, 3.65, 11);
  } else {
    body.round("#b4431c", 0, 0, 10.64, 11.9, 3.65, 3.38);
    body.round(winter ? "#d1e5f7" : "#e0723b", 0, 0, 11.9, 13.05, 3.6, 3.65);
  }
}

function firebox(body: Miniature, fire: Miniature, detailed: boolean) {
  const arch = (angle: number, r: number, z: number): Point => [r * Math.cos(angle), 3.22 + r * Math.sin(angle), z];
  const stones = detailed ? 9 : 5, step = Math.PI / stones;
  for (let i = 0; i < stones; i++) {
    const a = i * step + .02, b = (i + 1) * step - .02;
    const z = i === (stones - 1) / 2 ? 9.35 : 9.12;
    const p = arch(a, 3.14, z), q = arch(b, 3.14, z), u = arch(b, 4.84, z), v = arch(a, 4.84, z);
    body.face(i % 2 ? "#e7874a" : "#ffc280", p, q, u, v);
    body.face("#ae4e27", v, u, arch(b, 4.84, 5.5), arch(a, 4.84, 5.5));
    body.face("#843318", q, p, arch(a, 3.14, 8), arch(b, 3.14, 8));
    fire.face("#421410", [0,3.22,8.54], arch(i * step, 3.26, 8.54), arch((i + 1) * step, 3.26, 8.54));
  }
  for (const side of [-1, 1]) {
    body.box("#ac4f2e", [side * 3.98,.93,7.52], [1.73,1.47,3.3]);
    body.box("#dc7744", [side * 3.98,2.5,7.52], [1.73,1.47,3.3]);
  }
  body.box("#643025", [0,.47,8.82], [9.6,.94,3.55]);
  fire.box("#6d1b0e", [0,1.82,8.59], [6.36,3.22,.13]);
  fire.box("#ff4511", [0,1.26,8.87], [5.75,.65,.56]);
  // Layer the flame cores towards the opening so they stay bright under the arch.
  const heights = [2.92, 4.22, 5.64, 3.68, 3.22];
  for (const [i, h] of heights.entries()) {
    const x = (i - 2) * 1.02;
    fire.face("#ff5b08", [x-1,1.42,8.78], [x+.76,1.42,8.78], [x+.52,h,8.78]);
    fire.face("#ffbf15", [x-.77,1.33,8.86], [x+.73,1.33,8.86], [x+.29,h-.78,8.86]);
    if (h > 3) fire.face("#fff6a2", [x-.42,1.27,8.98], [x+.65,1.27,8.98], [x+.1,h-1.63,8.98]);
  }
  fire.box("#ffb324", [0,1.15,9.24], [5.4,.42,.8]);
  if (detailed) {
    for (let i = 0; i < 7; i++) fire.box(i % 2 ? "#ff8b16" : "#642216", [-2.8+.9*i,1.16,9.72], [.66,.53,.74]);
  }
}

export function kilnGeometry(winter: boolean, detailed: boolean) {
  const body = new Miniature(), fire = new Miniature();
  dome(body, winter, detailed);
  fire.round("#8b2114", 0, 0, 12.85, 13, 2.2, 2.15);
  fire.round("#ff6722", 0, 0, 13, 13.07, 1.45, 1.6);
  firebox(body, fire, detailed);
  if (detailed) {
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(0,1,0), .04);
    for (const x of [-9, -7.3]) {
      body.box("#79361e", [x,.67,5.4], [1.5,1.36,5.46], tilt);
      body.box("#edac60", [x,.73,8.16], [1.28,1.16,.19]);
    }
    body.box("#a05125", [-8.26,2,5.6], [1.36,1.26,5.36]);
    body.box("#f5bd72", [-8.26,2,8.31], [1.21,1,.19]);
  }
  return { body: body.geometry(), fire: fire.geometry() };
}
