export type BoardBounds = { x: number; y: number; width: number; height: number };
export type ViewportSize = { width: number; height: number; islandFit?: number };
export type BoardCamera = { x: number; y: number; zoom: number };
export type ScreenPoint = { x: number; y: number };
export type BoardPointer = ScreenPoint & { id: number };

const FIT_BOARD_ZOOM = 1;
const BOARD_PAN_MARGIN = .25;
export const MIN_BOARD_ZOOM = .55;
export const MAX_BOARD_ZOOM = 6;
const PAN_PREVIEW_THRESHOLD = 2;
export const BOARD_PAN_THRESHOLD = 8;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_RADIUS = 32;
const ZOOM_PIXELS_PER_DOUBLING = 120;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const positive = (value: number) => Number.isFinite(value) && value > 0 ? value : 1;

export function fitCamera(bounds: BoardBounds): BoardCamera {
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2, zoom: FIT_BOARD_ZOOM };
}

export function cameraMetrics(bounds: BoardBounds, size: ViewportSize, camera: BoardCamera) {
  const fitScale = Math.min(positive(size.width) / positive(bounds.width), positive(size.height) / positive(bounds.height));
  const scale = fitScale * clamp(positive(camera.zoom), MIN_BOARD_ZOOM, MAX_BOARD_ZOOM);
  const width = positive(size.width) / scale;
  const height = positive(size.height) / scale;
  return { fitScale, scale, width, height, viewBox: `${camera.x - width / 2} ${camera.y - height / 2} ${width} ${height}` };
}

export type BoardCameraFrame = ReturnType<typeof cameraMetrics> & { camera: BoardCamera };

/** Coalesce input bursts into one paint with the newest controller camera. */
export class BoardCameraFrameScheduler {
  private pending: number | null = null;

  constructor(
    private paint: () => void,
    private requestFrame: (callback: () => void) => number,
    private cancelFrame: (id: number) => void,
  ) {}

  request() {
    if (this.pending !== null) return;
    this.pending = this.requestFrame(() => {
      this.pending = null;
      this.paint();
    });
  }

  flush() {
    this.cancel();
    this.paint();
  }

  cancel() {
    if (this.pending === null) return;
    this.cancelFrame(this.pending);
    this.pending = null;
  }
}

export function constrainCamera(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize): BoardCamera {
  const center = fitCamera(bounds);
  const zoom = clamp(positive(camera.zoom), MIN_BOARD_ZOOM, MAX_BOARD_ZOOM);
  const { width, height } = cameraMetrics(bounds, size, { ...camera, zoom });
  // Allow some movement past the fitted view or the board edge on either axis.
  const xRange = Math.max(0, (bounds.width - width) / 2) + Math.min(bounds.width, width) * BOARD_PAN_MARGIN;
  const yRange = Math.max(0, (bounds.height - height) / 2) + Math.min(bounds.height, height) * BOARD_PAN_MARGIN;
  return {
    x: clamp(Number.isFinite(camera.x) ? camera.x : center.x, center.x - xRange, center.x + xRange),
    y: clamp(Number.isFinite(camera.y) ? camera.y : center.y, center.y - yRange, center.y + yRange),
    zoom,
  };
}

/** Keep overviews relative to the viewport and preserve the physical scale of detail views. */
export function resizeCamera(camera: BoardCamera, previousBounds: BoardBounds, previousSize: ViewportSize, bounds: BoardBounds, size: ViewportSize): BoardCamera {
  const zoom = camera.zoom <= FIT_BOARD_ZOOM ? camera.zoom
    : cameraMetrics(previousBounds, previousSize, camera).scale / cameraMetrics(bounds, size, fitCamera(bounds)).fitScale;
  return constrainCamera({ ...camera, zoom }, bounds, size);
}

export function panCamera(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize, dx: number, dy: number): BoardCamera {
  const { scale } = cameraMetrics(bounds, size, camera);
  return constrainCamera({ ...camera, x: camera.x - dx / scale, y: camera.y - dy / scale }, bounds, size);
}

// Keep the world point under `from` beneath `to`, including a moving pinch midpoint.
export function transformCamera(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize, factor: number, from: ScreenPoint, to: ScreenPoint): BoardCamera {
  const { scale } = cameraMetrics(bounds, size, camera);
  const zoomFactor = Number.isFinite(factor) && factor >= 0 ? factor : 1;
  const zoom = clamp(camera.zoom * zoomFactor, MIN_BOARD_ZOOM, MAX_BOARD_ZOOM);
  const nextScale = cameraMetrics(bounds, size, { ...camera, zoom }).scale;
  const anchorX = camera.x + (from.x - size.width / 2) / scale;
  const anchorY = camera.y + (from.y - size.height / 2) / scale;
  return constrainCamera({
    x: anchorX - (to.x - size.width / 2) / nextScale,
    y: anchorY - (to.y - size.height / 2) / nextScale,
    zoom,
  }, bounds, size);
}

export function zoomCamera(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize, factor: number, anchor: ScreenPoint = { x: size.width / 2, y: size.height / 2 }): BoardCamera {
  return transformCamera(camera, bounds, size, factor, anchor, anchor);
}

const overviewElevation = 48;
export const MAX_ISLAND_YAW_DEGREES = 5.5;

// Use the space recovered by foreshortening, keeping even the outermost
// masts in frame. Keep the 2D bounds and camera position across switches.
export function islandOverviewFit(bounds: BoardBounds, size: ViewportSize, boats: ScreenPoint[] = []) {
  const center = fitCamera(bounds);
  const { width, height } = cameraMetrics(bounds, size, center);
  let fit = Math.min(1.29, 1.025 * width / bounds.width);
  const tilt = Math.sin(overviewElevation * Math.PI / 180);
  for (const boat of boats) {
    const x = Math.abs(boat.x - center.x) + 30;
    const y = Math.abs(boat.y - center.y) * tilt + (boat.y < center.y ? 37 : 21);
    fit = Math.min(fit, width / (2 * x), height / (2 * y));
  }
  return fit;
}

// The orthographic 3D camera and the SVG targets share this ground-plane transform.
// Coordinates on the board correspond to (x, 0, y) in the miniature scene.
export function islandProjection(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize) {
  const center = fitCamera(bounds);
  const x = (camera.x - center.x) / (.36 * bounds.width);
  const y = (camera.y - center.y) / (.36 * bounds.height);
  const radius = Math.hypot(x, y);
  const t = Math.min(1, radius);
  const near = clamp((camera.zoom - 1) / 1.75, 0, 1);
  const turn = (.72 + .28 * near) * t * t * (3 - 2 * t) / (radius || 1);
  const yaw = MAX_ISLAND_YAW_DEGREES * x * turn * Math.PI / 180;
  const elevation = (overviewElevation - near * 8 - 2 * y * turn) * Math.PI / 180;
  const cos = Math.cos(yaw), sin = Math.sin(yaw), tilt = Math.sin(elevation);
  const fit = size.islandFit ?? islandOverviewFit(bounds, size);
  const a = cos * fit, b = sin * tilt * fit, c = -sin * fit, d = cos * tilt * fit;
  const transform = `matrix(${a} ${b} ${c} ${d} ${(1 - a) * camera.x - c * camera.y} ${(1 - d) * camera.y - b * camera.x})`;
  const upright = `matrix(${cos},${-sin},${sin / tilt},${cos / tilt},0,0)`;
  return { yaw, elevation, fit, transform, upright, a, b, c, d };
}

export function islandPoint(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize, point: ScreenPoint) {
  const { scale } = cameraMetrics(bounds, size, camera);
  const { a, b, c, d } = islandProjection(camera, bounds, size);
  const determinant = scale * (a * d - b * c);
  const u = (point.x - size.width / 2) / determinant;
  const v = (point.y - size.height / 2) / determinant;
  return { x: camera.x + d * u - c * v, y: camera.y - b * u + a * v };
}

export function transformIslandCamera(camera: BoardCamera, bounds: BoardBounds, size: ViewportSize, factor: number, from: ScreenPoint, to: ScreenPoint) {
  const anchor = islandPoint(camera, bounds, size, from);
  const next = { ...camera, zoom: clamp(camera.zoom * factor, MIN_BOARD_ZOOM, MAX_BOARD_ZOOM) };
  // Changing the focus changes the angle slightly. Refine the inverse until
  // the ground point is back under the fingers, even on a diagonal pinch.
  for (let i = 0; i < 10; i++) {
    const point = islandPoint(next, bounds, size, to);
    next.x += anchor.x - point.x;
    next.y += anchor.y - point.y;
    if (Math.hypot(anchor.x - point.x, anchor.y - point.y) < .001) break;
  }
  return constrainCamera(next, bounds, size);
}

type GestureReference = { camera: BoardCamera; point: ScreenPoint; distance: number; ids: number[] };
type CameraReference = { camera: BoardCamera; bounds: BoardBounds; size: ViewportSize };
export type BoardGestureResult = { camera: BoardCamera; capture: number[]; interactionActive: boolean };

const midpoint = (a: ScreenPoint, b: ScreenPoint): ScreenPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a: ScreenPoint, b: ScreenPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** DOM-independent gesture state. A complete pointer gesture owns its click suppression. */
export class BoardGestureController {
  camera: BoardCamera;
  private bounds: BoardBounds;
  private size: ViewportSize;
  private pointers = new Map<number, ScreenPoint>();
  private reference: GestureReference | null = null;
  private cameraReference: CameraReference;
  private touchStart: number | null = null;
  private tap: { point: ScreenPoint; expires: number } | null = null;
  private dragZoom = false;
  private preview: BoardCamera | null = null;
  private gestureSuppressed = false;
  private clickBlocked = false;
  private tilted = false;

  constructor(bounds: BoardBounds, size: ViewportSize) {
    this.bounds = bounds;
    this.size = size;
    this.camera = fitCamera(bounds);
    this.cameraReference = { camera: this.camera, bounds: { ...bounds }, size: { ...size } };
  }

  get hasInput() { return this.pointers.size > 0; }
  get interactionActive() { return this.pointers.size > 0 && this.gestureSuppressed; }
  get pendingTap() { return this.tap; }
  get isSecondTap() { return this.dragZoom; }

  // Preview touch movement without changing the saved camera or consuming a tap.
  get previewCamera(): BoardCamera | null { return this.preview; }

  hasPointer(id: number) { return this.pointers.has(id); }

  private result(capture: number[] = []): BoardGestureResult {
    return { camera: this.camera, capture, interactionActive: this.interactionActive };
  }

  private rebase() {
    this.preview = null;
    this.tap = null;
    this.touchStart = null;
    this.dragZoom = false;
    const entries = [...this.pointers.entries()].slice(0, 2);
    this.reference = !entries.length ? null : {
      camera: { ...this.camera },
      point: entries.length === 2 ? midpoint(entries[0][1], entries[1][1]) : { ...entries[0][1] },
      distance: entries.length === 2 ? Math.max(1, distance(entries[0][1], entries[1][1])) : 0,
      ids: entries.map(([id]) => id),
    };
  }

  private chooseCamera(camera: BoardCamera, explicit = false) {
    if (explicit || camera.x !== this.camera.x || camera.y !== this.camera.y || camera.zoom !== this.camera.zoom) {
      this.cameraReference = { camera, bounds: { ...this.bounds }, size: { ...this.size } };
    }
    this.camera = camera;
  }

  updateViewport(bounds: BoardBounds, size: ViewportSize, tilted = false) {
    this.tilted = tilted;
    const chosen = this.cameraReference;
    this.bounds = bounds;
    this.size = size;
    // Derive every resize from the last user choice, avoiding cumulative scale
    // drift and allowing a temporary size/zoom clamp to reverse on restoration.
    this.camera = resizeCamera(chosen.camera, chosen.bounds, chosen.size, bounds, size);
    this.rebase();
  }

  setCamera(camera: BoardCamera): BoardGestureResult {
    this.chooseCamera(constrainCamera(camera, this.bounds, this.size), true);
    this.rebase();
    return this.result();
  }

  pointerDown(pointer: BoardPointer, touch = false, now = performance.now()): BoardGestureResult {
    if (this.pointers.has(pointer.id)) return this.result();
    const tap = this.tap;
    if (!this.pointers.size) this.gestureSuppressed = false;
    this.pointers.set(pointer.id, { x: pointer.x, y: pointer.y });
    if (this.pointers.size > 1) {
      // Start a pinch at the position currently visible under both fingers.
      if (this.preview) this.chooseCamera(this.preview);
      this.gestureSuppressed = true;
      this.clickBlocked = true;
    }
    this.rebase();
    if (touch && this.pointers.size === 1) {
      this.touchStart = now;
      this.dragZoom = !!tap && now <= tap.expires && distance(tap.point, pointer) <= DOUBLE_TAP_RADIUS;
    }
    return this.result(this.gestureSuppressed ? [...this.pointers.keys()] : []);
  }

  pointerMove(pointer: BoardPointer): BoardGestureResult {
    const previous = this.pointers.get(pointer.id);
    if (!previous || !this.reference) return this.result();
    this.pointers.set(pointer.id, { x: pointer.x, y: pointer.y });
    const reference = this.reference;
    const a = this.pointers.get(reference.ids[0])!;
    const b = reference.ids.length === 2 ? this.pointers.get(reference.ids[1]) : undefined;
    const transform = this.tilted ? transformIslandCamera : transformCamera;
    if (b) {
      this.chooseCamera(transform(reference.camera, this.bounds, this.size, distance(a, b) / reference.distance, reference.point, midpoint(a, b)));
    } else {
      const dx = a.x - reference.point.x;
      const dy = a.y - reference.point.y;
      if (!this.gestureSuppressed) {
        const travel = Math.hypot(dx, dy);
        if (travel < BOARD_PAN_THRESHOLD) {
          this.preview = !this.tilted && this.touchStart !== null && !this.dragZoom && travel >= PAN_PREVIEW_THRESHOLD
            ? panCamera(reference.camera, this.bounds, this.size, dx, dy) : null;
          return this.result();
        }
        // Decide once. A sideways second drag is still a normal pan.
        if (Math.abs(dx) > Math.abs(dy)) this.dragZoom = false;
        this.preview = null;
      }
      if (this.dragZoom) {
        // Keep the second tap fixed. Relative steps allow immediate reversal at either zoom limit.
        const delta = a.y - (this.gestureSuppressed ? previous.y : reference.point.y);
        const factor = 2 ** (delta / ZOOM_PIXELS_PER_DOUBLING);
        this.chooseCamera(transform(this.camera, this.bounds, this.size, factor, reference.point, reference.point));
      } else {
        this.chooseCamera(this.tilted ? transformIslandCamera(reference.camera, this.bounds, this.size, 1, reference.point, a)
          : panCamera(reference.camera, this.bounds, this.size, dx, dy));
      }
      this.gestureSuppressed = true;
      this.clickBlocked = true;
    }
    return this.result([...this.pointers.keys()]);
  }

  pointerUp(id: number, now = performance.now()): BoardGestureResult {
    const point = this.pointers.get(id);
    if (!point) return this.result();
    const firstTap = !this.gestureSuppressed && !this.dragZoom && this.touchStart !== null && now - this.touchStart <= DOUBLE_TAP_MS;
    this.pointers.delete(id);
    // A new complete, stationary single-pointer tap is the only pointer action that
    // unlocks clicks. Lifting one finger after pinching cannot become a tap.
    if (!this.pointers.size) this.clickBlocked = this.gestureSuppressed;
    this.rebase();
    if (firstTap) this.tap = { point, expires: now + DOUBLE_TAP_MS };
    return this.result();
  }

  pointerCancel(id: number): BoardGestureResult {
    if (!this.pointers.has(id)) return this.result();
    this.gestureSuppressed = true;
    this.clickBlocked = true;
    this.pointers.delete(id);
    this.rebase();
    return this.result();
  }

  lostPointerCapture(id: number): BoardGestureResult { return this.pointerCancel(id); }

  cancelAll(): BoardGestureResult {
    this.tap = null;
    if (this.pointers.size) {
      this.gestureSuppressed = true;
      this.clickBlocked = true;
      this.pointers.clear();
      this.rebase();
    }
    return this.result();
  }

  suppressClick(pointerGenerated = true) {
    return pointerGenerated && (this.clickBlocked || this.pointers.size > 0);
  }
}
