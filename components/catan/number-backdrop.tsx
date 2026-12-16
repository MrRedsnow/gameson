import { useEffect, useState } from "react";
import type { Resource } from "@/lib/catan";

type Terrain = Resource | "desert";
type TerrainCells = Record<Terrain, readonly [number, number]>;
type Backdrops = Partial<Record<Terrain, string>>;
const RADIUS = 22;
const SCALE = 2;
const TERRAIN_SIZE = 108;
const TINT = "#273331";
const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
const backdropCache = new Map<string, Promise<string | null>>();

function loadImage(src: string) {
  const saved = imageCache.get(src);
  if (saved) return saved;
  const pending = new Promise<HTMLImageElement | null>((resolve) => {
    const image = new Image();
    const finish = (value: HTMLImageElement | null) => {
      image.onload = null; image.onerror = null;
      resolve(value);
    };
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
  imageCache.set(src, pending);
  return pending;
}

/** One cell's shared artwork is small enough to use directly as a texture. */
export function numberBackdropCanvas(cell: readonly [number, number], image: HTMLImageElement, pasture: boolean) {
  const terrain = document.createElement("canvas");
  terrain.width = terrain.height = TERRAIN_SIZE * SCALE;
  const context = terrain.getContext("2d");
  if (!context || !("filter" in context)) return null;
  context.filter = `blur(${1.2 * SCALE}px)`;
  if (!context.filter.startsWith("blur(")) return null;
  const cellWidth = image.naturalWidth / (pasture ? 1 : 3);
  const cellHeight = image.naturalHeight / (pasture ? 1 : 2);
  // Rasterize once per terrain, with the full cell as blur padding. Zoom and
  // pan subsequently paint a small static PNG, without any live filter.
  context.drawImage(image, pasture ? 0 : cell[0] * cellWidth, pasture ? 0 : cell[1] * cellHeight, cellWidth, cellHeight, 0, 0, terrain.width, terrain.height);
  context.filter = "none";
  context.globalAlpha = .88;
  context.fillStyle = TINT;
  context.fillRect(0, 0, terrain.width, terrain.height);
  const output = document.createElement("canvas");
  const diameter = RADIUS * 2 * SCALE;
  output.width = output.height = diameter;
  const result = output.getContext("2d");
  if (!result) return null;
  const offset = (terrain.width - diameter) / 2;
  const center = diameter / 2;
  result.beginPath();
  result.arc(center, center, center, 0, Math.PI * 2);
  result.clip();
  result.drawImage(terrain, offset, offset, diameter, diameter, 0, 0, diameter, diameter);
  // Matte stone mottling is baked into the same small PNG, never a live filter.
  const light = result.createLinearGradient(0, 0, diameter, diameter);
  light.addColorStop(0, "rgba(235,229,207,.09)");
  light.addColorStop(.48, "rgba(235,229,207,0)");
  light.addColorStop(1, "rgba(9,24,24,.13)");
  result.fillStyle = light;
  result.fillRect(0, 0, diameter, diameter);
  return output;
}

function rasterBackdrop(cell: readonly [number, number], src: string, pasture: boolean) {
  const key = `${src}:${cell.join(",")}`;
  const saved = backdropCache.get(key);
  if (saved) return saved;
  const pending = (async () => {
    const image = await loadImage(src);
    return image ? numberBackdropCanvas(cell, image, pasture)?.toDataURL("image/png") ?? null : null;
  })().catch(() => null);
  backdropCache.set(key, pending);
  return pending;
}

export function NumberBackdropDefinitions({ id, cells, terrainSrc, pastureSrc }: { id: string; cells: TerrainCells; terrainSrc: string; pastureSrc?: string }) {
  const [ready, setReady] = useState<{ cells: TerrainCells; terrainSrc: string; pastureSrc?: string; images: Backdrops } | null>(null);
  useEffect(() => {
    let mounted = true;
    void Promise.all(Object.entries(cells).map(async ([resource, cell]) => {
      const pasture = resource === "wool" ? pastureSrc : undefined;
      return [resource, await rasterBackdrop(cell, pasture ?? terrainSrc, Boolean(pasture))] as const;
    }))
      .then((entries) => {
        if (mounted) setReady({ cells, terrainSrc, pastureSrc, images: Object.fromEntries(entries.filter((entry) => entry[1])) as Backdrops });
      });
    return () => { mounted = false; };
  }, [cells, terrainSrc, pastureSrc]);
  const images = ready?.cells === cells && ready.terrainSrc === terrainSrc && ready.pastureSrc === pastureSrc ? ready.images : {};
  return <>
    {Object.keys(cells).map((resource) => <g key={resource} id={`${id}-number-backdrop-${resource}`}>
      {images[resource as Terrain]
        ? <image href={images[resource as Terrain]} x={-RADIUS} y={-RADIUS} width={RADIUS * 2} height={RADIUS * 2} />
        : <circle r={RADIUS} fill={TINT} fillOpacity=".94" />}
      <circle r={RADIUS} fill="none" stroke="#b4b6a1" strokeOpacity=".42" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
    </g>)}
  </>;
}

export function NumberBackdrop({ id, resource, x, y, mirrored = false }: { id: string; resource: Terrain; x: number; y: number; mirrored?: boolean }) {
  return <use className="catan-number-backdrop" href={`#${id}-number-backdrop-${resource}`} transform={`translate(${x} ${y})${mirrored ? " scale(-1 1)" : ""}`} pointerEvents="none" aria-hidden="true" />;
}
