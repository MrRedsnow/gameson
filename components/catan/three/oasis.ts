import * as THREE from "three";
import { Miniature, type Outline, type Point } from "./pieces-model";
import { glowDiscs } from "./time-scenery";

export type OasisSite = { x: number; z: number; side: number };
const turn = Math.PI * 2;
const waterline = .69;

function spring(land: Miniature, water: Miniature, winter: boolean, detailed: boolean) {
  const segments = detailed ? 28 : 16;
  const bank = (i: number, scale: number, y: number): Point => {
    const a = turn * i / segments;
    const r = scale * (1 + .098 * Math.sin(3 * a + .26) + .045 * Math.cos(5 * a - .94));
    return [Math.cos(a) * r * 10.4, y, (Math.sin(a) * 6.92 - Math.cos(a) * 1.72) * r];
  };
  const edge = (i: number) => bank(i, 1.08, .97 + .13 * Math.sin(i * 2));
  // Shallow turquoise shelves surround the darker central pool.
  const shelves = [[.44, 0x007eb9], [.64, 0x0596b7], [.78, 0x0dcacc],
    [.9, 0x39e9d8], [.97, 0x91ffef], [1, 0x199faf]];
  for (let j = 0; j < segments; j++) {
    let inner = 0;
    for (const [radius, color] of shelves) {
      water.face(color, bank(j, radius, waterline), bank(j+1, radius, waterline),
        bank(j+1, inner, waterline), bank(j, inner, waterline));
      inner = radius;
    }
    const sand = winter ? "#dfedfd" : ["#e6b770", "#feb862", "#f6c171"][j % 3];
    land.face("#885427", bank(j, 1, .62), bank(j+1, 1, .62), edge(j+1), edge(j));
    land.face(sand, edge(j), edge(j+1), bank(j+1, 1.28, -.35), bank(j, 1.28, -.35));
  }
  if (winter) {
    for (const [x,z,r] of [[-5.3,-1.7,1.3], [-5.28,-.43,.44], [4.4,2.1,1.27], [5.72,1.19,.67], [-3.4,4.04,.92]]) {
      const shape: Outline = Array.from({ length: 5 }, (_, i) => [Math.cos(i*turn/5)*r, Math.sin(i*turn/5)*r*.69]);
      water.prism("#80cfe2", shape, .67, .94, 1, x, z);
      water.prism("#dcf9ff", shape, .94, 1.02, .92, x, z);
    }
  }
}

function shore(land: Miniature, winter: boolean, detailed: boolean) {
  const stones = [
    [-8.3,5.5,2.1,2.3], [-6.4,6.6,1.1,1.37], [-11.3,.46,1.5,2.15], [-10,-2.1,2.32,2.9],
    [8.93,2.7,1.2,1.45], [7.81,4.14,1.6,2.15], [6.06,5.31,1,1.28], [5,-7.5,2.2,2.3],
    [2.5,-7.42,1.4,1.9], [-1,-6.8,1.24,2.35], [-2.2,7.3,.94,1.17],
  ];
  for (const [x,z,r,h] of stones) {
    if (!detailed && r < 1.4) continue;
    const color = ["#98593c", "#a57142", "#db8e50", "#b76531"][Math.floor(h*5) % 4];
    land.round(color, x, z, -.38, h*.46, r*.87, r, 6);
    land.round(color, x, z, h*.46, h, r, r*.59, 6);
    if (winter) land.round("#daefff", x, z, h*.93, h+.34, r*.67, r*.42, 6);
  }
  const reeds = [[8.81,-4.88,4.8], [-9.87,3.8,3.7], [-4.8,-6.4,3.1], [-6.8,6.7,2.4], [8.75,4.7,3.75], [6.78,5.31,2.21]];
  for (const [x,z,r] of reeds) {
    for (let i = 0; i < (detailed ? 11 : 5); i++) {
      const a = i * 2.4, reach = r * (.25 + .41 * Math.abs(Math.cos(i)));
      const leaf = (d: number, y: number, w = 0): Point =>
        [x + Math.cos(a)*d - Math.sin(a)*w, y, z + Math.sin(a)*d + Math.cos(a)*w];
      land.face(i % 2 ? "#9cbe38" : "#60a537", leaf(0,.31), leaf(reach*.3,r*.48,.6),
        leaf(reach,r*(.66+.48*Math.sin(a))), leaf(reach*.3,r*.48,-.6));
    }
  }
}

// Only the fronds pivot in the breeze. The trunk stays rooted in the sand.
function palm(land: Miniature, crown: Miniature, winter: boolean, detailed: boolean) {
  const stem = (t: number): Point => [-6.84 + 5.33*t - .92*Math.sin(Math.PI*t), t*13.95 - .1, -5.74 + 1.24*t];
  const rings = detailed ? 11 : 7;
  for (let i = 0; i < rings; i++) {
    const a = stem(i/rings), b = stem((i+1)/rings), r = 1.38 - .64*i/rings;
    land.round(i % 2 ? "#b16b31" : "#99502c", (a[0]+b[0])/2, (a[2]+b[2])/2, a[1]-.12, b[1]+.14, r*.85, r, 8);
    if (detailed) land.round("#dc8b3c", b[0], b[2], b[1]-.25, b[1]+.12, r*.95, r*1.05, 8);
  }
  const tip = stem(1);
  for (const [x,z] of [[-.85,.6], [.7,.76], [.1,1.52]]) {
    land.round("#88411c", tip[0]+x, tip[2]+z, 11.82, 13.71, .87, .7, 7);
  }
  const count = detailed ? 10 : 8, steps = detailed ? 6 : 4;
  for (let i = 0; i < count; i++) {
    const angle = i * turn / count + .25, long = i % 2 === 0;
    const leaves = long ? ["#238056", "#38b34f", "#209755"] : ["#84c942", "#4bbe46", "#59b946"];
    const leaf = (t: number, side: number, lift = 0): Point => {
      const reach = (long ? 9.68 : 7.8) * t;
      const across = side * 1.85 * Math.sin(Math.PI*t) ** .65 + 1.52*t*t;
      const y = Math.sin(t*Math.PI)*(long ? 1.95 : 3.04) - (long ? 4 : -.38)*t**3 + lift - .72*Math.abs(side);
      return [Math.cos(angle)*reach - Math.sin(angle)*across, y, Math.sin(angle)*reach + Math.cos(angle)*across];
    };
    const snowy = winter && i % 3 === 0;
    for (let k = 0; k < steps; k++) {
      const u = k/steps, v = (k+1)/steps;
      for (const s of [-1, 1]) {
        const color = snowy && k < 4 && s < 0 ? "#cbebff" : leaves[(k + (s < 0 ? 1 : 0) + i) % 3];
        crown.face(color, leaf(u,0), leaf(v,0), leaf(v,s), leaf(u,s*(k === 2 || k === 4 ? .36 : .97)));
      }
      if (detailed) crown.beam(snowy ? "#d7f0ff" : "#abd94d", leaf(u,0,.03), leaf(v,0,.03), winter ? .32 : .135);
    }
  }
  return tip;
}

function moonlight(detailed: boolean) {
  const model = new Miniature();
  const streaks = [
    [-1.6,-4,1.2], [-1,-3.3,2.5], [-1.42,-2.46,3.3], [-.65,-1.96,2.6], [-.44,-1.25,4.1],
    [-1.46,-.55,2], [-.3,.27,2.85], [-1,1.34,1.26], [-.56,2,1.83], [2.6,3.5,1.14],
    [-5,.78,1.2], [4.4,-1.6,.8], [5.75,-2.7,1.1],
  ];
  const y = waterline + .09;
  for (const [x,z,w] of streaks) {
    model.face(z < 0 ? "#f2ffff" : "#8efaff", [x-w*.5,y,z], [x+.25,y,z+.21], [x+w*.5,y,z], [x-.2,y,z-.21]);
  }
  if (detailed) {
    for (const [x,z] of [[-5,1.7], [3.3,-2.45], [-1.63,-1.4], [4.1,2.54]]) {
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        const star = (d: number, w: number): Point => {
          const height = Math.sin(a)*d - Math.cos(a)*w;
          return [x + Math.cos(a)*d + Math.sin(a)*w, 1.2 + .6*height, z - .8*height];
        };
        model.face("#f7ffff", star(.78,0), star(.15,.16), [x,1.2,z], star(.15,-.16));
      }
    }
  }
  return model.geometry();
}

export function makeOasis(site: OasisSite, winter: boolean, detailed: boolean) {
  const group = new THREE.Group();
  group.name = "desert-oasis";
  group.position.set(site.x, 0, site.z);
  group.scale.x = -site.side;
  const land = new Miniature(), water = new Miniature(), crown = new Miniature();
  spring(land, water, winter, detailed);
  shore(land, winter, detailed);
  const tip = palm(land, crown, winter, detailed);
  const surface = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const solid = new THREE.Mesh(land.geometry(), surface);
  const fronds = new THREE.Mesh(crown.geometry(), surface);
  fronds.position.set(...tip);
  solid.castShadow = solid.receiveShadow = fronds.castShadow = fronds.receiveShadow = detailed;
  const luminous = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, vertexColors: true });
  const reflection = new THREE.Mesh(moonlight(detailed), luminous);
  // One short-range cool source per board, independent of the amber lantern map.
  const light = new THREE.PointLight(0x24f7ff, 830, 31);
  light.position.set(.9, 6.8, 1.24);
  group.add(solid, fronds, new THREE.Mesh(water.geometry(), luminous), reflection, light,
    glowDiscs([{ point: [-1, 1.12, -.75], color: 0x42dcff, radius: 14.5 }], true));

  const ripples: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];
  if (detailed && !winter) {
    const arc = new THREE.RingGeometry(1, 1.05, 27, 1, .37, turn*.63).rotateX(-Math.PI/2);
    for (let i = 0; i < 3; i++) {
      const ripple = new THREE.Mesh(arc, new THREE.MeshBasicMaterial({
        color: 0xd9ffff, transparent: true, side: THREE.DoubleSide, depthWrite: false,
      }));
      ripple.position.set(1, waterline+.12, .14);
      group.add(ripple);
      ripples.push(ripple);
    }
  }
  function update(seconds: number, movingWater = true) {
    const breeze = seconds * .81;
    const time = movingWater && !winter ? seconds : 0;
    light.intensity = 830 + Math.sin(breeze)*68;
    fronds.rotation.z = Math.sin(breeze*1.3)*.039;
    reflection.position.x = Math.sin(time*1.62)*.27;
    reflection.scale.z = 1 + Math.sin(time*1.78)*.07;
    ripples.forEach((ripple, i) => {
      const phase = (time*.21 + i/3 + .21) % 1;
      ripple.scale.set(phase*6+.14, 1, phase*4+.09);
      ripple.material.opacity = Math.sin(phase*Math.PI)*.84;
    });
  }
  update(0);
  return { group, update };
}
