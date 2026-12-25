import * as THREE from "three";
import type { Board, CatanView } from "@/lib/catan";
import type { CatanBuildingStyle } from "@/lib/catan-rewards";
import { ambientHarborExclusions, ambientRandom, segmentDistance, type AmbientPoint } from "@/lib/catan-ambient";
import type { IslandTime } from "@/lib/catan-time-of-day";
import { flyer } from "./ambient-fauna";
import { Miniature as Animal } from "./ambient-model";
import { buildingScale, facade, towerWindow } from "./building-layout";
import { buildingYaw } from "./pieces";
import { designWindows } from "./pieces-designs";
import { Miniature, type Point } from "./pieces-model";

type Glow = { point: Point; radius: number; color: number };
type WindowLight = { kind: "window"; point: Point; direction: [number, number] };
export type LanternLight = { kind: "house" | "road" | "pasture" | "mine" | "kiln" | "harvest" | "token"; point: Point } | WindowLight;
type Motion = (seconds: number) => void;
type Preview = { id: number; kind: "city" | "settlement" } | null;

// Voyages run outside the convex envelope of the harbor exclusions. Stay
// inside it by sampling between their centers and retaining room for rocks.
// Reserve the full projection of the tower at the lowest camera angle.
function lighthouseSite(board: Board) {
  const ports = ambientHarborExclusions(board, "3d");
  let best: AmbientPoint | undefined;
  let score = -Infinity;
  for (let i = 0; i < ports.length; i++) for (let j = i + 1; j < ports.length; j++) {
    const a = ports[i].point, b = ports[j].point;
    const distance = Math.hypot(a.x - b.x, a.y - b.y);
    if (distance < 80 || distance > 280) continue;
    for (const fraction of [.5, .4, .6, .3, .7]) for (const offset of [0, 12, 24]) {
      const x = a.x + fraction * (b.x - a.x), y = a.y + fraction * (b.y - a.y);
      const scale = 1 + offset / (Math.hypot(x, y) || 1);
      const base = { x: x * scale, y: y * scale }, top = { x: base.x, y: base.y - 48 };
      if (board.hexes.some(hex => segmentDistance(hex, base, top) < 84)) continue;
      // Include tall masts just south of the rock, too.
      const mast = { x: base.x, y: base.y + 42 };
      const clearance = Math.min(...ports.map(port => segmentDistance(port.point, port.kind === "boat" ? mast : base, top)));
      if (clearance < 37) continue;
      // Prefer open water toward the sides, away from the top toolbar.
      const quality = clearance - Math.abs(base.y) * .1 - offset * .65;
      if (quality > score) { best = base; score = quality; }
    }
  }
  return best;
}

function lighthouse(group: THREE.Group, site: AmbientPoint, winter: boolean, detailed: boolean, night: boolean, glows: Glow[]) {
  const model = new Miniature();
  const iron = "#263245", red = "#db4938", ivory = "#fff1d2";
  const sides = detailed ? 12 : 8;
  model.round("#4a5467", 0, 0, -8, .4, 12, 9.5, 7);
  model.round(winter ? "#ebf6ff" : "#8a8690", 0, 0, .35, 1.8, 9.6, 8.2, 7);
  model.round(iron, 0, 0, 1.8, 3.2, 7.9, 7.2, sides);
  for (let i = 0; i < 3; i++) {
    model.round(i === 1 ? red : ivory, 0, 0, 3.2 + i * 7, 10.2 + i * 7, 7 - i * .8, 6.2 - i * .8, sides);
  }
  model.box(iron, [0, 6.5, 6.7], [3.1, 6.5, .8]);
  model.box(iron, [0, 20.5, 5], [2, 3, .6]);
  model.round(iron, 0, 0, 24.2, 26, 5, 7.4, sides);
  model.round("#c59252", 0, 0, 26, 26.65, 7.4, 7.4, sides);
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const x = Math.cos(angle), z = Math.sin(angle);
    model.round(iron, x * 4.1, z * 4.1, 26.6, 32, .39, .39, 4);
    if (detailed) {
      model.round(iron, x * 6.8, z * 6.8, 26.6, 28.7, .23, .23, 4);
      const next = angle + Math.PI / 3;
      model.beam(iron, [x * 6.8, 28.7, z * 6.8], [Math.cos(next) * 6.8, 28.7, Math.sin(next) * 6.8], .38);
    }
  }
  model.round(iron, 0, 0, 32, 32.7, 5.7, 5.7, sides);
  model.round(red, 0, 0, 32.7, 36.5, 5.7, .6, sides);
  model.round("#fcb63d", 0, 0, 36.5, 38, .62, .46, 6);
  if (!night) model.round("#87ccda", 0, 0, 26.6, 32, 4, 4, sides);
  const stack = new THREE.Mesh(model.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  stack.name = "lighthouse";
  stack.position.set(site.x, 0, site.y);
  group.add(stack);
  if (!night) return;

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(4, 4, 5.4, sides), new THREE.MeshBasicMaterial({ color: 0xfff0a3 }));
  lens.position.set(site.x, 29.3, site.y);
  group.add(lens);
  glows.push({ point: lens.position.toArray(), radius: 25, color: 0xffc15d });

  // A tapered shaft of light fades into the air and dims on the inland sweep.
  const shape = new THREE.CylinderGeometry(14, 2, 86, sides, 1, true);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(shape.attributes.position.count * 4), 4);
  for (let i = 0; i < colors.count; i++) colors.setXYZW(i, 1, .84, .45, .4 * (1 - shape.attributes.uv.getY(i)));
  shape.setAttribute("color", colors);
  shape.translate(0, 43, 0).rotateZ(-Math.PI / 2 - .17);
  const beam = new THREE.Mesh(shape, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  beam.name = "lighthouse-beam";
  beam.position.copy(lens.position);
  group.add(beam);
  const offshore = -Math.atan2(site.y, site.x);
  return (t: number) => {
    const angle = t * .46;
    beam.rotation.y = offshore + angle;
    beam.material.opacity = .58 + .36 * Math.cos(angle);
  };
}

// A short, soft shaft joins each pane to its pool of light below the eaves.
// Batch every window into one transparent draw, including city towers.
function windowBeams(windows: WindowLight[]) {
  const positions: number[] = [], uv: number[] = [];
  for (const { point: [x, y, z], direction: [dx, dz] } of windows) {
    for (const [s, t] of [[-1,0],[1,0],[1,1],[-1,0],[1,1],[-1,1]]) {
      const across = s * (1.7 + 5.2 * t);
      const reach = 14 * t;
      positions.push(x + dx * reach + dz * across, y * (1 - t), z + dz * reach - dx * across);
      uv.push(s, t);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      varying vec2 beam;
      void main() {
        beam = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 beam;
      void main() {
        float fade = (1. - smoothstep(.08, 1., abs(beam.x))) * pow(max(0., 1. - beam.y), 1.5);
        gl_FragColor = vec4(1., .59, .16, .51 * fade);
      }
    `,
  }));
  mesh.name = "window-beams";
  mesh.material.forceSinglePass = true;
  return mesh;
}

function lanterns(group: THREE.Group, board: Board, winter: boolean, glows: Glow[], sources: LanternLight[], preview: Preview, detailed: boolean, night: boolean, style: CatanBuildingStyle) {
  const model = new Miniature();
  const windows: WindowLight[] = [];
  function pane(center: Point, side = false) {
    const point = model.world(center);
    const angle = buildingYaw + (side ? Math.PI / 2 : 0);
    windows.push({ kind: "window", point, direction: [Math.sin(angle), Math.cos(angle)] });
    glows.push({ point, radius: 5.7, color: 0xe99330 });
  }
  for (const v of board.vertices) {
    const kind = preview?.id === v.id ? preview.kind : v.owner ? v.building : null;
    if (!kind) continue;
    model.setFrame(v.x, 0, v.y, buildingYaw, buildingScale[kind]);
    const x = kind === "city" ? 9.2 : 4.2, z = style === "market" ? 12.5 : 10.8;
    model.round("#34233a", x, z, .1, 5.5, .65, .42, 5);
    model.round("#82502b", x, z, 5, 5.7, .92, 1.33, 5);
    model.round("#ffeda3", x, z, 5.7, 8.7, 1.19, 1.46, 5);
    model.round(winter ? "#a33931" : "#593534", x, z, 8.7, 10, 1.85, .3, 5);
    const point = model.world([x, 7.2, z]);
    glows.push({ point, radius: night ? 8 : 10, color: 0xff9d2c });
    sources.push({ kind: "house", point });
    if (night) {
      if (style !== "classic") {
        for (const center of designWindows(style, kind === "city")) pane(center);
        continue;
      }
      const { front, flank } = facade(kind);
      for (const side of [-1, 1]) {
        pane(front(side));
        if (detailed) pane(flank(side), true);
      }
      if (kind === "city") pane(towerWindow);
    }
  }
  if (windows.length) {
    sources.push(...windows);
    group.add(windowBeams(windows));
  }
  if (!model.vertexCount) return;
  // Mounted lanterns follow the same depth priority as the painted houses.
  const mesh = new THREE.Mesh(model.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false }));
  mesh.name = "door-lanterns";
  mesh.renderOrder = 4;
  group.add(mesh);
}

const lensHeight = 8.5;

function outdoorLanterns(group: THREE.Group, game: CatanView, winter: boolean, detailed: boolean, sources: LanternLight[]) {
  const { board } = game;
  const glows: Glow[] = [];
  function place(kind: "road" | "pasture", x: number, z: number) {
    const point: Point = [x, kind === "road" ? lensHeight : 10, z];
    sources.push({ kind, point });
    glows.push({ point, radius: kind === "road" ? 11 : 14, color: 0xffb13b });
  }
  // A matched pair on the perpendicular bisector, outside the 3.75-unit
  // half-width. The bases extend into the water on exposed coastal roads.
  for (const edge of board.edges) {
    if (!edge.owner) continue;
    const a = board.vertices[edge.a], b = board.vertices[edge.b];
    const dx = b.x - a.x, dz = b.y - a.y;
    const offset = 6.6 / Math.hypot(dx, dz);
    for (const side of [-1, 1]) {
      place("road", a.x + dx / 2 - side * dz * offset, a.y + dz / 2 + side * dx * offset);
    }
  }
  // Draw a stable subset per island. Between the two grazing lanes, just
  // behind the number, leave the fence and the sheepdog's front path clear.
  const random = ambientRandom(game.id + ":pasture-lanterns");
  const pastures = board.hexes.filter(hex => hex.resource === "wool")
    .map(hex => ({ hex, order: random() })).sort((a, b) => a.order - b.order);
  for (const { hex } of pastures.slice(0, Math.ceil(pastures.length / 2))) {
    const x = hex.x + (random() < .5 ? 1 : -1) * (4 + 2 * random());
    const z = hex.y - 27 - 3 * random();
    if (hex.id !== game.robberHex) place("pasture", x, z);
  }
  if (!glows.length) return;
  const model = new Miniature();
  const iron = "#2c2432", brass = "#c87923";
  model.round(iron, 0, 0, -7, 1.15, 1.64, 1.38, 6);
  model.round("#664133", 0, 0, 1.15, 6.3, .84, .6, 6);
  model.round(brass, 0, 0, 6.3, 6.8, .9, 1.6, 6);
  model.round("#fff2ac", 0, 0, 6.8, 10.2, 1.36, 1.65, 6);
  if (detailed) {
    model.round(brass, 0, 0, 1.15, 1.65, 1.39, .87, 6);
    for (const side of [-1, 1]) model.box(iron, [1.46 * side, lensHeight, 0], [.28, 3.5, .28]);
  }
  model.round(winter ? "#aa2f35" : "#583240", 0, 0, 10.2, 11.8, 2.02, .38, 6);
  if (winter) model.round("#deefff", 0, 0, 10.94, 11.94, 1.44, .4, 6);
  if (detailed) model.round(brass, 0, 0, 11.8, 12.46, .43, .2, 5);
  const posts = new THREE.InstancedMesh(model.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true }), glows.length);
  posts.name = "outdoor-lanterns";
  posts.castShadow = true;
  const matrix = new THREE.Matrix4();
  glows.forEach(({ point: [x, y, z] }, i) => {
    const scale = y / lensHeight;
    posts.setMatrixAt(i, matrix.makeScale(scale, scale, scale).setPosition(x, 0, z));
  });
  // Keep the post and the halo depth-tested behind the buildings.
  group.add(posts, glowDiscs(glows, true));
}

// The tilted discs face the narrow range of camera elevations. Batch fixed
// outdoor halos separately so they don't need a new instance buffer per frame.
export function glowDiscs(glows: Glow[], depthTest: boolean) {
  const geometry = new THREE.RingGeometry(0, 1, 12, 5);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4), 4);
  for (let i = 0; i < colors.count; i++) {
    const r = Math.hypot(geometry.attributes.position.getX(i), geometry.attributes.position.getY(i));
    colors.setXYZW(i, 1, 1, 1, Math.pow(Math.max(0, 1 - r), 3));
  }
  geometry.setAttribute("color", colors);
  geometry.rotateX(-Math.PI / 4);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, vertexColors: true, depthTest, depthWrite: false,
  }), glows.length);
  mesh.name = depthTest ? "outdoor-halos" : "twilight-lights";
  const matrix = new THREE.Matrix4();
  glows.forEach(({ point, color, radius }, i) => {
    mesh.setColorAt(i, new THREE.Color(color));
    mesh.setMatrixAt(i, matrix.makeScale(radius, radius, radius).setPosition(...point));
  });
  return mesh;
}

function driftingLights(group: THREE.Group, glows: Glow[], board: Board, winter: boolean, detailed: boolean, night: boolean) {
  const fixed = glows.length;
  const random = ambientRandom("twilight");
  for (const field of board.hexes) {
    if (field.resource !== "wood" && field.resource !== "wool") continue;
    const fireflies = night && field.resource === "wood";
    const count = (detailed ? 3 : 1) + (fireflies ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1;
      glows.push({
        point: [field.x + side * (21 + random() * 6), field.resource === "wood" ? 22 : 8, field.y + random() * 22 - 11],
        radius: fireflies ? 10 : 5.5,
        color: fireflies ? (winter ? 0xffed91 : 0xf6ff67) : winter ? 0xb7dcff : 0xe7fc62,
      });
    }
  }
  if (!glows.length) return;
  const mesh = glowDiscs(glows, false);
  const matrix = new THREE.Matrix4();
  group.add(mesh);
  return (t: number) => {
    for (let i = fixed; i < glows.length; i++) {
      const { point: [x, y, z], radius } = glows[i];
      const phase = (i - fixed) * 3.73 + t;
      const s = radius * (.66 + .33 * Math.sin(phase * 2.2));
      mesh.setMatrixAt(i, matrix.makeScale(s, s, s).setPosition(x + 4 * Math.sin(phase), y + 3 * Math.sin(phase * 1.6), z + 4 * Math.cos(phase)));
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// The two bats share their tiny body and wing meshes. The membranes fan out
// from a wrist, with a scalloped trailing edge between the fingers.
function bats(group: THREE.Group, site: AmbientPoint) {
  const fur = "#231731";
  const body = new Miniature();
  body.box(fur, [-.6, 0, 0], [3.7, 1.7, 2.2]);
  body.round("#432547", 1.4, 0, -1, 1.4, 1, 1.4, 6);
  for (const side of [-1, 1]) {
    body.round(fur, 1.4, side * .9, 1.2, 2.8, .68, .06, 4);
    body.round("#ffbf51", 2.37, side * .55, .4, .94, .29, .23, 4);
  }
  const wing = new Miniature();
  const wrist: Point = [2.4, .4, 3.2];
  const edge: Point[] = [[1, 0, .8], [-2.4, 0, .8], [-1.4, .2, 2], [-3, -.35, 3.5],
    [-1.4, .25, 4.5], [-2.8, -.3, 5.9], [-.65, .25, 6.4], [0, -.45, 9.2]];
  for (let i = 1; i < edge.length; i++) wing.cloth(i % 2 ? "#362452" : "#50336a", wrist, edge[i - 1], edge[i]);
  wing.beam(fur, edge[0], wrist, .51);
  wing.beam(fur, wrist, edge[edge.length - 1], .36);
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  const torso = new THREE.Mesh(body.geometry(), material);
  const membrane = new THREE.Mesh(wing.geometry(), material);
  const pair = [torso, torso.clone()].map(bat => {
    const left = membrane.clone(), right = membrane.clone();
    left.scale.z = -1;
    bat.name = "coastal-bat";
    bat.add(left, right);
    group.add(bat);
    return { bat, left, right };
  });
  return (t: number) => {
    pair.forEach(({ bat, left, right }, i) => {
      const angle = .76 * t + i * 2.7;
      const beat = Math.sin(t * (17 + i * 1.7) + i);
      bat.position.set(site.x + 25 * Math.cos(angle), 30 + 4 * Math.sin(angle * 2) + .38 * beat, site.y + 15 * Math.sin(angle));
      bat.rotation.y = Math.atan2(-15 * Math.cos(angle), -25 * Math.sin(angle));
      bat.rotation.x = .27 * Math.cos(angle);
      left.rotation.x = .19 + .81 * beat;
      right.rotation.x = -left.rotation.x;
    });
  };
}

export function makeTimeScenery(game: CatanView, time: IslandTime, winter: boolean, detailed: boolean, preview: Preview = null, style: CatanBuildingStyle = "classic") {
  const group = new THREE.Group();
  const motions: Motion[] = [];
  const lights: LanternLight[] = [];
  if (time !== "noon") {
    const glows: Glow[] = [];
    const site = lighthouseSite(game.board);
    if (site) {
      const turn = lighthouse(group, site, winter, detailed, time === "night", glows);
      if (turn) motions.push(turn);
    }
    if (time === "morning") {
      const birds = new Animal(detailed);
      flyer(birds, "gull", true, winter);
      birds.finish();
      birds.root.name = "dawn-gulls";
      group.add(birds.root);
      const x = site?.x ?? 0, z = site?.y ?? Math.min(...game.board.vertices.map(v => v.y));
      motions.push(t => {
        const angle = .47 * t;
        birds.root.position.set(x + 41 * Math.cos(angle), 42 + 3 * Math.sin(angle * 2), z + 24 * Math.sin(angle));
        birds.root.rotation.y = Math.atan2(-24 * Math.cos(angle), -41 * Math.sin(angle));
        birds.pose(t, 0);
      });
    } else {
      if (site) motions.push(bats(group, site));
      lanterns(group, game.board, winter, glows, lights, preview, detailed, time === "night", style);
      if (time === "night") {
        outdoorLanterns(group, game, winter, detailed, lights);
        for (const hex of game.board.hexes) {
          if (hex.number) lights.push({ kind: "token", point: [hex.x, 0, hex.y] });
        }
      }
      const drift = driftingLights(group, glows, game.board, winter, detailed, time === "night");
      if (drift) motions.push(drift);
    }
  }
  function update(seconds: number) {
    for (const move of motions) move(seconds);
  }
  update(0);
  return { group, lights, update };
}
