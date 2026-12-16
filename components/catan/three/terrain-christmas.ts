import { ring, turn, type Point, type Scenery } from "./terrain-model";

const berry = 0xd60d32, gold = 0xffbb29, ivory = 0xffefb2;
const spruce = [0x004c40, 0x087156, 0x098158, 0x02634b, 0x013f39];
const frost = [0xf8fdff, 0xcbe4f3, 0xfffdf3, 0xe9f9ff];

// All ornaments are baked into the same coloured facets as the landscape.
function bauble(mesh: Scenery, [x, y, z]: Point, radius: number, paint: number) {
  const waist = ring(x, y, z, radius, 6);
  mesh.fan(waist, [x, y - radius, z], paint, 1.24, .45);
  mesh.fan(waist, [x - .16 * radius, y + radius, z], paint, 1.24, 2.4);
}

// Tilt a folded five-point star towards the camera, with a bright central
// ridge and amber edges that stay readable when the island is zoomed out.
function star(mesh: Scenery, x: number, y: number, z: number) {
  const outline = Array.from({ length: 10 }, (_, i): Point => {
    const a = i * turn / 10, r = i % 2 ? 2.75 : 5.85;
    return [x + Math.sin(a) * r, y + Math.cos(a) * r * .78, z - Math.cos(a) * r * .63];
  });
  mesh.fan(outline, [x, y + 1.35, z + 1.65], [0xffa00e, 0xffde55], 1.18, 2.1);
  mesh.fan(outline, [x, y - 1.35, z - 1.65], 0xce6818);
}

export function christmasFir(mesh: Scenery, x: number, z: number, height: number, variant: number) {
  mesh.strip(ring(x, 0, z, 2.1, 7), ring(x, 14, z, 1.65, 7), 0x85402a);
  for (let tier = 0; tier < 4; tier++) {
    const y = 7 + tier * (height - 17) / 3;
    const radius = 10.9 - tier * 1.94;
    const tip: Point = [x, tier === 3 ? height : y + 16, z];
    const phase = .21 * variant + tier * .38;
    const skirt = ring(x, y, z, radius, 24, phase);
    const snowLine = skirt.map(([u, , w], i): Point => {
      const t = i % 3 === 0 ? .22 : .39;
      if (i % 2) skirt[i] = [x + (u - x) * .85, y + 1.37, z + (w - z) * .85];
      return [u + (x - u) * t, y + (tip[1] - y) * t, w + (z - w) * t];
    });
    mesh.fan(skirt, [x, y + .8, z], 0x004630);
    mesh.strip(skirt, snowLine, spruce, .82, 1.22);
    mesh.fan(snowLine, tip, frost, .94, 1.2);

    // Low arcs of gold thread, with glass ornaments hung between the lights.
    const wire = ring(x, y, z, radius * .99, 24, phase);
    for (let i = 0; i < wire.length; i++) wire[i][1] += .5 + 1.1 * Math.cos(i * turn / 6);
    mesh.strip(wire, wire.map(([u, v, w]) => [u, v + .44, w]), gold, 1.4);
    for (let i = 0; i < wire.length; i += 2) {
      const [u, v, w] = wire[i];
      if (i % 6 === 0) bauble(mesh, [u, v, w], .78, ivory);
      else bauble(mesh, [u, v - .65, w], 1.48 - tier * .13, (i + tier + variant) % 3 === 0 ? gold : berry);
    }
  }
  star(mesh, x, height + 3.2, z);
}

export function present(mesh: Scenery, x: number, z: number, width: number, angle: number, paper: number, ribbon: number) {
  const height = width * .8, depth = width * .89, band = width * .195;
  mesh.beam(x, 0, z, width, height, depth, angle, paper, .2);
  mesh.beam(x, height - 1.35, z, width + .48, 1.47, depth + .48, angle, paper, .23);
  mesh.beam(x, 0, z, width + .56, height + .18, band, angle, ribbon);
  mesh.beam(x, 0, z, band, height + .25, depth + .56, angle, ribbon);
  // Two looped strips meet at the knot, rotated with the parcel.
  const cs = Math.cos(angle), sn = Math.sin(angle);
  for (const sign of [-1, 1]) {
    const loop = (edge: number) => Array.from({ length: 8 }, (_, i): Point => {
      const a = turn * i / 8;
      const u = sign * width * .15 * (1 + Math.cos(a));
      const v = edge * band * .42;
      return [x + u * cs - v * sn, height + .95 + Math.abs(u) * .39 + .93 * Math.sin(a), z + u * sn + v * cs];
    });
    mesh.strip(loop(-1), loop(1), ribbon, 1.4);
  }
  bauble(mesh, [x, height + 1, z], 1.03, ribbon);
}

export function fenceGarland(mesh: Scenery, x: number, z: number, angle: number) {
  const cs = Math.cos(angle), sn = Math.sin(angle);
  for (let i = -8; i <= 8; i++) {
    const u = x + i * 1.15 * cs - 1.9 * sn, w = z + i * 1.15 * sn + 1.9 * cs;
    const y = 10.7 + 1.48 * Math.cos(i * Math.PI / 4);
    bauble(mesh, [u, y, w], 1.62, spruce[(i + 8) % spruce.length]);
    if (i % 2 === 0) bauble(mesh, [u - sn, y + .25, w + cs], i % 4 ? .88 : 1.23, i % 4 ? gold : berry);
  }
}
