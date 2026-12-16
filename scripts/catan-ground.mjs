// Rebuild the 36 original ground paintings with: node scripts/catan-ground.mjs
// sharp is used only to encode the finished RGB pixels. No source artwork is needed.
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const folder = new URL("../public/catan/ground/", import.meta.url);
await mkdir(folder, { recursive: true });
const size = 384;
const palettes = {
  wood: ["1d4431", "3e682e", "81a23d", "c4c453", "ddae63"],
  wool: ["4f762e", "79a83e", "acca50", "dedf6f", "d9ba72"],
  brick: ["853b2a", "bd5130", "db7243", "f9a865", "b45b35"],
  grain: ["986127", "d58a26", "f6b942", "ffe884", "e2ad59"],
  ore: ["3e4a57", "697481", "939897", "c3c0ac", "7c744f"],
  desert: ["c4773e", "dda35f", "f0c77e", "ffdfa4", "e2ab6a"],
};
const rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
const clamp = t => Math.max(0, Math.min(1, t));
const fade = t => t * t * (3 - 2 * t);
const curve = t => fade(clamp(t));
const blend = (a, b, t) => a + t * (b - a);
const mix = (a, b, t) => a.map((v, i) => blend(v, b[i], t));
const snowShadow = rgb("8ea9ba"), snowLight = rgb("fbfcf8");

function paint(field, variant, winter) {
  let seed = 9841 * (Object.keys(palettes).indexOf(field) + 1) + 9151 * variant;
  const rand = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296;
  const colors = palettes[field].map(rgb);
  const bytes = new Uint8ClampedArray(size * size * 3);
  const grid = Float32Array.from({ length: 65536 }, rand);
  const val = (x, y) => grid[(x & 255) + (y & 255) * 256];
  function noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const u = fade(x - ix), v = fade(y - iy);
    return blend(blend(val(ix, iy), val(ix + 1, iy), u), blend(val(ix, iy + 1), val(ix + 1, iy + 1), u), v);
  }

  // Local coordinates cover a 108 × 108 square. Natural brush grain and shape
  // are independent of the snow mask so the seasons share the same landmarks.
  const wind = [0.2, -0.75, 0.84][variant];
  const cs = Math.cos(wind), sn = Math.sin(wind);
  function surface(x, y) {
    const u = cs * x + sn * y, v = -sn * x + cs * y;
    const warp = noise(x * .046, y * .04) - .5;
    const h = noise(x * .025 + 92, y * .025 + 32);
    const rough = noise(u * .13, v * .16) - .5;
    const grain = noise(u * .57, v * 1.48) - .5;
    const rim = curve((Math.hypot(x, y) - 16) / 32);
    const trail = curve(1.7 - Math.abs(u - 8 * Math.sin(v * .105 + variant) - 5 * warp + 12) / 4);
    let scalar = .56 + (h - .5) * .43 + warp * .26 + rough * .18 + grain * .18 - rim * .14;
    let accent = 0;
    switch (field) {
      case "wood":
        scalar += .14 - rim * .22;
        accent = trail * (.36 + grain * .4);
        break;
      case "wool":
        scalar += Math.sin(v * .29 + warp) * .05;
        accent = trail * .23;
        break;
      case "grain": {
        const row = Math.sin(u * 1.56 + v * v * .008 + warp * .9);
        scalar += row * .155 + Math.sin(u * 3.12 + v * v * .016) * .056;
        accent = Math.max(trail, curve((21 - Math.hypot(x, y)) * .2)) * .77;
        break;
      }
      case "brick":
        scalar += Math.cos((v + 14 * warp + 6 * rough) * .55) * .08;
        accent = curve(1 - Math.abs(rough) * 17) * .46;
        break;
      case "ore": {
        const seam = noise((u + 8 * warp + 2 * rough) * .1, (v + 3 * rough) * .065) * 2 - 1;
        scalar += .11 * Math.sign(seam) - .18 * curve(1 - Math.abs(seam) * 4);
        accent = curve((warp + h - .72) * 2.5);
        break;
      }
      case "desert": {
        const ripple = 3 * Math.sin(.09 * u + .05 * v) + v * 2.2 + 1.5 * warp;
        scalar = .61 + .15 * Math.sin(v * .28 + 1.44 * warp) + .048 * Math.sin(ripple) + .035 * grain + .07 * rough;
      }
    }
    const tone = clamp(scalar) * 2.999;
    const base = mix(colors[Math.floor(tone)], colors[Math.floor(tone) + 1], tone % 1);
    let color = mix(base, colors[4], accent);
    if (winter) {
      const snow = curve((noise(u * .044 + 62, v * .049) + .29 * rough + .08 * grain + rim * .18 - (field === "desert" ? .75 : .59)) * 4.5);
      const ice = mix(snowShadow, snowLight, clamp(.67 + warp * .32 + .3 * rough + grain * .23));
      color = mix(mix(color, snowShadow, field === "desert" ? .29 : .13), ice, snow);
    }
    return color;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = surface(108 * x / size - 54, 108 * y / size - 54);
    const speckle = (rand() - .5) * 13;
    for (let n = 0; n < 3; n++) bytes[(y * size + x) * 3 + n] = c[n] + speckle;
  }

  // Dabs of pigment over the wash. Each stone or petal has its own direction.
  function dab(x, y, a, b, angle, pigment, opacity) {
    const c = Math.cos(angle), s = Math.sin(angle), r = Math.max(a, b) + 1;
    for (let j = Math.max(0, Math.floor(y - r)); j <= Math.min(size - 1, y + r); j++) {
      for (let i = Math.max(0, Math.floor(x - r)); i <= Math.min(size - 1, x + r); i++) {
        const u = (i - x) * c - (j - y) * s, v = (i - x) * s + (j - y) * c;
        const alpha = clamp((1 - (u / a) ** 2 - (v / b) ** 2) * 2) * opacity;
        const idx = (j * size + i) * 3;
        for (let n = 0; n < 3; n++) bytes[idx + n] = blend(bytes[idx + n], pigment[n], alpha);
      }
    }
  }
  const grass = field === "wood" || field === "wool", arid = field === "desert";
  const flowers = ["fffcdf", "fdd948", "faf2d0", "feada2"].map(rgb);
  for (let i = 0; i < (arid ? 900 : 5000); i++) {
    const x = rand() * size, y = rand() * size;
    const stone = field === "ore" || field === "brick" || arid;
    const leaf = grass && i % 45 === 0;
    const a = .65 + Math.pow(rand(), 3) * (arid ? 2 : 4.5);
    const b = (.46 + rand() * .28) * a;
    const angle = stone ? rand() * Math.PI : grass ? rand() * 3 : wind + 1.5 + rand() * .45;
    const bright = winter && bytes[(Math.floor(y) * size + Math.floor(x)) * 3 + 2] > 157;
    const hue = bright ? snowLight : leaf ? flowers[i % 4] : colors[rand() > .36 ? 3 : 1];
    if (stone || leaf) dab(x + .55, y + 1.1, a, b, angle, bright ? snowShadow : colors[0], .56);
    dab(x, y, a, b, angle, hue, leaf ? 1 : .22 + rand() * .45);
  }
  return Buffer.from(bytes);
}

for (const season of ["classic", "winter"]) for (const field of Object.keys(palettes)) for (let i = 0; i < 3; i++) {
  await sharp(paint(field, i, season === "winter"), { raw: { width: size, height: size, channels: 3 } })
    .jpeg({ quality: 87, mozjpeg: true }).toFile(fileURLToPath(new URL(season + "-" + field + "-" + i + ".jpg", folder)));
}
