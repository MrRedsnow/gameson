import { BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial, SRGBColorSpace } from "three";
import type { CatanView, Hex } from "@/lib/catan";
import { ambientRandom } from "@/lib/catan-ambient";
import { Scenery, ring, turn, type Point } from "./terrain-model";

export function groundVariant({ q, r }: Pick<Hex, "q" | "r">) {
  // Adjacent axial cells differ by ±1 or ±2, including across negative rows.
  return ((q - r) % 3 + 3) % 3;
}

function source(hex: Hex, winter: boolean) {
  return `/catan/ground/${winter ? "winter" : "classic"}-${hex.resource}-${groundVariant(hex)}.jpg`;
}

async function paintings(hexes: Hex[], winter: boolean) {
  const sources = [...new Set(hexes.map(h => source(h, winter)))];
  return new Map(await Promise.all(sources.map(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    return [src, image] as const;
  })));
}

const snow = [0xe8f1f3, 0xf8fcff, 0xc5d7e5, 0xe6eef5];
const granite = [0x818380, 0xb7b5a7, 0x757b80, 0xa2a28f, 0x959699];
const stone = [0x9e8e74, 0xbba880, 0x7b7662, 0x9c937b];
const bark = [0x945126, 0x6a371f, 0xaa6932, 0x824321];
const pine = [0x26583a, 0x447f42, 0x86a63d, 0x397547, 0x739741, 0x325d35];
const brush = [0x58772a, 0x859e2c, 0x4b762f, 0xa5ad26];
const straw = [0xfcbd38, 0xffd965, 0xe69d23, 0xf9c13e, 0xffea9e];

/** All field decoration stays in local board units. A separate seed for each
 * anchor keeps placement independent of the detail level, weather and turns. */
class Landscape {
  private readonly sign: number;
  private readonly variation: number;

  constructor(
    private readonly mesh: Scenery, private readonly paper: CanvasRenderingContext2D,
    private readonly seed: string, private readonly variant: number, private readonly winter: boolean, private readonly detailed: boolean,
  ) {
    const rng = ambientRandom(seed);
    this.sign = variant === 2 ? (rng() < .5 ? 1 : -1) : variant ? -1 : 1;
    this.variation = rng() * 2 - 1;
  }

  // Local soft occlusion is painted once into the texture, even without shadow maps.
  shade(x: number, z: number, width: number, depth: number, strength = .55) {
    const ctx = this.paper;
    ctx.save();
    ctx.translate(x + width * .09, z - depth * .08);
    ctx.scale(width, depth);
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    gradient.addColorStop(0, `rgba(31,22,17,${strength})`);
    gradient.addColorStop(.52, `rgba(31,28,21,${strength * .56})`);
    gradient.addColorStop(1, "rgba(31,27,17,0)");
    ctx.fillStyle = gradient;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  private rock(x: number, z: number, size: number, colors = stone, height = .84, y = 0) {
    const count = this.detailed ? 7 : 5, angle = x * z;
    const base = ring(x, y, z, size, count, angle, size * .82);
    const summit: Point = [x - size * .15, y + size * height, z + size * .06];
    if (this.detailed) {
      const ridge = ring(x - .1 * size, y + size * height * .63, z, .78 * size, count, angle + .27, .61 * size);
      ridge.forEach((v, i) => { v[1] += .16 * size * Math.sin(i * 5 + x); });
      this.mesh.strip(base, ridge, colors, .51);
      this.mesh.fan(ridge, summit, this.winter && size > 1.65 ? snow : colors, .92, 1.09);
    } else this.mesh.fan(base, summit, this.winter ? snow : colors, .63, 1.03);
  }

  private grass(x: number, z: number, radius: number, dry = false) {
    const pigment = dry ? [0xa96728, 0xc9913f, 0xffda7b] : [0x668327, 0x8eaa32, 0xc2ce55];
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4 + z, dx = Math.cos(a), dz = Math.sin(a), width = radius * .25;
      const h = radius * (1.45 - .15 * i);
      this.mesh.face([x - dz * width, 0, z + dx * width], [x + dx * radius, h, z + dz * radius], [x + dz * width, 0, z - dx * width], pigment[i % 3], .44, 1.39, .44);
    }
  }

  private wildflowers(x: number, z: number, scale: number) {
    this.grass(x, z, scale);
    if (this.winter) return;
    for (let j = 0; j < 3; j++) {
      const a = z + j * 2.09, u = x + Math.cos(a) * scale, v = z + Math.sin(a) * scale, h = scale * (.91 + j * .13);
      this.mesh.face([u, 0, v], [u, h, v], [u + .19, 0, v + .12], 0x5c8523);
      this.mesh.fan(ring(u, h, v, scale * .46, 5), [u, h + .23, v], j ? 0xffefb9 : 0xf7ba24);
    }
  }

  private shrubs(x: number, z: number, scale: number) {
    this.shade(x, z, scale * 2.5, scale * 1.85);
    this.rock(x, z, scale, brush, 1.09);
    if (this.detailed) {
      this.rock(x + scale * 1.05, z + scale * .36, scale * .76, brush);
      this.rock(x - scale * .87, z - scale * .14, scale * .83, brush, 1.17);
      this.wildflowers(x - scale, z + scale * .7, scale * .43);
    }
  }

  private fir(x: number, z: number, height: number, key: number) {
    this.shade(x, z, height * .42, height * .38);
    const rng = ambientRandom(this.seed + "/fir/" + key), count = this.detailed ? 16 : 6;
    const wood = this.detailed ? 7 : 4;
    this.mesh.strip(ring(x, 0, z, height * .064, wood), ring(x, height * .32, z, height * .035, wood), bark, .64, .75);
    const layers = this.detailed ? 4 : 3;
    const hue = rng() * .28 + .84;
    for (let i = 0; i < layers; i++) {
      const section = i / layers, radius = height * (.32 - .215 * section);
      const y = height * (.17 + section * .73);
      const rim = ring(x, y, z, radius, count, rng() * turn);
      if (this.detailed) rim.forEach((p, index) => {
        const f = index % 2 ? .72 : .94 + .13 * rng();
        p[0] = x + (p[0] - x) * f;
        p[2] = z + (p[2] - z) * f;
        p[1] += (index % 2 ? .27 : .06 * rng()) * radius;
      });
      const top: Point = [x, Math.min(height, y + radius * 1.46 + height * .11), z];
      if (this.detailed || this.winter) {
        const shoulders = rim.map(([u, v, w], j): Point => {
          const t = this.winter ? .24 + (j % 2) * .27 : .5;
          return [u + (x - u) * t, v + (top[1] - v) * t, w + (z - w) * t];
        });
        this.mesh.strip(rim, shoulders, pine, hue, .66 * hue);
        this.mesh.fan(shoulders, top, this.winter ? snow : pine, hue * .93, i === layers - 1 ? 1.25 : .55);
        if (this.detailed) for (let j = 0; j < count; j += 2) {
          // A separate tapered fan of needles at each branch tip.
          const [u, v, w] = rim[j];
          const a = Math.atan2(w - z, u - x), dx = radius * Math.sin(a) * .19, dz = radius * Math.cos(a) * .19;
          const tip: Point = [x + (u - x) * 1.09, v - .11 * radius, z + (w - z) * 1.09];
          const crest: Point = [u, v + .12 * radius, w];
          const paint = this.winter && i > 0 ? snow[j % 3] : pine[(j + i) % pine.length];
          for (const sign of [-1, 1]) {
            const edge: Point = [u + dx * sign, v + radius * .04, w - dz * sign];
            this.mesh.face(shoulders[j], crest, edge, paint, .71, 1.21, 1);
            this.mesh.face(edge, crest, tip, paint, 1, 1.2, 1.3);
          }
        }
      } else this.mesh.fan(rim, top, pine, hue, i === layers - 1 ? 1.18 : .58);
    }
  }

  private oak(x: number, z: number, height: number) {
    this.shade(x, z, height * .59, height * .52);
    this.mesh.strip(ring(x, 0, z, 1.6, 6), ring(x, height * .7, z, .88, 6), bark);
    const foliage = [0x73962a, 0x85a338, 0xa5ad39, 0x6c902b, 0x638433];
    const count = this.detailed ? 10 : 3;
    for (let i = 0; i < count; i++) {
      const u = x + height * .235 * Math.cos(turn * i / count), v = z + height * .235 * Math.sin(turn * i / count);
      const radius = height * (this.detailed ? .258 : .31);
      const y = height * (.48 + Math.sin(i * 5) * .052), circle = ring(u, y + radius * .53, v, radius, 6, i);
      this.mesh.fan(circle, [x, y * .65, z], foliage, .86, .32);
      this.mesh.fan(circle, [u, y + 1.45 * radius, v], this.winter ? snow : foliage, .83, 1.26);
      if (this.detailed) this.rock(u, v, radius * .68, foliage, .84, y + radius * .77);
    }
    this.rock(x, z, height * .31, foliage, .88, height * .72);
  }

  private logs(x: number, z: number) {
    this.shade(x, z, 11, 8);
    const angle = [.62, -.88, .2][this.variant] + this.variation * .18, cs = Math.cos(angle), sn = Math.sin(angle);
    const n = this.detailed ? 10 : 6;
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3 - row; col++) {
      const off = (col - (2 - row) * .5) * 3.15;
      const section = (dist: number, radius: number) => Array.from({ length: n }, (_, j): Point => {
        const theta = j * turn / n, d = off + Math.cos(theta) * radius;
        return [x + cs * d + sn * dist, 1.62 + 2.68 * row + Math.sin(theta) * radius, z - sn * d + cs * dist];
      });
      const end = 6 + .6 * Math.sin(row + col), rim = section(end, 1.55);
      this.mesh.strip(section(-6, 1.55), rim, this.winter && row === 2 ? [0x85451e, ...snow, ...bark] : bark);
      const cut = section(end + .07, 1.24);
      this.mesh.strip(rim, cut, 0x793f19);
      this.mesh.fan(cut, section(end + .08, 0)[0], 0xffce81, 1.32, .82);
      if (this.detailed) this.mesh.strip(section(end + .1, .84), section(end + .1, .69), 0xb57036);
    }
  }

  forest() {
    const anchors = [[-17,-26,20],[-22,-19,23],[-30,-12,16],[-33,-3,21],[-25,0,15],[-32,9,16],
      [17,-26,24],[22,-21,18],[29,-13,22],[22,-8,14],[34,-3,17],[26,4,19],[32,12,14],[24,16,12]];
    const rng = ambientRandom(this.seed + "/trees");
    anchors.forEach(([x, z, height], i) => {
      const u = (x + rng() * 4 - 2) * this.sign, v = z + rng() * 4 - 2, h = height * (.84 + rng() * .31);
      if (this.variant === 2 && i === 5) return;
      // Size spreading crowns to fit the free space around their trunks.
      const clearance = Math.min(42 - Math.max(Math.abs(u), .5 * Math.abs(u) + .866 * Math.abs(v)),
        Math.hypot(u, v + 29) - 8.5, Math.hypot(u, v) - 16.5, Math.hypot(46.765 - Math.abs(u), 27 - Math.abs(v)) - 14);
      if ((i + this.variant) % 4 === 1) this.oak(u, v, Math.min(h * .91, clearance / .56));
      else this.fir(u, v, Math.min(h * (i < 5 ? .81 + .16 * this.variant : 1), clearance / .38), i);
    });
    const [logX, logZ] = [[19, 21], [17, 25], [28, 12]][this.variant];
    this.logs(-logX * this.sign, logZ + 1.53 * this.variation);
    this.oak(19 * this.sign, 24, 11 + this.variation * 2);
    if (this.variant !== 2) this.shrubs(-31 * this.sign, 16, 3.17);
    else this.fir(-17 * this.sign, 25, 12.5, 14);
    this.shrubs(25 * this.sign, 21, 3.37);
    this.shrubs(15 * this.sign, 31, 2.07);
    this.shrubs(-24 * this.sign, -9, 3.45);
    this.shrubs(33 * this.sign, -12, 3.22);
  }

  private mountain(x: number, z: number, radius: number, height: number, key: number) {
    const rng = ambientRandom(this.seed + "/peak/" + key), n = this.detailed ? 19 : 7;
    const tip: Point = [x + this.variation * 2 + Math.sin(key * 3.7) * 3, height, z - 1];
    const points = ring(x, 0, z, radius, n, .34 + key);
    const summit = this.winter ? .57 : .77;
    const layers = this.detailed ? [0, .21, .46, .74, 1] : [0, 1];
    const graniteFace = [0x969da4, 0x606977, 0x969084, 0x707781, 0x7d858a, 0xaca89e];
    const ridges = points.map(() => .72 + .43 * rng());
    this.shade(x, z, radius * 1.45, radius * 1.31);
    let last: Point[] = [];
    layers.forEach((layer, i) => {
      const next = points.map(([u,,v], j): Point => {
        const t = i ? layer * summit + (rng() - .5) * (layer === 1 ? .3 : .14) : 0;
        const r = (1 - t) * ridges[j] * (1 + i * (rng() - .5) * .22);
        const offset = (rng() - .5) * (this.detailed ? 1.95 : .8);
        return [x + (u - x) * r + t * (tip[0] - x) + offset, t * height, z + (v - z) * r - t - offset];
      });
      if (i) this.mesh.strip(last, next, next.map(() => graniteFace[Math.floor(rng() * graniteFace.length)]), i === 1 ? .57 : .88, 1.13);
      last = next;
    });
    this.mesh.fan(last, tip, snow, .91, 1.12);
    if (this.detailed) for (let i = 0; i < 9; i++) {
      const a = (i + rng() * .33) * turn / 9;
      const d = radius * (.57 + .21 * rng());
      const u = x + d * Math.cos(a), v = z + d * Math.sin(a);
      const crest: Point = [x + (u - x) * .78, height * (.33 + rng() * .32), z + (v - z) * .74];
      this.mesh.fan(ring(u, 0, v, radius * .35, 6, a), crest, graniteFace, .62, 1.16);
      this.rock(u, v, radius * (.18 + .18 * rng()), granite, 1.32);
    }
  }

  ore() {
    const s = this.sign, v = this.variation;
    // Alternate steep faces, a long side ridge, and a pair of tall passes.
    const profiles = [
      [[-19,-20,10.6,31],[19,-21,10,16],[-28,-6,10,19],[30,-5,10,22],[30,11,8,11],[-29,11,8,13]],
      [[-17,-25,8,16],[-26,-13,10.8,24],[-28,3,10.7,32],[18,-24,8.5,19],[29,-9,10,14],[30,8,8,10]],
      [[-19,-22,10,26],[20,-19,10.4,31],[-30,-8,10,16],[29,-1,11,14],[-29,11,10,20]],
    ];
    profiles[this.variant].forEach(([x, z, r, h], i) => this.mountain(s * x, z + v * 1.3, r, h + Math.sin(i + v) * 2.4, i));
    const metal = [0x434d5d, 0x707988, 0x374254, 0x959eaa, 0x374048];
    this.shade(-19 * s, 23, 11, 8);
    for (const [x, z, r] of [[-21 + v * 3, 21, 5.4], [-15, 25, 4.3], [-23, 25, 2.6], [19, 23 + v * 3, 4.5], [25, 19, 3.3]]) {
      this.rock(x * s, z, r, metal, 1.13);
      this.rock((x + 1) * s, z + r * .58, r * .29, [0xd19537, 0xeab147, 0xffda75], .64, r * .41);
    }
    this.shrubs(13 * s, 29 + v, 2.42);
  }

  private terrace(x: number, z: number, extent: number, height: number, sandy: boolean) {
    const n = this.detailed ? 17 : 7, rng = ambientRandom(this.seed + "/terrace/" + x);
    const colors = sandy ? [0xd39557, 0xdda562, 0xac623a, 0xc07d44] : [0xbe4f2a, 0x953929, 0xad482b, 0xd06338, 0xb05131];
    const top = sandy ? [0xffce88, 0xffdf98, 0xebb474] : [0xd26a3d, 0xc45c37, 0xe3834f, 0xe27846];
    const shape = ring(x, 0, z, extent, n, z).map(([u,,v]) => {
      const t = .74 + .35 * rng();
      return [(u - x) * t * .94, (v - z) * t * 1.14];
    });
    this.shade(x, z, 1.28 * extent, extent * 1.18);
    let last = shape.map(([u, v]): Point => [x + u, 0, z + v]);
    const levels = this.detailed ? 3 + Math.floor(rng() * 2) : 2;
    for (let i = 1; i <= levels; i++) {
      const size = 1 - .49 * (i - 1) / levels;
      const cx = x + .082 * Math.sign(x) * extent * i;
      const rim = shape.map(([u, v]): Point => [cx + u * (size - .04), height * (i - rng() * .35) / levels, z + v * (size - .04)]);
      const lip = rim.map(([u, y, v]): Point => [cx + (u - cx) * (.78 + .19 * rng()), y + .17, z + (v - z) * (.74 + .21 * rng())]);
      if (this.detailed) {
        const ledge = last.map(([u,y,v], j): Point => [(u + rim[j][0]) / 2, y + (rim[j][1] - y) * (.36 + .23 * rng()), (v + rim[j][2]) / 2]);
        this.mesh.strip(last, ledge, colors, .71, .97);
        this.mesh.strip(ledge, rim, colors, 1.09, 1.21);
      } else this.mesh.strip(last, rim, colors, .68, 1.1);
      this.mesh.strip(rim, lip, this.winter && i === levels ? snow : top);
      last = lip;
    }
    this.mesh.fan(last, [x + .082 * Math.sign(x) * extent * levels, height, z], this.winter ? snow : top);
    if (this.detailed) for (let i = 0; i < 9; i++) {
      const a = i / 9 * turn;
      this.rock(x + .82 * extent * Math.cos(a), z + .86 * extent * Math.sin(a), extent * (.13 + .15 * rng()), colors, .76);
    }
  }

  clay() {
    const s = this.sign, v = this.variation;
    const profiles = [
      [[20,-20,10,12],[29,-7,11,8],[27,9,10,5],[-19,-20,10,9],[-29,-4,11,12],[-30,12,7,5]],
      [[16,-27,7,6],[24,-15,10,13],[29,2,11,16],[29,13,7,6],[-20,-19,10,7],[-31,-8,8,6]],
      [[26,-15,10,9],[29,3,11,8],[-17,-24,8,11],[-24,-16,10,16],[-30,-5,9,9]],
    ];
    profiles[this.variant].forEach(([x,z,r,h]) => this.terrace(x * s, z + v, r, h + v * 1.5, false));
    const [offset, depth, slope] = [[17, 23, .31], [24, 17, -.63], [27, 9, .92]][this.variant];
    const angle = s * slope, x = -offset * s, z = depth + v;
    this.shade(x, z, 13, 6);
    for (let row = 0; row < 3; row++) for (let j = 0; j < 3 - row; j++) {
      const d = (j - 1 + row * .5) * 5.95, u = x + d * Math.cos(angle), w = z + d * Math.sin(angle);
      this.mesh.beam(u, row * 2.92, w, 5.85, 2.9, 4.2, angle, [0xb44c27, 0xdd6130, 0xc85630][(j + row) % 3], this.detailed ? .23 : 0);
      if (this.winter && row === 2) this.mesh.beam(u, 8.7, w, 5.5, .47, 3.8, angle, 0xeef4f9);
    }
    this.rock(20 * s, 25, 4.9, [0x9c503a, 0xdf7b4b, 0xcc5830, 0x833926]);
    this.shrubs(-30 * s, 17, 2.67);
    this.shrubs(25 * s, 18, 2.87);
    this.shrubs(-13 * s, -32, 2.36);
  }

  private sheaf(x: number, z: number, key: number) {
    const y = 8.33 + key, n = this.detailed ? 12 : 6;
    this.shade(x, z, 4.7, 3.8);
    const foot = ring(x, 0, z, 2.8, n), waist = ring(x, y * .48, z, 1.28, n), ears = ring(x, y, z, 2.8, n);
    this.mesh.strip(foot, waist, straw, .54, .83);
    this.mesh.strip(waist, ears, straw, .8, 1.12);
    this.mesh.fan(ears, [x, y + 1, z], straw);
    this.mesh.strip(ring(x, y * .43, z, 1.57, n), ring(x, y * .58, z, 1.62, n), 0x773d1e);
    if (this.detailed) ears.forEach(([u,,v], i) => {
      this.mesh.fan(ring(u, y, v, .53, 4), [u + .26, y + 1.55 + Math.sin(i), v], this.winter ? snow : straw);
    });
  }

  grain() {
    const angle = [.2, -.75, .84][this.variant], cs = Math.cos(angle), sn = Math.sin(angle);
    const rng = ambientRandom(this.seed + "/wheat");
    // Match the curved furrows of the three soil paintings in local coordinates.
    for (let row = -11; row <= 13; row++) for (let index = 0; index < 53; index++) {
      const v = -38 + index * 1.47;
      const u = (row * turn + Math.PI * .5 - .008 * v * v) / 1.56;
      const x = u * cs - v * sn + rng() * 1.59, z = u * sn + v * cs + rng() * 1.51;
      const harvested = this.variant === 2 ? (x * this.sign > 17 && z > 0) : (x * this.sign > 10 && z > 15);
      if (Math.hypot(x, z) > 37.5 || Math.hypot(x, z) < 21 || Math.abs(x) < 10 || z > 28 || harvested) continue;
      if (this.variant === 1 && Math.abs(u - 17) < 4) continue;
      if (this.variant === 2 && Math.abs(v + 3) < 3) continue;
      const h = 3.2 + rng() * 3.13, dx = rng() * .96 + .11, radius = this.detailed ? .94 : 1.48;
      const x1 = x + dx, z1 = z + rng() * .61;
      const direction = angle + rng() * .62, frost = rng() < .28 && this.winter;
      // The lighter rendering samples the same plants instead of reseeding.
      if (!this.detailed && index % 4) continue;
      const color = this.winter ? 0xdfab52 : 0xdb8b21;
      this.mesh.face([x - radius, 0, z], [x1, h + 1, z1], [x + radius, 0, z], color, .64, 1.1, .64);
      if (this.detailed) this.mesh.face([x, 0, z - .36], [x1, h + .85, z1], [x + .42, 0, z + .59], 0xd9901e, .46, 1.16, .64);
      const ear = ring(x1, h, z1, radius, this.detailed ? 4 : 3, direction);
      if (this.detailed) this.mesh.fan(ear, [x + .5 * dx, h - 1.55, z], 0xe8a531);
      this.mesh.fan(ear, [x1 + .43, h + 2.54, z1 + .04], frost ? snow : straw, .85, 1.29);
      if (this.detailed) {
        this.mesh.face([x, .13, z], [x - .63, h * .41, z + .61], [x - 1.51, h * .86, z + .79], 0xe69725, .6, .95, 1.13);
        this.mesh.face([x1, h, z1], [x1 + .41, h + .52, z1 + .85], [x1 + 1.31, h + 1.61, z1], 0xffe888);
      }
    }
    const s = this.sign, x = this.variant === 2 ? 31 : 23, z = this.variant === 2 ? 8 : 20;
    this.sheaf(x * s, z, 1);
    this.sheaf((x - 6) * s, z + 4 + this.variation, 0);
    this.sheaf((x + 1) * s, z + 5, -1.6);
    if (this.variant === 2) this.sheaf(27 * s, 19, .45);
  }

  pasture() {
    const s = this.sign, v = this.variation;
    // Sheep graze at x ±23, moving from the back and front towards the middle.
    // The short two-rail fence stands outside their range.
    const front = this.variant === 2;
    const x = (front ? 17 : 22) * s, z = front ? 32 + v : v - 29;
    const angle = s * (front ? -.31 : .49), cs = Math.cos(angle), sn = Math.sin(angle);
    for (let i = 0; i < 4; i++) {
      const u = x + (i - 1.5) * 7 * cs, w = z + (i - 1.5) * 7 * sn;
      this.shade(u, w, 4.7, 2.5);
      this.mesh.beam(u, 0, w, 1.84, 8.53, 1.84, angle, 0x92512c, .18);
      if (this.winter) this.mesh.beam(u, 8.52, w, 1.89, .49, 1.89, angle, 0xe0edf8);
    }
    for (const y of [2.28, 5.52]) this.mesh.beam(x + .54 * sn, y, z - .54 * cs, 21, 1.49, 1.12, angle, 0xb87c3d, .08);
    if (this.winter) this.mesh.beam(x + .54 * sn, 7.01, z - .54 * cs, 21, .45, 1.14, angle, 0xe6f3f6);
    this.rock(-34 * s, -7 + v, 4.9);
    this.rock(-36 * s, -1, 2.63);
    for (const [u, w, r] of [[-35,3,3.8], [-33,7,3.7], [12,-32,2.1], [33,-15,2.3], [36,1,3.1]]) this.shrubs(u * s, w, r);
    this.shade(-34 * s, 0, 9, 17);
    if (this.detailed) for (let i = 0; i < 6; i++) this.wildflowers((14 + i * 2.8) * (i % 2 ? 1 : -1), 32 - i * .79, 1.37);
  }

  desert() {
    const s = this.sign;
    this.terrace(-24 * s, -13, 11, 10, true);
    this.terrace(-30 * s, -2, 6, 5, true);
    this.terrace(24 * s, 17, 7, 6, true);
    for (const [x, z] of [[22,-6], [-17,18], [8,33], [-8,-36]]) this.grass(x * s, z, 2.8, true);
  }

  // Sculpt the actual painted sand surface. Fade out at the robber's base
  // and at the rim so adjoining roads and settlements always meet the floor.
  dune(x: number, z: number) {
    const radius = Math.hypot(x, z);
    const envelope = Math.max(0, Math.min(1, (radius - 14) / 9, (41 - radius) / 11));
    const a = [.2, -.75, .84][this.variant];
    const u = x * Math.cos(a) + z * Math.sin(a);
    const v = -x * Math.sin(a) + z * Math.cos(a);
    const wave = Math.sin(v * .28 + Math.cos(u * .15 + this.variation));
    return envelope * (1 + wave) ** 2 * 1.48;
  }

  decorate(hex: Hex) {
    switch (hex.resource) {
      case "wood": this.forest(); break;
      case "ore": this.ore(); break;
      case "brick": this.clay(); break;
      case "grain": this.grain(); break;
      case "wool": this.pasture(); break;
      case "desert": this.desert(); break;
    }
    const rng = ambientRandom(this.seed + "/border");
    const grassland = hex.resource === "wood" || hex.resource === "wool";
    for (let i = 0; i < (this.detailed ? 30 : 6); i++) {
      const angle = rng() * turn, d = 32 + rng() * 7;
      const x = Math.cos(angle) * d, z = Math.sin(angle) * d;
      if (Math.abs(x) < 12 || Math.hypot(46.765 - Math.abs(x), 27 - Math.abs(z)) < 18) continue;
      if (hex.resource === "wool" && Math.abs(x) < 31 && Math.abs(z) < 27) continue;
      const size = .78 + rng() * 1.49;
      if (grassland && this.detailed && i % 2) this.wildflowers(x, z, size);
      else if (this.detailed && i % 3) this.grass(x, z, size, hex.resource === "desert" || hex.resource === "grain");
      else this.rock(x, z, size, hex.resource === "ore" ? granite : stone);
    }
  }
}

export async function makeTerrain(game: CatanView, winter: boolean, detailed: boolean, signal?: AbortSignal): Promise<Group> {
  const tiles = game.board.hexes, images = await paintings(tiles, winter);
  signal?.throwIfAborted();
  const columns = Math.ceil(Math.sqrt(tiles.length));
  const size = detailed ? Math.min(384, Math.floor(2048 / columns)) : 128;
  // Only the paintings used by this board are decoded. A single atlas holds the
  // selected textures and local ambient occlusion, capped at 2048² on big maps.
  const canvas = document.createElement("canvas");
  canvas.width = size * columns;
  canvas.height = size * Math.ceil(tiles.length / columns);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Keine Zeichenfläche für die Landschaft verfügbar.");
  const scenery = new Scenery();
  const positions: number[] = [], uv: number[] = [];
  tiles.forEach((hex, index) => {
    const left = size * (index % columns), top = size * Math.floor(index / columns);
    ctx.drawImage(images.get(source(hex, winter))!, left, top, size, size);
    ctx.save();
    ctx.setTransform(size / 108, 0, 0, size / 108, left + size / 2, top + size / 2);
    scenery.x = hex.x;
    scenery.z = hex.y;
    const field = new Landscape(scenery, ctx, [game.id, hex.q, hex.r].join("/"), groundVariant(hex), winter, detailed);
    field.decorate(hex);
    ctx.restore();

    const rim = (radius: number, y: number) => ring(0, y, 0, radius, 6, -Math.PI / 6);
    const ground = rim(52.22, 0), shoulder = rim(53.3, -.34);
    scenery.strip(rim(54, -5.3), rim(54, -1.07), winter ? 0x777e81 : 0x815134, .44);
    scenery.strip(rim(54, -1.07), shoulder, winter ? 0xabbbbd : 0xb7864f);
    scenery.strip(shoulder, ground, winter ? 0xf1f6fc : 0xf0cd88);
    const sand = hex.resource === "desert";
    const steps = sand ? (detailed ? 21 : 8) : 1;
    for (let j = 0; j < 6; j++) {
      const a = ground[j], b = ground[(j + 1) % 6];
      const emit = (u: number, v: number) => {
        const x = (u * a[0] + v * b[0]) / steps, z = (u * a[2] + v * b[2]) / steps;
        positions.push(hex.x + x, sand ? field.dune(x, z) : 0, hex.y + z);
        uv.push((left + size * (.5 + x / 108)) / canvas.width, 1 - (top + size * (.5 + z / 108)) / canvas.height);
      };
      for (let u = 0; u < steps; u++) for (let v = 0; u + v < steps; v++) {
        emit(u, v); emit(u, v + 1); emit(u + 1, v);
        if (u + v + 1 < steps) { emit(u + 1, v); emit(u, v + 1); emit(u + 1, v + 1); }
      }
    }
  });

  const terrain = new Group();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = detailed ? 4 : 1;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  const base = new Mesh(geometry, new MeshLambertMaterial({ map: texture }));
  const detail = new Mesh(scenery.geometry(), new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  base.receiveShadow = detail.receiveShadow = detail.castShadow = detailed;
  terrain.add(base, detail);
  return terrain;
}
