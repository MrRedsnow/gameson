import { BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial, SRGBColorSpace, Uint8BufferAttribute } from "three";
import type { CatanView, Hex } from "@/lib/catan";
import { ambientRandom } from "@/lib/catan-ambient";
import { installWeather, type TerrainWeather } from "./ambient-weather";
import type { FieldSite } from "./field-lights";
import { christmasFir, fenceGarland, present } from "./terrain-christmas";
import type { MineSite } from "./mines";
import type { OasisSite } from "./oasis";
import { Scenery, ring, turn, type Point } from "./terrain-model";

export function groundVariant({ q, r }: Pick<Hex, "q" | "r">) {
  // Adjacent axial cells differ by ±1 or ±2, including across negative rows.
  return ((q - r) % 3 + 3) % 3;
}

function source(hex: Hex, winter: boolean) {
  return `/catan/ground/${winter ? "winter" : "classic"}-${hex.resource}-${groundVariant(hex)}.jpg`;
}

// At close zoom a peak on either of the two nearer tiles can obscure the
// switchback behind it. Mirror the whole field towards the clearer approach.
function mineSide(hex: Hex, tiles: Hex[]) {
  const obstruction = (q: number) => {
    const neighbor = tiles.find(tile => tile.r === hex.r + 1 && tile.q === q);
    return neighbor?.resource === "ore" ? 2 : neighbor?.resource === "wood" ? 1 : 0;
  };
  const left = obstruction(hex.q - 1), right = obstruction(hex.q);
  return left === right ? undefined : left < right ? 1 : -1;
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

const snow = [0xe7f7ff, 0xffffff, 0xc1def6, 0xf8fdff];
const granite = [0x536285, 0x8a9ab8, 0x606e8b, 0x949db4, 0x798198];
const stone = [0x9e8e74, 0xbba880, 0x7b7662, 0x9c937b];
const bark = [0x945126, 0x6a371f, 0xaa6932, 0x824321];
const pine = [0x035348, 0x00775c, 0x2cab54, 0x0c8b66, 0x10884d, 0x01583e];
const brush = [0x478d1c, 0x96bd20, 0x3e9c30, 0xbbd729];
const straw = [0xffb211, 0xffdf46, 0xf89a0e, 0xffbf22, 0xffed86];
const oasisX = 25, oasisZ = -10;
const kilnX = 20.5, kilnZ = 19.9, scarecrowX = -24, scarecrowZ = 19.1;

/** All field decoration stays in local board units. A separate seed for each
 * anchor keeps placement independent of the detail level, weather and turns. */
class Landscape {
  readonly sign: number;
  private readonly variation: number;
  private readonly festive: boolean;
  // Only standing trees and growing crops bend. Timber and tied sheaves stay put.
  vegetationEnd = 0;
  nugget?: Point;

  constructor(
    private readonly mesh: Scenery, private readonly paper: CanvasRenderingContext2D,
    private readonly seed: string, private readonly variant: number, private readonly winter: boolean, private readonly detailed: boolean,
    side?: number,
  ) {
    const rng = ambientRandom(seed);
    this.festive = winter && detailed;
    const orientation = variant === 2 ? (rng() < .5 ? 1 : -1) : variant ? -1 : 1;
    this.sign = side ?? orientation;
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
      this.mesh.fan(ring(u, h, v, scale * .59, 5), [u, h + .45, v], [0xffb51a, 0xffffe7, 0xff6935][j]);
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
    const rng = ambientRandom(this.seed + "/fir/" + key), count = this.detailed ? 12 : 7;
    const wood = this.detailed ? 7 : 4;
    this.mesh.strip(ring(x, 0, z, height * .064, wood), ring(x, height * .32, z, height * .035, wood), bark, .64, .75);
    const layers = 3;
    const hue = rng() * .42 + .79;
    for (let i = 0; i < layers; i++) {
      const section = i / layers, radius = height * (.277 - .165 * section);
      const y = height * (.18 + section * .72);
      const rim = ring(x, y, z, radius, count, rng() * turn);
      if (this.detailed) rim.forEach((p, index) => {
        const f = index % 2 ? .72 : .94 + .13 * rng();
        p[0] = x + (p[0] - x) * f;
        p[2] = z + (p[2] - z) * f;
        p[1] += (index % 2 ? .27 : .06 * rng()) * radius;
      });
      const top: Point = [x, Math.min(height, y + radius * 1.44 + height * .13), z];
      if (this.detailed || this.winter) {
        const shoulders = rim.map(([u, v, w], j): Point => {
          const t = this.winter ? .31 + (j % 2) * .22 : .5;
          return [u + (x - u) * t, v + (top[1] - v) * t, w + (z - w) * t];
        });
        this.mesh.strip(rim, shoulders, pine, hue * 1.31, .75 * hue);
        this.mesh.fan(shoulders, top, this.winter ? snow : pine, hue * .93, i === layers - 1 ? 1.52 : .43);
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
    this.mesh.strip(ring(x, 0, z, height * .105, 6), ring(x, height * .7, z, height * .056, 6), bark);
    const foliage = [0x138831, 0x61b72c, 0xa2d833, 0x3da22f, 0x158042];
    const count = this.detailed ? 6 : 3;
    for (let i = 0; i < count; i++) {
      const u = x + height * .175 * Math.cos(turn * i / count), v = z + height * .175 * Math.sin(turn * i / count);
      const radius = height * (this.detailed ? .209 : .23);
      const y = height * (.48 + Math.sin(i * 5) * .052), circle = ring(u, y + radius * .53, v, radius, 6, i);
      this.mesh.fan(circle, [x, y * .65, z], foliage, .86, .32);
      this.mesh.fan(circle, [u, y + 1.45 * radius, v], this.winter ? snow : foliage, .83, 1.26);
      if (this.detailed) this.rock(u, v, radius * .68, foliage, .84, y + radius * .77);
    }
    this.rock(x, z, height * .278, foliage, 1.13, height * .69);
  }

  private logs(x: number, z: number) {
    this.shade(x, z, 13, 11);
    const angle = [.62, -.88, .2][this.variant] + this.variation * .18, cs = Math.cos(angle), sn = Math.sin(angle);
    const n = this.detailed ? 10 : 6;
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3 - row; col++) {
      const off = (col - (2 - row) * .5) * 3.15;
      const section = (dist: number, radius: number) => Array.from({ length: n }, (_, j): Point => {
        const theta = j * turn / n, d = off + Math.cos(theta) * radius;
        return [x + 1.2 * (cs * d + sn * dist), 1.45 * (1.62 + 2.68 * row + Math.sin(theta) * radius), z + 1.2 * (-sn * d + cs * dist)];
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
    // Stagger the tall central trees between two rows of lower crowns.
    // A clear strip down the middle leaves the robber and token visible.
    const anchors = [[-19,-23,30],[-29,-14,22],[-29,-2,42],[-30,10,25],
      [18,-25,27],[26,-16,33],[31,-4,28],[27,5,39],[31,14,19],
      [-16,-32,23],[16,-32,26],[-22,-13,28],[21,-7,22],[-21,9,24],[23,16,30],[17,14,16]];
    // Alternate a mixed grove, a tall conifer stand and a broadleaf canopy.
    const broadleaves = [[1, 3, 5, 7, 14], [0, 6], [1, 2, 4, 8, 11, 12, 14]][this.variant];
    const rng = ambientRandom(this.seed + "/trees");
    anchors.forEach(([x, z, height], i) => {
      const u = (x + rng() * 2 - 1) * this.sign;
      const v = z + rng() * 3 - 1.5 + (i === 2 ? this.variant * 3 : 0);
      const h = height * (.91 + rng() * .19) * (this.variant === 1 && x > 0 ? .79 : 1);
      // Leave the near side of the grove open for a single decorated fir.
      if (this.festive && (i === 7 || i === 8 || i >= 14)) return;
      // Size spreading crowns to fit the free space around their trunks.
      const clearance = Math.min(41.55 - Math.max(Math.abs(u), .5 * Math.abs(u) + .866 * Math.abs(v)),
        Math.hypot(u, v + 29) - 10.5, Math.hypot(u, v) - 14.5, Math.hypot(46.765 - Math.abs(u), 27 - Math.abs(v)) - 16.5);
      if (broadleaves.includes(i)) this.oak(u, v, Math.min(h, clearance / .41));
      else this.fir(u, v, Math.min(h, clearance / .32), i);
    });
    if (this.festive) {
      this.shade(24 * this.sign, 14, 15, 16);
      christmasFir(this.mesh, 24 * this.sign, 14, 40 + this.variation * 2.5, this.variant);
    } else if (this.variant === 1) this.fir(22 * this.sign, 21, 28 + this.variation * 3, 20);
    else this.oak(21 * this.sign, 23, 24 + this.variation);
    if (this.variant !== 2) this.shrubs(-28 * this.sign, 14, 3.2);
    else this.fir(-15 * this.sign, 28, 17, 14);
    if (!this.festive) this.shrubs(23 * this.sign, 22, 3.8);
    this.vegetationEnd = this.mesh.vertexCount;
    const [logX, logZ] = [[20, 22], [18, 24], [22, 19]][this.variant];
    this.logs(-logX * this.sign, logZ + 1.35 * this.variation);
    if (this.festive) {
      // Keep the parcels on the ground during gusts. Leave the wildlife
      // path in front of them and the opposite stack of logs clear.
      this.shade(22 * this.sign, 26, 13, 8);
      present(this.mesh, 18.1 * this.sign, 27, 8.7, .23 * this.sign, 0xd91032, 0xffd342);
      present(this.mesh, 27.1 * this.sign, 24, 6.7, -.24 * this.sign, [0xffe6aa, 0x10ad91, 0xffbd2d][this.variant], 0xcc0b32);
    } else this.shrubs(18 * this.sign, 30, 3.2);
    this.shrubs(-24 * this.sign, -9, 3.45);
    this.shrubs(32 * this.sign, -11, 3.22);
  }

  private mountain(x: number, z: number, radius: number, height: number, key: number) {
    const rng = ambientRandom(this.seed + "/peak/" + key), n = this.detailed ? 19 : 7;
    const tip: Point = [x * .88 + this.variation * 1.5 + Math.sin(key * 3.7) * 1.7, height, z - 1];
    const points = ring(x, 0, z, radius, n, .34 + key);
    const summit = (this.winter ? .44 : .57) + this.variant * .055 + .05 * Math.sin(key);
    const layers = this.detailed ? [0, .32, .68, 1] : [0, 1];
    const graniteFace = [0x8e9dc5, 0x415376, 0x858bb4, 0x535f89, 0x627797, 0x8a99b6];
    const ridges = points.map(() => .89 + .12 * rng());
    this.shade(x, z, radius * 1.45, radius * 1.31);
    let last: Point[] = [];
    layers.forEach((layer, i) => {
      const next = points.map(([u,,v], j): Point => {
        const t = i ? layer * summit + (rng() - .5) * (layer === 1 ? .3 : .14) : 0;
        const r = (1 - t ** 1.7) * ridges[j] * (1 + i * (rng() - .5) * .07);
        const offset = (rng() - .5) * (this.detailed ? 1.2 : .8);
        return [x + (u - x) * r + t * (tip[0] - x) + offset, t * height, z + (v - z) * r * 1.12 - t - offset];
      });
      if (i) this.mesh.strip(last, next, next.map(() => graniteFace[Math.floor(rng() * graniteFace.length)]), i === 1 ? .57 : .88, 1.13);
      last = next;
    });
    this.mesh.fan(last, tip, snow, .91, 1.12);
    if (this.detailed) for (let i = 0; i < 9; i++) {
      const a = (i + rng() * .33) * turn / 9;
      const d = radius * (.49 + .15 * rng());
      const u = x + d * Math.cos(a), v = z + d * Math.sin(a);
      const crest: Point = [x + (u - x) * .78, height * (.33 + rng() * .32), z + (v - z) * .74];
      this.mesh.fan(ring(u, 0, v, radius * .35, 6, a), crest, graniteFace, .62, 1.16);
      this.rock(u, v, radius * (.18 + .18 * rng()), granite, 1.32);
    }
  }

  ore() {
    const s = this.sign, v = this.variation;
    // Alternate steep faces, a long side ridge, and a pair of tall passes.
    // Set the near peak back from the hollow rock face around the mine.
    const profiles = [
      [[-20,-20,10,39],[20,-21,9,22],[-28,-8,11,57],[27,-4,11,22],[29,11,7,13]],
      [[-19,-23,8,26],[-24,-16,10,31],[-28,-8,11,58],[20,-22,9,39],[27,-7,11,35],[27,8,10,26]],
      [[-20,-21,9,21],[20,-20,9,26],[-27,-16,10,35],[28,-1,12.5,54],[-27,-8,10.6,51]],
    ];
    profiles[this.variant].forEach(([x, z, r, h], i) => this.mountain(s * x, z + v * .74, r, h + Math.sin(i + v) * 2.4, i));
    this.mountain(-17 * s, -26, 5.2, [31, 21, 26][this.variant] + v * 4, 6);
    this.mountain(17 * s, -25, 5.5, [20, 36, 24][this.variant] - v * 5, 7);
    const metal = [0x434d5d, 0x707988, 0x374254, 0x959eaa, 0x374048];
    this.shade(-28 * s, 11, 14, 15);
    this.shade(-19 * s, 24, 12, 6);
    this.shade(21 * s, 23, 10, 7);
    for (const [x, z, r] of [[19, 23 + v * 3, 4.5], [25, 19, 3.3], [24, 24, 2.7]]) {
      this.rock(x * s, z, r, metal, 1.13);
      this.rock((x + 1) * s, z + r * .58, r * .29, [0xd19537, 0xeab147, 0xffda75], .64, r * .41);
      this.nugget ??= [(x + 1) * s, r * 1.05, z + r * .58];
    }
    this.shrubs(15 * s, 28 + v, 2.42);
  }

  // Continue the forest or mountain ridge behind the number. Only this
  // little stretch needs to disappear when the robber occupies the tile.
  ridge(hex: Hex) {
    const s = this.sign, v = this.variation;
    if (hex.resource === "wood") {
      this.fir(-9 * s, -30, 27 + v * 3, 16);
      if (this.variant === 2) this.oak(8 * s, -27, 24);
      else this.fir(8 * s, -29, 22 - v * 2, 17);
      if (this.variant === 0) this.oak(0, -24, 19 + v);
      else this.fir(-2 * s, -23, 24 + v, 21);
      this.fir(10 * s, -18, 19, 18);
      this.fir(-11 * s, -19, 17, 19);
    } else if (hex.resource === "ore") {
      this.mountain(9 * s, -27, 8.3, [17, 36, 22][this.variant] + v * 3, 8);
      this.mountain(-9 * s, -26, 9.2, [29, 27, 19][this.variant] - v * 4, 9);
      this.mountain(0, -23, 7.3, [16, 23, 10][this.variant], 10);
    }
  }

  private terrace(x: number, z: number, extent: number, height: number, sandy: boolean) {
    const n = this.detailed ? 17 : 7, rng = ambientRandom(this.seed + "/terrace/" + x);
    const colors = sandy ? [0xe79744, 0xeeb252, 0xc86725, 0xda842e] : [0xdc4424, 0xb02916, 0xef4921, 0xeb5022, 0xca3317];
    const top = sandy ? [0xffce88, 0xffdf98, 0xebb474] : [0xff8745, 0xeb602a, 0xff914a, 0xff8244];
    const shape = ring(x, 0, z, extent, n, z).map(([u,,v]) => {
      const t = .74 + .35 * rng();
      return [(u - x) * t * .94, (v - z) * t * 1.14];
    });
    this.shade(x, z, 1.28 * extent, extent * 1.18);
    let last = shape.map(([u, v]): Point => [x + u, 0, z + v]);
    const levels = this.detailed ? 3 + Math.floor(rng() * 2) : 2;
    for (let i = 1; i <= levels; i++) {
      const size = 1 - .49 * (i - 1) / levels;
      const cx = x + .046 * Math.sign(x) * extent * i;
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
    this.mesh.fan(last, [x + .046 * Math.sign(x) * extent * levels, height, z], this.winter ? snow : top);
    if (this.detailed) for (let i = 0; i < 9; i++) {
      const a = i / 9 * turn;
      this.rock(x + .82 * extent * Math.cos(a), z + .86 * extent * Math.sin(a), extent * (.13 + .15 * rng()), colors, .76);
    }
  }

  clay() {
    const s = this.sign, v = this.variation;
    const profiles = [
      [[20,-20,10,12],[28,-6,10,8],[27,8,9,5],[-20,-20,10,9],[-28,-4,11,12],[-29,11,7,5]],
      [[18,-26,7,6],[24,-14,9,13],[29,2,11,16],[28,13,7,6],[-20,-19,10,7],[-30,-8,8,6]],
      [[25,-13,9,9],[29,3,11,8],[-19,-23,8,11],[-24,-14,9,16],[-30,-5,9,9]],
    ];
    profiles[this.variant].forEach(([x,z,r,h]) => this.terrace(x * s, z + v, r, (h + v) * 2.25, false));
    const [offset, depth, slope] = [[17, 23, .31], [22, 16, -.63], [25, 9, .92]][this.variant];
    const angle = s * slope, x = -offset * s, z = depth + v;
    this.shade(x, z, 13, 6);
    for (let row = 0; row < 4; row++) for (let j = 0; j < 3 - Math.max(0, row - 1); j++) {
      const d = (j - 1 + Math.max(0, row - 1) * .5) * 6.35, u = x + d * Math.cos(angle), w = z + d * Math.sin(angle);
      this.mesh.beam(u, row * 3.72, w, 6.25, 3.7, 5.4, angle, [0xae3315, 0xeb4c19, 0xd13d16][(j + row) % 3], this.detailed ? .35 : 0);
      if (this.winter && row === 3) this.mesh.beam(u, 14.85, w, 6.1, .7, 5, angle, 0xefedfb);
    }
    this.shade(kilnX * s, kilnZ, 10.5, 10, .3);
    this.shrubs(-28 * s, 16, 2.67);
    this.shrubs(-15 * s, -32, 2.36);
  }

  private sheaf(x: number, z: number, key: number) {
    const y = 15.5 + key * 1.8, n = this.detailed ? 12 : 6;
    this.shade(x, z, 7, 6);
    const foot = ring(x, 0, z, 4, n), waist = ring(x, y * .48, z, 1.91, n), ears = ring(x, y, z, 4.14, n);
    this.mesh.strip(foot, waist, straw, .54, .83);
    this.mesh.strip(waist, ears, straw, .8, 1.12);
    this.mesh.fan(ears, [x, y + 1, z], straw);
    this.mesh.strip(ring(x, y * .43, z, 2.34, n), ring(x, y * .58, z, 2.43, n), this.festive ? 0xcd1136 : 0x773d1e);
    if (this.detailed) ears.forEach(([u,,v], i) => {
      this.mesh.fan(ring(u, y, v, .85, 4), [u + .26, y + 2.29 + Math.sin(i), v], this.winter ? snow : straw);
    });
  }

  grain() {
    const angle = [.2, -.75, .84][this.variant], cs = Math.cos(angle), sn = Math.sin(angle);
    const rng = ambientRandom(this.seed + "/wheat");
    // Match the curved furrows of the three soil paintings in local coordinates.
    for (let row = -11; row <= 13; row++) for (let index = 0; index < 36; index++) {
      const v = -38 + index * 2.2;
      const u = (row * turn + Math.PI * .5 - .008 * v * v) / 1.56;
      const x = u * cs - v * sn + rng() * 1.59, z = u * sn + v * cs + rng() * 1.51;
      // Leave room for the post and an open strip in front of the lantern.
      if (Math.hypot(x * this.sign - scarecrowX, z - scarecrowZ) < 10 ||
        (x * this.sign < 0 && z > 15 && Math.abs(x) < 24)) continue;
      const harvested = this.variant === 2 ? (x * this.sign > 17 && z > 0) : (x * this.sign > 10 && z > 15);
      if (Math.hypot(x, z) > 37.5 || Math.hypot(x, z) < 21 || Math.abs(x) < 13 || z > 27 || harvested) continue;
      if (Math.hypot(46.765 - Math.abs(x), 27 - Math.abs(z)) < 19.5) continue;
      if (this.variant === 1 && Math.abs(u - 17) < 4) continue;
      if (this.variant === 2 && Math.abs(v + 3) < 3) continue;
      const h = 8 + rng() * 4.2, dx = rng() * 1.23 + .11, radius = this.detailed ? 1.36 : 1.88;
      const x1 = x + dx, z1 = z + rng() * .61;
      const direction = angle + rng() * .62, frost = rng() < .28 && this.winter;
      // The lighter rendering samples the same plants instead of reseeding.
      if (!this.detailed && index % 2) continue;
      const color = this.winter ? 0xeaac39 : 0xce6d0d;
      this.mesh.face([x - radius, 0, z], [x1, h + 1, z1], [x + radius, 0, z], color, .64, 1.1, .64);
      if (this.detailed) this.mesh.face([x, 0, z - .36], [x1, h + .85, z1], [x + .42, 0, z + .59], 0xd9901e, .46, 1.16, .64);
      const ear = ring(x1, h, z1, radius, this.detailed ? 4 : 3, direction);
      if (this.detailed) this.mesh.fan(ear, [x + .5 * dx, h - 2.45, z], 0xe99211);
      this.mesh.fan(ear, [x1 + .6, h + 3.96, z1 + .04], frost ? snow : straw, .85, 1.29);
      if (this.detailed) {
        this.mesh.face([x, .13, z], [x - .63, h * .41, z + .61], [x - 1.51, h * .86, z + .79], 0xe69725, .6, .95, 1.13);
        this.mesh.face([x1, h, z1], [x1 + .41, h + .52, z1 + .85], [x1 + 1.31, h + 1.61, z1], 0xffe888);
      }
    }
    this.vegetationEnd = this.mesh.vertexCount;
    const s = this.sign, x = this.variant === 2 ? 29 : 23, z = this.variant === 2 ? 7 : 20;
    this.sheaf(x * s, z, 1);
    this.sheaf((x - 7) * s, z + 4 + this.variation, 0);
    this.sheaf((x + 1) * s, z + 7, -1.6);
    if (this.variant === 2) this.sheaf(27 * s, 19, .45);
  }

  pasture() {
    const s = this.sign, v = this.variation;
    // Keep the fence at the back so the grazing sheep are always in front.
    const x = 20 * s, z = v * .55 - 31;
    const angle = s * (this.variant === 2 ? .4 : .51), cs = Math.cos(angle), sn = Math.sin(angle);
    for (let i = 0; i < 4; i++) {
      const u = x + (i - 1.5) * 6.3 * cs, w = z + (i - 1.5) * 6.3 * sn;
      this.shade(u, w, 6.2, 3.5);
      this.mesh.beam(u, 0, w, 2.52, 13.8, 2.52, angle, 0xa45521, .29);
      if (this.winter) this.mesh.beam(u, 13.77, w, 2.6, .75, 2.6, angle, 0xe0edf8);
    }
    for (const y of [3.45, 9.16]) this.mesh.beam(x + .78 * sn, y, z - .78 * cs, 19, 2.42, 1.48, angle, 0xe68c37, .16);
    if (this.winter) this.mesh.beam(x + .78 * sn, 11.56, z - .78 * cs, 19, .72, 1.52, angle, 0xe6f3f6);
    if (this.festive) fenceGarland(this.mesh, x, z, angle);
    this.rock(-37 * s, -7 + v, 4.1);
    this.rock(-37 * s, -1, 3.2);
    for (const [u, w, r] of [[-37,4,2.4], [-36,9,2.36], [-18,-31,3.3], [37,-8,2], [36,1,2.9]]) this.shrubs(u * s, w, r);
    this.shade(-34 * s, 0, 9, 17);
    for (let i = 0; i < (this.detailed ? 9 : 5); i++) this.wildflowers((9 + i * 1.92) * (i % 2 ? 1 : -1), 33 - i * .67, 2.51);
  }

  desert() {
    const s = this.sign;
    this.terrace(-24 * s, -12, 10.1, 24, true);
    this.terrace(-30 * s, -2, 7, 14, true);
    this.terrace(24 * s, 17, 8, 13, true);
    for (const [x, z] of [[-17,18], [8,33], [-8,-34]]) this.grass(x * s, z, 4.1, true);
  }

  // Follow the slanted, elliptical shoreline on either orientation of the desert.
  private oasisDistance(x: number, z: number) {
    const dx = x * this.sign - oasisX;
    return Math.hypot(.67 * dx, z - oasisZ - dx / 6);
  }

  // Sculpt the actual painted sand surface. Fade out at the robber's base
  // and at the rim so adjoining roads and settlements always meet the floor.
  dune(x: number, z: number) {
    const radius = Math.hypot(x, z);
    // On the coarser mesh, flatten a wider strip so no triangle crosses the water.
    const bank = this.oasisDistance(x, z) - (this.detailed ? 10 : 13.5);
    const envelope = Math.max(0, Math.min(1, (radius - 14) / 9, (41 - radius) / 11, bank / 6));
    const a = [.2, -.75, .84][this.variant];
    const u = x * Math.cos(a) + z * Math.sin(a);
    const v = -x * Math.sin(a) + z * Math.cos(a);
    const wave = Math.sin(v * .28 + Math.cos(u * .15 + this.variation));
    return envelope * (1 + wave) ** 2 * 2.56;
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
      const angle = rng() * turn, d = 32 + rng() * 5.6;
      const x = Math.cos(angle) * d, z = Math.sin(angle) * d;
      if (Math.abs(x) < 15 || Math.hypot(46.765 - Math.abs(x), 27 - Math.abs(z)) < 20.5) continue;
      if (this.festive && hex.resource === "wood" && x * this.sign > 0 && z > 18) continue;
      if (hex.resource === "wool" && Math.abs(z) < 27) continue;
      if (hex.resource === "ore" && x * this.sign < 0 && z > 0) continue;
      if (hex.resource === "brick" && Math.hypot(x * this.sign - kilnX, z - kilnZ) < 12) continue;
      if (hex.resource === "grain" && Math.hypot(x * this.sign - scarecrowX, z - scarecrowZ) < 10) continue;
      if (hex.resource === "desert" && this.oasisDistance(x, z) < 10.5) continue;
      const size = .78 + rng() * 1.49;
      if (grassland && this.detailed && i % 2) this.wildflowers(x, z, size);
      else if (this.detailed && i % 3) this.grass(x, z, size, hex.resource === "desert" || hex.resource === "grain");
      else this.rock(x, z, size, hex.resource === "ore" ? granite : stone);
    }
  }
}

export async function makeTerrain(game: CatanView, winter: boolean, detailed: boolean, signal?: AbortSignal) {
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
  const vegetation: { id: number; start: number; end: number }[] = [];
  const ridges = new Map<number, { start: number; count: number }>();
  const nuggets: TerrainWeather["nuggets"] = [];
  const mines: MineSite[] = [];
  const fieldSites: FieldSite[] = [];
  let oasis: OasisSite | undefined;
  const positions: number[] = [], uv: number[] = [];
  tiles.forEach((hex, index) => {
    const left = size * (index % columns), top = size * Math.floor(index / columns);
    ctx.drawImage(images.get(source(hex, winter))!, left, top, size, size);
    ctx.save();
    // Grade the paintings separately. Keep dark spruce forest recognisable
    // next to a sunlit lime meadow even beneath the winter snow.
    if (hex.resource === "wood" || hex.resource === "wool") {
      const forest = hex.resource === "wood";
      if (winter && detailed) {
        ctx.globalCompositeOperation = forest ? "multiply" : "source-over";
        ctx.fillStyle = forest ? "#0e775bce" : "#d4f5ea3d";
      } else {
        ctx.globalCompositeOperation = forest ? "multiply" : "overlay";
        ctx.fillStyle = forest ? (winter ? "#318474ac" : "#126865cf") : (winter ? "#c0ff3970" : "#bbff2599");
      }
      ctx.fillRect(left, top, size, size);
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.setTransform(size / 108, 0, 0, size / 108, left + size / 2, top + size / 2);
    scenery.x = hex.x;
    scenery.z = hex.y;
    const side = hex.resource === "ore" ? mineSide(hex, tiles) : undefined;
    const field = new Landscape(scenery, ctx, [game.id, hex.q, hex.r].join("/"), groundVariant(hex), winter, detailed, side);
    const first = scenery.vertexCount;
    field.decorate(hex);
    if (hex.resource === "ore") mines.push({ x: hex.x, z: hex.y, side: field.sign });
    if (hex.resource === "brick" || hex.resource === "grain") {
      const clay = hex.resource === "brick";
      fieldSites.push({ id: hex.id, kind: hex.resource, side: field.sign,
        x: hex.x + (clay ? kilnX : scarecrowX) * field.sign, z: hex.y + (clay ? kilnZ : scarecrowZ) });
    }
    if (hex.resource === "desert") oasis = { x: hex.x + oasisX * field.sign, z: hex.y + oasisZ, side: field.sign };
    if (field.nugget) {
      const [x, y, z] = field.nugget;
      nuggets.push({ hexId: hex.id, x: hex.x + x, y, z: hex.y + z });
    }
    if (field.vegetationEnd) vegetation.push({ id: hex.id, start: first, end: field.vegetationEnd });
    const start = scenery.vertexCount;
    field.ridge(hex);
    if (scenery.vertexCount > start) ridges.set(hex.id, { start, count: scenery.vertexCount - start });
    ctx.restore();

    const rim = (radius: number, y: number) => ring(0, y, 0, radius, 6, -Math.PI / 6);
    const ground = rim(51.5, 0), shoulder = rim(53.55, -.57), cliff = rim(54, -1.7);
    scenery.strip(rim(54, -10), cliff, winter ? 0x6989a7 : 0x9e562e, .35);
    scenery.strip(cliff, shoulder, winter ? 0xc3ddf2 : 0xe99234, .68);
    scenery.strip(shoulder, ground, winter ? 0xf1fbff : 0xffd26d);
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
  const { geometry: relief, points } = scenery.finish();
  const windField = new Uint8BufferAttribute(points.count, 1);
  for (const { id, start, end } of vegetation) windField.array.fill(id + 1, start, end);
  relief.setAttribute("windField", windField);
  const detail = new Mesh(relief, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
  const weather = installWeather(base.material, detail.material);
  weather.nuggets.push(...nuggets);
  base.receiveShadow = detail.receiveShadow = detail.castShadow = detailed;
  terrain.add(base, detail);
  // The scenery remains one draw call. Collapse the occupied ridge's triangles
  // and keep just that slice of positions for restoring it on the next move.
  let hidden: { id: number; offset: number; saved: Float32Array } | undefined;
  function setRobber(id: number) {
    if (hidden?.id === id) return;
    if (hidden) {
      points.array.set(hidden.saved, hidden.offset);
      points.addUpdateRange(hidden.offset, hidden.saved.length);
      points.needsUpdate = true;
      hidden = undefined;
    }
    const ridge = ridges.get(id);
    if (!ridge) return;
    const offset = ridge.start * 3, end = offset + ridge.count * 3;
    hidden = { id, offset, saved: new Float32Array(points.array.subarray(offset, end)) };
    points.array.fill(0, offset, end);
    points.addUpdateRange(offset, end - offset);
    points.needsUpdate = true;
  }
  setRobber(game.robberHex);
  return Object.assign(terrain, { setRobber, weather, mines, oasis, fieldSites });
}
