import { BufferGeometry, Color, Float32BufferAttribute } from "three";

export type Point = [x: number, height: number, z: number];
export type Palette = number | readonly number[];
export const turn = 2 * Math.PI;

export function ring(x: number, y: number, z: number, radius: number, sides: number, angle = 0, depth = radius): Point[] {
  return Array.from({ length: sides }, (_, i) => {
    const a = i * turn / sides + angle;
    return [x + Math.cos(a) * radius, y, z + Math.sin(a) * depth];
  });
}

/** Batch the static scenery of the entire island. Each face can have its own
 * pigment and a gradient from the shaded base to the sunlit tips. */
export class Scenery {
  private positions: number[] = [];
  private pigments: number[] = [];
  private colors = new Map<number, Color>();
  x = 0;
  z = 0;

  get vertexCount() { return this.positions.length / 3; }

  face(a: Point, b: Point, c: Point, pigment: number, sa = 1, sb = sa, sc = sb) {
    let color = this.colors.get(pigment);
    if (!color) {
      color = new Color(pigment);
      this.colors.set(pigment, color);
    }
    const { r, g, b: blue } = color;
    this.positions.push(a[0] + this.x, a[1], a[2] + this.z, b[0] + this.x, b[1], b[2] + this.z, c[0] + this.x, c[1], c[2] + this.z);
    this.pigments.push(r * sa, g * sa, blue * sa, r * sb, g * sb, blue * sb, r * sc, g * sc, blue * sc);
  }

  strip(lower: Point[], upper: Point[], palette: Palette, base = 1, top = 1) {
    for (let i = 0; i < lower.length; i++) {
      const j = (i + 1) % lower.length;
      const color = typeof palette === "number" ? palette : palette[i % palette.length];
      this.face(lower[i], upper[i], upper[j], color, base, top, top);
      this.face(lower[i], upper[j], lower[j], color, base, top, base);
    }
  }

  fan(base: Point[], tip: Point, palette: Palette, bottom = 1, top = 1) {
    for (let i = 0; i < base.length; i++) {
      const color = typeof palette === "number" ? palette : palette[i % palette.length];
      this.face(base[i], tip, base[(i + 1) % base.length], color, bottom, top, bottom);
    }
  }

  /** Beams, fence rails and hand-cut bricks use the same local axes. */
  beam(x: number, y: number, z: number, width: number, height: number, length: number, angle: number, color: number, bevel = 0) {
    const cs = Math.cos(angle), sn = Math.sin(angle);
    const rim = (h: number, inset: number): Point[] => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => {
      const l = u * (width * .5 - inset), d = v * (length * .5 - inset);
      return [x + l * cs - d * sn, y + h, z + l * sn + d * cs];
    });
    const shoulder = rim(height - bevel, 0), top = bevel ? rim(height, bevel) : shoulder;
    this.strip(rim(0, 0), shoulder, color, .59, 1);
    if (bevel) this.strip(shoulder, top, color, 1, 1.18);
    this.face(top[0], top[2], top[1], color);
    this.face(top[0], top[3], top[2], color);
  }

  finish() {
    const geometry = new BufferGeometry();
    const points = new Float32BufferAttribute(this.positions, 3);
    geometry.setAttribute("position", points);
    geometry.setAttribute("color", new Float32BufferAttribute(this.pigments, 3));
    geometry.computeVertexNormals();
    return { geometry, points };
  }
}
