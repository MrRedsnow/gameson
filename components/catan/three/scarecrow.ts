import { Quaternion, Vector3 } from "three";
import { Miniature, type Point } from "./pieces-model";

const straw = "#ffca45", honey = "#da8427", tip = "#ffe99c";
const berry = "#db3130", red = "#fe5933";

function coatGeometry(detailed: boolean) {
  const coat = new Miniature();
  const wood = "#98512c", cloth = "#279697", patch = "#63d2b7", seam = "#1a5268";
  const sides = detailed ? 10 : 6;
  coat.round(wood, 0, 0, 0, 13.4, .85, .58, detailed ? 7 : 5);
  if (detailed) coat.round("#533835", 0, 0, 1.33, 1.76, .92, .9, 7);
  coat.beam(wood, [-7.6,10.55,0], [7.98,12.37,2.35], .8);
  coat.prism(cloth, [[-3.4,-1.7],[3.4,-1.7],[3.68,1.3],[2.12,2.25],[-2.25,2.25],[-3.43,1.53]], 5.75, 12.43, .67);

  // The raised sleeve carries the swinging lantern. Keep the outer straw
  // stalks in both modes so the silhouettes match at a distance.
  for (const side of [-1, 1]) {
    const shoulder: Point = [side*1.6,11.38,.2];
    const wrist: Point = side < 0 ? [-6,10.1,.28] : [6.1,12,1.61];
    const [x,y,z] = wrist;
    coat.beam(side < 0 ? cloth : patch, shoulder, wrist, 2.52, 2.36);
    if (detailed) coat.beam(seam, [x-.42*side,y-.06,z], [x+.43*side,y+.06,z+.1], 2.65, 2.44);
    for (let i = 0; i < 5; i += detailed ? 1 : 2) {
      const hem = side * (.75 + i*.52), t = i - 2;
      coat.beam([tip,honey,straw][i%3], [hem*.65,7,0], [hem,4.26+Math.sin(i*3.42+side)*.54,1-.08*i], .44);
      coat.beam([straw,honey,tip,straw,tip][i], [x,y+.27*t,z+.16*Math.sin(i)],
        [x+side*(2.15+.34*Math.cos(i*3.4)),y+.59*t+.34*side,z+.68+.21*Math.cos(i)], .4);
    }
  }
  coat.box(wood, [0,7.96,2.14], [6,.8,.44]);
  coat.box(straw, [.18,7.97,2.4], [1.14,.9,.16]);
  if (detailed) {
    coat.box("#21546d", [0,9.24,2.05], [.45,5.67,.43]);
    coat.round("#784127", 0, 0, 7.53, 8.33, 2.54, 2.37, sides);
    for (const y of [9.18, 10.43]) coat.box(tip, [0,y,2.4], [.59,.59,.22]);
    const tilt = new Quaternion().setFromAxisAngle(new Vector3(0,0,1), .2);
    coat.box("#f5a332", [-1.85,6.65,2.27], [1.57,1.34,.27], tilt);
  }
  coat.round(berry, 0, .2, 11.9, 13.19, 2.69, 2.32, sides);
  coat.round(red, 0, .22, 12.9, 13.57, 2.48, 2.32, sides);
  coat.beam(berry, [-1.31,12.57,1.9], [-3.58,10.7,2.25], 1.46, .65);
  coat.beam(red, [-3.34,10.81,2.25], [-5.74,11.14,2.3], 1.42, .65);
  if (detailed) coat.beam("#ffe799", [-4.91,10.37,2.71], [-4.72,11.63,2.69], .31);
  return coat.geometry();
}

function headGeometry(winter: boolean, detailed: boolean) {
  const head = new Miniature();
  const shade = "#382334", sides = detailed ? 12 : 8;
  head.box("#ffcf85", [0,0,0], [5.18,4.84,3.8]);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i += detailed ? 1 : 3) {
      head.beam(i%2 ? straw : honey, [side*2.15,.84-i*.72,.33], [side*(3.46+.33*Math.sin(i*1.9)),.34-i*.74,.49], .53);
    }
    head.box(shade, [1.15*side,.44,1.96], [.82,1.07,.3]);
    head.beam(shade, [side*1.39,-.93,2.03], [side*.61,-1.36,2.03], .19);
    if (detailed) {
      head.box("#fff9cc", [1.15*side-.13,.68,2.14], [.28,.32,.11]);
      head.box("#f48048", [1.87*side,-.52,1.96], [.75,.41,.13]);
      head.beam(shade, [side*.77,-1.02,2.03], [side*.94,-1.51,2.03], .15);
    }
  }
  head.beam(shade, [-.65,-1.35,2.03], [.65,-1.35,2.03], .21);
  head.face("#ee5624", [-.52,-.65,2.06], [.56,-.63,2.06], [-.07,.2,2.26]);
  head.round(honey, 0, -.17, 1.83, 2.12, 4.54, 4.75, sides);
  head.round(straw, 0, -.17, 2.12, 2.44, 4.75, 3.18, sides);
  head.round("#efa526", 0, -.17, 2.38, 4.55, 3.15, 2.01, sides);
  head.round(berry, 0, -.17, 2.46, 3.27, 3.17, 2.79, sides);
  head.round(winter ? "#f3fcff" : tip, 0, -.17, 4.51, 4.8, 2.09, 1.73, sides);
  if (detailed) {
    for (let i = 0; i < 9; i++) {
      const a = i * 2 * Math.PI / 9;
      head.beam(i%2 ? "#ff9620" : "#ffe129", [-2.24,2.83,2.23], [-2.24+1.23*Math.cos(a),2.83+1.23*Math.sin(a),2.36], .45);
    }
    head.box("#793520", [-2.24,2.83,2.56], [.95,.96,.46]);
  }
  return head.geometry();
}

// The handle hangs from the local origin so the frame and glass swing together.
function lanternGeometry(detailed: boolean) {
  const lantern = new Miniature();
  const sides = detailed ? 8 : 5;
  for (const side of [-1, 1]) {
    lantern.beam("#533530", [0,0,0], [side*1.16,-.87,0], .22);
    lantern.beam("#533530", [side*1.16,-.8,0], [side*.86,-2.14,0], .23);
    lantern.beam("#6f482e", [side*1.31,-2.3,.32], [side*1.1,-5.43,.32], .28);
  }
  lantern.round("#492d2d", 0, 0, -2.67, -1.83, 1.64, .52, sides);
  lantern.round("#502b28", 0, 0, -5.83, -5.24, .88, 1.53, sides);
  if (detailed) {
    lantern.round(straw, 0, 0, -2.78, -2.54, 1.56, 1.67, sides);
    lantern.round("#cd7735", 0, 0, -5.36, -5.17, 1.51, 1.46, sides);
    lantern.box("#fffdd5", [0,-3.96,1.29], [1.37,1.93,.19]);
  }
  lantern.round("#ffb322", 0, 0, -5.24, -4.76, 1.05, 1.42, sides);
  lantern.round("#fff78e", 0, 0, -4.76, -2.71, 1.42, 1.14, sides);
  return lantern.geometry();
}

export function scarecrowGeometry(winter: boolean, detailed: boolean) {
  return { coat: coatGeometry(detailed), head: headGeometry(winter, detailed), lantern: lanternGeometry(detailed) };
}
