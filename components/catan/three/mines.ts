import * as THREE from "three";
import { ambientRandom } from "@/lib/catan-ambient";
import { cartGeometry } from "./mine-cart";
import { Miniature, type Point } from "./pieces-model";
import { glowDiscs, type LanternLight } from "./time-scenery";

export type MineSite = { x: number; z: number; side: number };
const wood = "#a45626", endGrain = "#df9645", iron = "#302533", brass = "#edaf4c";
const radius = 22.3, heading = .385;
const length = radius * (Math.PI / 2 - heading);
const height = 8.15, grade = (height - 1.65) / length;

// Distance along the curved incline in plan view. The rails run straight
// inside the mountain, meeting the bend tangentially at the entrance.
function track({ x, z, side }: MineSite, d: number) {
  const angle = heading + Math.max(0, d) / radius;
  const tunnel = Math.min(0, d);
  return {
    x: x + side * (-28 + radius * (Math.cos(heading) - Math.cos(angle)) + tunnel * Math.sin(heading)),
    y: height - d * grade,
    z: z + 13 + radius * (Math.sin(angle) - Math.sin(heading)) + tunnel * Math.cos(heading),
    yaw: side * angle,
  };
}

// A hollow collar reaches back into the granite. The floor, two side walls,
// cut stone ceiling and dark end of the drift surround the upper track.
function portal(model: Miniature, fittings: Miniature, winter: boolean, detailed: boolean) {
  const rock = ["#495571", "#7884a2", "#536580", "#899aba", "#606f94"];
  const inner: Point[] = [[-4.9,7,0],[-4.9,17.4,0],[-3.4,20,0],[3.4,20,0],[4.9,17.4,0],[4.9,7,0]];
  const outer: Point[] = [[-10.1,0,1.8],[-9.2,13.6,.6],[-6.3,22.8,-1],[5,23.8,-1],[9,15,0],[10,0,2]];
  const back: Point[] = [[-9,0,-13],[-8,16,-14],[-4,27,-12],[4,25,-14],[10,14,-13],[11,0,-13]];
  const end = inner.map(([x, y]): Point => [x, y + 2.2, -8.7]);
  for (let i = 0; i < inner.length; i++) {
    const j = (i + 1) % inner.length;
    model.face(i === 5 ? "#352833" : "#1c1725", inner[i], inner[j], end[j], end[i]);
    if (i > 0 && j) model.face("#0c0b16", end[0], end[i], end[j]);
    model.face(rock[i % 5], inner[i], outer[i], inner[j]);
    model.face(rock[(i + 2) % 5], inner[j], outer[i], outer[j]);
    if (j) {
      model.face(rock[(i + 3) % 5], outer[i], back[i], outer[j]);
      model.face(winter && i === 2 ? "#daeaff" : rock[i], outer[j], back[i], back[j]);
    }
  }
  for (const sign of [-1, 1]) {
    const x = sign * 5.55;
    model.box(wood, [x, 13.35, .48], [1.85, 13.6, 2]);
    model.beam(endGrain, [x, 16.5, 1.48], [sign * 2.5, 20, 1.48], 1.24);
    model.box(iron, [x, 8.15, .55], [2, 1.5, 2.18]);
    if (detailed) {
      model.box("#532a1d", [x * .83, 14, -4.1], [.68, 11.6, .76]);
      model.box(brass, [x, 8.12, 1.68], [.6,.6,.26]);
      model.box(iron, [x, 20.45, .56], [1.35, 2.34, 2.54]);
    }
  }
  model.box(endGrain, [0,20.55,.56], [14.2,2.1,2.4]);
  if (winter) model.box("#ebf7ff", [0,21.82,.58], [14.5,.58,2.5]);
  // The pithead sign carries a tiny crossed pick and hammer.
  model.box(iron, [0,21.4,1.87], [6.8,5.1,.68]);
  fittings.beam(endGrain, [-1.6,19.5,2.29], [1.45,22.63,2.29], .53);
  fittings.beam(brass, [.36,23.52,2.29], [2.41,21.68,2.29], .99);
  fittings.beam("#fff3c1", [1.68,19.46,2.46], [-1.48,22.75,2.46], .53);
  fittings.beam("#d4e5ef", [-2.7,21.54,2.46], [-1.42,22.86,2.46], .66);
  fittings.beam("#d4e5ef", [-1.42,22.86,2.46], [.1,23.52,2.46], .66);
}

function railway(model: Miniature, site: MineSite, detailed: boolean) {
  function frame(d: number) {
    const p = track(site, d);
    model.setFrame(p.x, p.y, p.z, p.yaw);
  }
  // Sample both running surfaces from the same centerline as the axles.
  const steps = detailed ? 18 : 10;
  for (const x of [-2.05, 2.05]) {
    const section = (d: number) => {
      frame(d);
      return [[-.45,0],[.45,0],[.45,-.66],[-.45,-.66]].map(([u, v]) => model.world([x + u,v,0]));
    };
    let prev = section(-8.6);
    for (let i = 0; i <= steps; i++) {
      const current = section(length * i / steps);
      model.setFrame();
      for (let j = 0; j < 4; j++) {
        const k = (j + 1) % 4;
        const steel = i ? "#d4e1ea" : "#5c5a6c";
        model.face(j ? "#454052" : steel, prev[j], current[j], current[k], prev[k]);
      }
      prev = current;
    }
  }
  const pitch = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0), Math.atan(grade));
  const ties = detailed ? 10 : 8;
  for (let i = 0; i <= ties; i++) {
    frame(length * i / ties);
    model.box(i % 2 ? wood : "#bd7137", [0,-.96,0], [7.6,.72,1.47], pitch);
  }
  for (const x of [-2.35, 2.35]) {
    let last: Point | undefined;
    for (let i = 0; i < 5; i++) {
      const d = length * i / 5;
      const h = track(site, d).y;
      frame(d);
      model.box(wood, [x,-h/2,0], [1.18,h,1.25]);
      const low = model.world([x, .36-h, 0]);
      const high = model.world([x,-1.2,0]);
      model.setFrame();
      if (last) model.beam("#874123", last, low, .87);
      last = high;
    }
  }
  frame(length);
  for (const x of [-2.65, 2.65]) model.box(iron, [x,.25,0], [1,3.8,1]);
  model.box(endGrain, [0,1.57,0], [7.2,1.14,1.14]);
}

export function makeMines(sites: MineSite[], winter: boolean, detailed: boolean) {
  const group = new THREE.Group();
  const lights: LanternLight[] = [];
  if (!sites.length) return { group, lights, update() {}, setNight() {} };
  const model = new Miniature(), bulbs = new Miniature();
  function lamp(point: Point) {
    const [x,y,z] = point;
    lights.push({ kind: "mine", point });
    bulbs.round("#ffc04d", x,z, y-1.47,y-1.1, 1.16,1.34,6);
    bulbs.round("#fff2ac", x,z, y-1.1,y+1.1, 1.08,1.29,6);
    bulbs.round("#563338", x,z, y+1.1,y+2, 1.62,.35,6);
    if (winter) bulbs.round("#f0f9ff", x,z, y+1.49,y+2.18, 1.14,.28,6);
  }
  for (const site of sites) {
    const entry = track(site, 0);
    model.setFrame(entry.x, 0, entry.z, entry.yaw);
    bulbs.setFrame(entry.x, 0, entry.z, entry.yaw);
    portal(model, bulbs, winter, detailed);
    bulbs.setFrame();
    for (const x of [-5.55,5.55]) {
      model.box(iron, [x,11.1,2.18], [.72,.62,2.5]);
      lamp(model.world([x,12.87,3.17]));
    }
    railway(model, site, detailed);
    for (const d of [10, 20.5]) {
      const p = track(site, d);
      model.setFrame(p.x, p.y, p.z, p.yaw);
      const x = -site.side * 4.42;
      model.box(wood, [x, (1.7 - p.y)/2, 0], [1, p.y + 1.7, 1]);
      model.box(iron, [x, 1.82, 0], [1.72,.51,1.72]);
      lamp(model.world([x,3.48,0]));
    }
  }

  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const works = new THREE.Mesh(model.geometry(), material);
  works.name = "mine-works";
  works.castShadow = works.receiveShadow = detailed;
  // Glass stays outside the overhead shadow pass so a lamp never occludes itself.
  const fixtures = new THREE.Mesh(bulbs.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  const halos = new THREE.Group();
  halos.name = "mine-lights";
  halos.add(glowDiscs(lights.map(({point}) => ({ point, radius: 9.5, color: 0xffaa31 })), true));
  const carts = new THREE.InstancedMesh(cartGeometry(detailed), material, sites.length);
  carts.name = "mine-carts";
  carts.castShadow = carts.receiveShadow = detailed;
  carts.frustumCulled = false;
  group.add(works, fixtures, halos, carts);

  const pose = new THREE.Object3D(), shade = new THREE.Color();
  const trips = sites.map(site => {
    const random = ambientRandom("mine/" + site.x + "/" + site.z);
    return { site, period: 9 + random() * 3, offset: .19 + random() * .24 + (random() < .5 ? 0 : .4) };
  });
  function update(seconds: number) {
    trips.forEach(({site, period, offset}, i) => {
      // Coast out of the mine, brake at the buffer, then haul back uphill.
      const phase = (seconds / period + offset) % 1;
      const travel = phase < .5 ? THREE.MathUtils.smoothstep(phase, .06, .43)
        : 1 - THREE.MathUtils.smoothstep(phase, .53, .97);
      const d = -4.15 + (length - .85) * travel;
      const p = track(site, d);
      pose.position.set(p.x, p.y, p.z);
      pose.rotation.set(Math.atan(grade), p.yaw, 0, "YXZ");
      pose.updateMatrix();
      carts.setMatrixAt(i, pose.matrix);
      carts.setColorAt(i, shade.setScalar(.12 + .88 * THREE.MathUtils.smoothstep(d, -4, 3)));
    });
    carts.instanceMatrix.needsUpdate = true;
    if (carts.instanceColor) carts.instanceColor.needsUpdate = true;
  }
  function setNight(enabled: boolean) {
    halos.visible = enabled;
    fixtures.material.color.setScalar(enabled ? 1 : .46);
  }
  setNight(false);
  update(0);
  return { group, lights, update, setNight };
}
