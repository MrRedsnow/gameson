import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Matrix4, Quaternion, Vector3, type ColorRepresentation, type Vector3Tuple } from "three";

export type Point = Vector3Tuple;
export type Outline = [number, number][];
const cube = new BoxGeometry().toNonIndexed().getAttribute("position");
const along = new Vector3(1, 0, 0);

/** Bake the painted facets of a movable piece into a single draw call. */
export class Miniature {
  private positions: number[] = [];
  private colors: number[] = [];
  private color = new Color();
  private frame = new Matrix4();
  private point = new Vector3();

  get vertexCount() { return this.positions.length / 3; }

  // A single mesh can also contain a collection of fixed, differently oriented parts.
  setFrame(x = 0, y = 0, z = 0, yaw = 0, scale: Point = [1, 1, 1]) {
    this.frame.makeRotationY(yaw).scale(this.point.fromArray(scale)).setPosition(x, y, z);
  }

  world(point: Point): Point {
    return this.point.fromArray(point).applyMatrix4(this.frame).toArray();
  }

  private vertex(point: Vector3) {
    const { x, y, z } = point.applyMatrix4(this.frame);
    this.positions.push(x, y, z);
    this.colors.push(this.color.r, this.color.g, this.color.b);
  }

  face(color: ColorRepresentation, a: Point, b: Point, c: Point, d?: Point) {
    this.color.set(color);
    for (const point of d ? [a, b, c, a, c, d] : [a, b, c]) this.vertex(this.point.fromArray(point));
  }

  cloth(color: ColorRepresentation, a: Point, b: Point, c: Point, d?: Point) {
    this.face(color, a, b, c, d);
    this.face(color, c, b, a);
    if (d) this.face(color, d, c, a);
  }

  box(color: ColorRepresentation, center: Point, size: Point, rotation = new Quaternion()) {
    this.color.set(color);
    const transform = new Matrix4().compose(new Vector3(...center), rotation, new Vector3(...size));
    for (let i = 0; i < cube.count; i++) this.vertex(this.point.fromBufferAttribute(cube, i).applyMatrix4(transform));
  }

  beam(color: ColorRepresentation, a: Point, b: Point, thickness: number, width = thickness) {
    const delta = new Vector3(...b).sub(new Vector3(...a));
    const midpoint = new Vector3(...a).lerp(new Vector3(...b), .5);
    const length = delta.length();
    this.box(color, midpoint.toArray(), [length, thickness, width], new Quaternion().setFromUnitVectors(along, delta.normalize()));
  }

  // Convex outline in clockwise plan view. The optional taper scales the upper rim.
  prism(color: ColorRepresentation, outline: Outline, bottom: number, top: number, taper = 1, x = 0, z = 0) {
    const base = outline.map(([u, v]): Point => [x + u, bottom, z + v]);
    const rim = outline.map(([u, v]): Point => [x + u * taper, top, z + v * taper]);
    for (let i = 0; i < outline.length; i++) {
      const next = (i + 1) % outline.length;
      this.face(color, base[i], rim[i], rim[next], base[next]);
      if (i > 0 && next !== 0) this.face(color, rim[0], rim[next], rim[i]);
    }
  }

  round(color: ColorRepresentation, x: number, z: number, bottom: number, top: number, radius: number, upper = radius, sides = 8) {
    const ring: Outline = Array.from({ length: sides }, (_, i) => {
      const angle = i * Math.PI * 2 / sides;
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
    this.prism(color, ring, bottom, top, upper / radius, x, z);
  }

  geometry() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}
