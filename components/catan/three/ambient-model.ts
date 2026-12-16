import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Point = [number, number, number];
export const sides = [-1, 1] as const;
// Keep small feet anchored to the ground even without a shadow map.
export function contactPatch(length: number, width: number, winter: boolean) {
  const geometry = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const colors = new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 4).fill(1), 4);
  for (let i = 1; i < colors.count; i++) colors.setW(i, 0);
  geometry.setAttribute("color", colors);
  const material = new THREE.MeshBasicMaterial({ color: winter ? 0x213f65 : 0x24172a, transparent: true, vertexColors: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = .09;
  mesh.scale.set(length, 1, width);
  return mesh;
}

const up = new THREE.Vector3(0, 1, 0);
const orbs = [new THREE.IcosahedronGeometry(1, 0), new THREE.IcosahedronGeometry(1, 1)];

// Models face along +X. Each independently moving joint has a single mesh,
// including the painted details, so a walk cycle only updates transforms.
class Part extends THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
  private shapes: THREE.BufferGeometry[] = [];

  constructor(material: THREE.MeshStandardMaterial, private detailed: boolean) {
    super(new THREE.BufferGeometry(), material);
    this.castShadow = true;
    this.receiveShadow = true;
  }

  private paint(shape: THREE.BufferGeometry, tint: number, center: Point) {
    const color = new THREE.Color(tint);
    const geometry = shape.index ? shape.toNonIndexed() : shape;
    const count = geometry.attributes.position.count;
    const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; ++i) colors.setXYZ(i, color.r, color.g, color.b);
    geometry.setAttribute("color", colors);
    geometry.translate(...center);
    this.shapes.push(geometry);
  }

  oval(tint: number, center: Point, radius: Point, pitch = 0, roll = 0, yaw = 0) {
    const round = this.detailed && Math.max(...radius) > 1;
    const shape = new THREE.BufferGeometry().copy(orbs[round ? 1 : 0]);
    this.paint(shape.scale(...radius).rotateX(roll).rotateZ(pitch).rotateY(yaw), tint, center);
  }

  block(tint: number, center: Point, dimensions: Point, pitch = 0) {
    this.paint(new THREE.BoxGeometry(...dimensions).rotateZ(pitch), tint, center);
  }

  taper(tint: number, from: Point, to: Point, base: number, tip = base) {
    const start = new THREE.Vector3(...from);
    const direction = new THREE.Vector3(...to).sub(start);
    const shape = new THREE.CylinderGeometry(tip, base, direction.length(), this.detailed ? 7 : 4);
    const center = start.addScaledVector(direction, .5);
    shape.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction.normalize()));
    this.paint(shape, tint, center.toArray());
  }

  // A thin solid sail or pennant, visible from both sides of the boat.
  fabric(tint: number, corners: [number, number][], z = 0) {
    const shape = new THREE.Shape(corners.map(([x, y]) => new THREE.Vector2(x, y)));
    this.paint(new THREE.ExtrudeGeometry(shape, { depth: .18, bevelEnabled: false }), tint, [0, 0, z - .09]);
  }

  finish() {
    this.geometry = mergeGeometries(this.shapes);
    this.shapes = [];
  }
}

export class Miniature {
  readonly root = new THREE.Group();
  readonly material: THREE.MeshStandardMaterial;
  readonly parts: Part[] = [];
  readonly motions: ((seconds: number, progress: number) => void)[] = [];

  constructor(readonly detailed: boolean) {
    this.material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: !detailed, roughness: .91 });
  }

  part(parent: THREE.Object3D = this.root, position: Point = [0, 0, 0]) {
    const part = new Part(this.material, this.detailed);
    part.position.set(...position);
    parent.add(part);
    this.parts.push(part);
    return part;
  }

  finish() {
    for (const part of this.parts) part.finish();
    return this;
  }

  pose(seconds: number, progress: number) {
    for (const move of this.motions) move(seconds, progress);
  }
}
