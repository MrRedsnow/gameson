import { Children, isValidElement, type ReactNode, type SVGProps } from "react";
import { RESOURCES, type Harbor, type Hex } from "@/lib/catan";
import type { CatanBuildingStyle } from "@/lib/catan-rewards";
import { BUILDING_ART } from "../building-art";
import {
  BLUE_ROOF_COLUMN, BUILDING_ATLAS_COLUMNS, BUILDING_WALLS, DESIGN_INK, DESIGN_TINTS, ROOF_SNOW, ROOF_TINTS, TERRAIN_CELLS, WALL_LIGHTNESS,
} from "../landscape";
import { cargoVessel } from "../cargo-art";
import { numberBackdropCanvas } from "../number-backdrop";
import { numberBaseline } from "../number-label";
import { resourceIconArtwork } from "../resource-icon";
import type { Painter } from "./types";

type Context = CanvasRenderingContext2D;
type Crop = { x: number; y: number; width: number; height: number };
type Images = { terrain: HTMLImageElement; pasture: HTMLImageElement; robber: HTMLImageElement; pier: HTMLImageElement; boats: HTMLImageElement };
const NUMBER_FONT = '700 29px Georgia,"Times New Roman",serif';
const UI_FONT = "Arial,Helvetica,sans-serif";

function surface(width: number, height: number, read = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: read });
  if (!ctx) throw new Error("Missing map artwork canvas");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}

// One upload for all numbers, plaques, selection symbols and harbor art.
// Each crop has a transparent gutter so bilinear sampling cannot borrow a
// neighbor's paint. The canvas is discarded after the synchronous upload.
class ArtworkSheet {
  private entries: { crop: Crop; scale: number; paint: (ctx: Context) => void }[] = [];

  add(width: number, height: number, paint: (ctx: Context) => void, scale = 6) {
    const crop = { x: 0, y: 0, width: width * scale, height: height * scale };
    this.entries.push({ crop, scale, paint });
    return crop;
  }

  upload(p: Painter) {
    const width = 2048, padding = 6;
    let x = padding, y = padding, rowHeight = 0;
    this.entries.sort((a, b) => b.crop.height - a.crop.height);
    for (const { crop } of this.entries) {
      if (x + crop.width + padding > width) {
        y += rowHeight + padding * 2;
        x = padding;
        rowHeight = 0;
      }
      crop.x = x;
      crop.y = y;
      x += crop.width + padding * 2;
      rowHeight = Math.max(rowHeight, crop.height);
    }
    const ctx = surface(width, y + rowHeight + padding);
    for (const { crop, scale, paint } of this.entries) {
      ctx.save();
      ctx.translate(crop.x + crop.width / 2, crop.y + crop.height / 2);
      ctx.scale(scale, scale);
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.textAlign = "center";
      paint(ctx);
      ctx.restore();
    }
    const sprite = p.texture(ctx.canvas);
    ctx.canvas.width = 0;
    return sprite;
  }
}

// Reuse the same path, ellipse and circle artwork as the resource hand. Only
// the five icons are traversed, once at atlas creation, never during a frame.
function resourcePaths(ctx: Context, nodes: ReactNode) {
  Children.forEach(nodes, node => {
    if (!isValidElement<SVGProps<SVGElement>>(node)) return;
    const { fill, stroke, strokeWidth, d, cx, cy, r, rx, ry, children } = node.props;
    ctx.save();
    if (fill) ctx.fillStyle = fill;
    if (stroke) ctx.strokeStyle = stroke;
    if (strokeWidth) ctx.lineWidth = Number(strokeWidth);
    if (children) resourcePaths(ctx, children);
    else {
      const path = d ? new Path2D(d) : new Path2D();
      if (r || rx) path.ellipse(Number(cx), Number(cy), Number(r ?? rx), Number(r ?? ry), 0, 0, Math.PI * 2);
      ctx.fill(path);
      ctx.stroke(path);
    }
    ctx.restore();
  });
}

function plaque(ctx: Context, shape: Path2D, resource: Harbor["resource"]) {
  ctx.fillStyle = "rgba(19,43,50,.78)";
  ctx.fill(shape);
  if (resource !== "any") {
    ctx.translate(1, -15);
    ctx.scale(.5, .5);
    ctx.fillStyle = ctx.strokeStyle = "transparent";
    resourcePaths(ctx, resourceIconArtwork(resource));
  }
}

function label(ctx: Context, text: string, size: number, weight = 400) {
  ctx.fillStyle = "#fff";
  ctx.font = `${weight} ${size}px ${UI_FONT}`;
  ctx.fillText(text, 0, 5);
}

export function mapSymbols(p: Painter, images: Images) {
  const sheet = new ArtworkSheet();
  const digits = new Map<number, { width: number; height: number; normal: Crop; hit: Crop }>();
  const discs = new Map<Hex["resource"], Crop>();
  const plaques = new Map<Harbor["resource"], Crop>();
  const shape = new Path2D("M-15-17h30a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4h-30a4 4 0 0 1-4-4v-26a4 4 0 0 1 4-4Z");
  // Measure the actual platform font. Close crops leave room for eight
  // texture pixels per map unit even with both normal and roll-hit faces.
  const font = surface(1, 1);
  font.font = NUMBER_FONT;
  font.textAlign = "center";
  for (let n = 2; n <= 12; n++) {
    if (n === 7) continue;
    const metrics = font.measureText(String(n));
    const width = Math.ceil(2 * Math.max(metrics.actualBoundingBoxLeft, metrics.actualBoundingBoxRight) + 6) || (n < 10 ? 28 : 44);
    const height = Math.ceil(metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent + 6) || 36;
    const digit = (stroke: number) => sheet.add(width, height, ctx => {
      const offset = numberBaseline(NUMBER_FONT, n);
      ctx.font = NUMBER_FONT;
      ctx.fillStyle = "#fff1d7";
      ctx.strokeStyle = "#1c2922";
      ctx.lineWidth = stroke;
      ctx.strokeText(String(n), 0, offset);
      ctx.fillText(String(n), 0, offset);
    }, 8);
    digits.set(n, { width, height, normal: digit(1.2), hit: digit(2.5) });
  }
  for (const resource of RESOURCES) {
    const pasture = resource === "wool";
    const image = numberBackdropCanvas(TERRAIN_CELLS[resource], pasture ? images.pasture : images.terrain, pasture);
    if (image) discs.set(resource, sheet.add(44, 44, ctx => ctx.drawImage(image, -22, -22, 44, 44), 2));
    plaques.set(resource, sheet.add(42, 38, ctx => plaque(ctx, shape, resource)));
  }
  plaques.set("any", sheet.add(42, 38, ctx => plaque(ctx, shape, "any")));
  const anchor = sheet.add(16, 16, ctx => {
    ctx.scale(14 / 24, 14 / 24);
    ctx.translate(-12, -12);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#fff";
    ctx.stroke(new Path2D("M12 6v16M19 13l2-1a9 9 0 0 1-18 0l2 1M9 11h6M14 4a2 2 0 1 1-4 0a2 2 0 1 1 4 0"));
  });
  const courses = ["2:1", "3:1"].map(text => sheet.add(32, 20, ctx => label(ctx, text, 15, 600)));
  const glow = sheet.add(64, 60, ctx => {
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "#fff";
    ctx.shadowBlur = 24;
    ctx.fill(shape);
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fill(shape);
  });
  const boats = Array.from({ length: 6 }, (_, index) => sheet.add(44, 44, ctx => {
    const w = images.boats.naturalWidth / 3, h = images.boats.naturalHeight / 2;
    ctx.drawImage(images.boats, index % 3 * w, Math.floor(index / 3) * h, w, h, -22, -22, 44, 44);
  }, 8));
  const vessel = (style: "merchant" | "royal") => sheet.add(44, 44, ctx => {
    ctx.scale(1.15, 1.15);
    for (const [fill, d] of cargoVessel(style, false)) {
      ctx.fillStyle = fill;
      ctx.fill(new Path2D(d));
    }
  });
  const specialBoats = { merchant: vessel("merchant"), royal: vessel("royal") };
  const pier = sheet.add(44, 44, ctx => ctx.drawImage(images.pier, 0, 0, images.pier.naturalWidth / 2, images.pier.naturalHeight, -22, -22, 44, 44), 8);
  const robber = sheet.add(32, 32, ctx => ctx.drawImage(images.robber, -16, -16, 32, 32), 10);
  const lock = sheet.add(18, 18, ctx => {
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, Math.PI * 2);
    ctx.fillStyle = "#172d33";
    ctx.strokeStyle = "#ddc597";
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#fff1d7";
    ctx.stroke(new Path2D("M-2-1v-2a2 2 0 0 1 4 0v2M-3.25-1h6.5v5.25h-6.5z"));
  });
  const blocked = sheet.add(108, 108, ctx => {
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (i - .5) * Math.PI / 3;
      ctx.lineTo(54 * .91 * Math.cos(angle), 54 * .91 * Math.sin(angle));
    }
    ctx.fillStyle = "#11262d";
    ctx.fill();
  }, 2);
  const choice = sheet.add(100, 100, ctx => {
    ctx.beginPath();
    ctx.arc(0, 0, 46, 0, Math.PI * 2);
    ctx.lineCap = "butt";
    ctx.strokeStyle = "#fff5c3";
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 6]);
    ctx.stroke();
  }, 4);
  const plus = sheet.add(24, 24, ctx => label(ctx, "+", 18));
  const check = sheet.add(24, 24, ctx => label(ctx, "✓", 18));
  const previewCheck = sheet.add(24, 24, ctx => {
    ctx.translate(0, -5);
    label(ctx, "✓", 13);
  });
  return { sprite: sheet.upload(p), digits, discs, plaques, courses, anchor, glow, boats, specialBoats, pier, robber, lock, blocked, choice, plus, check, previewCheck };
}

// Match landscape.tsx's sRGB component transfer and roof mask once for the
// atlas. Derive the source crop from the actual size (443.5 pixels per cell).
const WALL_TABLE = WALL_LIGHTNESS.split(" ").map(Number);
const WALL_CHANNEL = Uint8ClampedArray.from({ length: 256 }, (_, value) => {
  const pos = value * (WALL_TABLE.length - 1) / 255;
  const left = Math.min(Math.floor(pos), WALL_TABLE.length - 2);
  return 255 * (WALL_TABLE[left] + (pos - left) * (WALL_TABLE[left + 1] - WALL_TABLE[left]));
});

export function mapBuildings(p: Painter, image: HTMLImageElement, winter: boolean, colors: number[], style: CatanBuildingStyle) {
  const size = 444, gutter = 6, pitch = size + gutter * 2;
  // Seats and their colors are fixed for the lifetime of a game. Allocate
  // both pieces for every seat, including any not built yet.
  const rows = Math.ceil(colors.length / BUILDING_ATLAS_COLUMNS);
  const columns = Math.ceil(colors.length / rows);
  const originals = style === "classic" ? colors.filter(color => color < BUILDING_ATLAS_COLUMNS) : [];
  const tints = style === "classic" ? colors.filter(color => color >= BUILDING_ATLAS_COLUMNS) : colors;
  if (tints.length && !originals.includes(BLUE_ROOF_COLUMN)) originals.push(BLUE_ROOF_COLUMN);
  const cell = (index: number, row: number): Crop => ({
    x: index % columns * pitch + gutter,
    y: (2 * Math.floor(index / columns) + row) * pitch + gutter,
    width: size, height: size,
  });
  const canvas = surface(pitch * columns, 2 * rows * pitch, true);
  const patch = surface(size, size, true);
  const sourceWidth = image.naturalWidth / BUILDING_ATLAS_COLUMNS;
  const sourceHeight = image.naturalHeight / 2;
  const crops: Crop[][] = [];
  for (const [row, kind] of (["settlement", "city"] as const).entries()) {
    const design = style === "classic" ? null : BUILDING_ART[style][kind];
    const walls = new Path2D(BUILDING_WALLS[kind].join(" "));
    const snow = new Path2D(design?.snow ?? ROOF_SNOW[kind]);
    const cells: Crop[] = [];
    colors.forEach((color, i) => { cells[color] = cell(i, row); });
    crops.push(cells);
    // When blue isn't in play, its source can use the first tint's slot.
    for (const color of originals) {
      const { x, y } = cells[color] ?? cells[tints[0]];
      if (design) {
        const { frame } = design;
        patch.clearRect(0, 0, size, size);
        patch.drawImage(image, design.x, design.y, design.width, design.height,
          frame.x * size / 100, frame.y * size / 100, frame.width * size / 100, frame.height * size / 100);
        canvas.drawImage(patch.canvas, x, y);
        // Bake one ink edge into the source before deriving the player colors.
        patch.globalCompositeOperation = "source-in";
        patch.fillStyle = DESIGN_INK;
        patch.fillRect(0, 0, size, size);
        patch.globalCompositeOperation = "source-over";
        canvas.globalCompositeOperation = "destination-over";
        for (const dx of [-8, 0, 8]) for (const dy of [-8, 0, 8]) canvas.drawImage(patch.canvas, x + dx, y + dy);
        canvas.globalCompositeOperation = "source-over";
        continue;
      }
      canvas.drawImage(image, color * sourceWidth, row * sourceHeight, sourceWidth, sourceHeight, x, y, size, size);
      const pixels = canvas.getImageData(x, y, size, size);
      const data = pixels.data;
      for (let i = 0; i < data.length; i += 4) {
        data[i] = WALL_CHANNEL[data[i]];
        data[i + 1] = WALL_CHANNEL[data[i + 1]];
        data[i + 2] = WALL_CHANNEL[data[i + 2]];
      }
      patch.putImageData(pixels, 0, 0);
      canvas.save();
      canvas.translate(x, y);
      canvas.scale(size / 100, size / 100);
      canvas.clip(walls);
      canvas.drawImage(patch.canvas, 0, 0, 100, 100);
      canvas.restore();
    }
    if (tints.length) {
      const blue = cells[BLUE_ROOF_COLUMN] ?? cells[tints[0]];
      const original = canvas.getImageData(blue.x, blue.y, size, size);
      const tinted = canvas.createImageData(size, size);
      for (const color of tints) {
        const matrix = (design ? DESIGN_TINTS : ROOF_TINTS)[color].split(" ").map(Number);
        const src = original.data, dst = tinted.data;
        dst.set(src);
        for (let i = 0; i < src.length; i += 4) {
          const mask = Math.min(1, 6 * (src[i + 2] - src[i]) / 255 - .22);
          if (mask <= 0 || !src[i + 3]) continue;
          for (let channel = 0; channel < 3; channel++) {
            const value = Math.min(255, matrix[channel * 5 + 1] * src[i + 1] + matrix[channel * 5 + 2] * src[i + 2]);
            dst[i + channel] = src[i + channel] * (1 - mask) + mask * value;
          }
        }
        canvas.putImageData(tinted, cells[color].x, cells[color].y);
      }
    }
    if (winter) for (const color of colors) {
      const { x, y } = cells[color];
      canvas.save();
      canvas.translate(x, y);
      canvas.scale(size / 100, size / 100);
      canvas.lineJoin = "round";
      canvas.lineWidth = .65;
      canvas.fillStyle = "rgba(241,242,238,.93)";
      canvas.strokeStyle = "#c6c9c9";
      canvas.fill(snow);
      canvas.stroke(snow);
      canvas.restore();
    }
  }
  const sprite = p.texture(canvas.canvas);
  canvas.canvas.width = patch.canvas.width = 0;
  return { sprite, crops };
}
