import type { CatanView } from "@/lib/catan";
import type { BoardCameraFrame } from "@/lib/catan-camera";
import type { AmbientKind } from "@/lib/catan-ambient";
import type { HarborLayout } from "@/lib/catan-harbor";
import type { CatanBuildingStyle, CatanShipStyle } from "@/lib/catan-rewards";
import type { BoardMode } from "../board";

type Rect = { x: number; y: number; width: number; height: number };
export type MapState = {
  game: CatanView;
  bounds: Rect;
  ports: HarborLayout[];
  buildingStyle: CatanBuildingStyle;
  shipStyle?: CatanShipStyle;
  mode: BoardMode;
  disabled: boolean;
  choices: number[];
  selected: number | null;
  winter: boolean;
  ambient: boolean;
  water: boolean;
  previewKind?: AmbientKind;
  previewAtmosphere: boolean;
  baseline: number;
  visible: boolean;
  menuOpen: boolean;
};
export type MapFrame = BoardCameraFrame & {
  now: number;
  reduced: boolean;
  interacting: boolean;
  busy: boolean;
  viewport: Rect;
  screenWidth: number;
  screenHeight: number;
  centerX: number;
  centerY: number;
};
export type Sprite = { width: number; height: number; texture: WebGLTexture };
export type Painter = {
  image(src: string): Promise<HTMLImageElement>;
  texture(source: HTMLCanvasElement | HTMLImageElement): Sprite;
  release(sprite: Sprite): void;
  terrain(sprite: Sprite, x: number, y: number, width: number, crop: Rect, blocked: boolean): void;
  land(inside: boolean | null): void;
  // Center in world space, negative size mirrors, rotation in radians. Crop in texture pixels.
  sprite(sprite: Sprite, x: number, y: number, w: number, h: number, angle?: number, opacity?: number, crop?: Rect, tint?: string): void;
  // Colors use #rgb, #rrggbb, #rrggbbaa.
  // Optional start/end slopes clip adjoining strokes along the corner bisector.
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: string, opacity?: number, endColor?: string, joinStart?: number, joinEnd?: number): void;
  // Filled by default. Supply stroke for a ring centered on the given radius.
  circle(x: number, y: number, radius: number, color: string, opacity?: number, stroke?: number, radiusY?: number): void;
};
export type MapEffects = {
  roll?: { hits: Set<number>; blocked: number; intensity: number };
  road: Map<number, number>;
  building: Map<number, number>;
  harbors: Set<number>;
  robber?: { dx: number; dy: number; opacity: number };
};
