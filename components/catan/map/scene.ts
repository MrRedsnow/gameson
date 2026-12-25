import type { BoardCameraFrame } from "@/lib/catan-camera";
import { buildingTarget } from "../three/building-layout";
import { MapAmbient } from "./ambient";
import { MapArt } from "./art";
import { dashedLine, MapPlayback } from "./effects";
import { MapPainter } from "./painter";
import { MapSea } from "./sea";
import type { MapFrame, MapState } from "./types";

export type Layout = Pick<MapFrame, "screenWidth" | "screenHeight" | "centerX" | "centerY">;
export type Highlight = { kind: "field" | "building" | "placement"; id: number; focus: boolean };

function highlight(p: MapPainter, state: MapState, frame: MapFrame, { kind, id, focus }: Highlight) {
  const { game: { board }, mode, selected } = state;
  const { scale } = frame;
  const color = "#fff5c3";
  if (kind === "placement" && mode !== "road") {
    const v = board.vertices[id];
    const radius = (frame.camera.zoom >= 2 || selected === id ? 18 : 7) + (focus ? 5 : 0);
    if (!focus) p.circle(v.x, v.y, radius, color, 1, 3);
    else for (let d = 0; d < Math.PI * 2; d += 9 / radius) {
      p.line(v.x + radius * Math.cos(d), v.y + radius * Math.sin(d),
        v.x + radius * Math.cos(d + 5 / radius), v.y + radius * Math.sin(d + 5 / radius), 2 / scale, color);
    }
    return;
  }
  if (kind === "placement") {
    const { a, b } = board.edges[id];
    const v = board.vertices[a], w = board.vertices[b];
    const start = { x: .8 * v.x + .2 * w.x, y: .8 * v.y + .2 * w.y };
    const end = { x: .2 * v.x + .8 * w.x, y: .2 * v.y + .8 * w.y };
    const width = selected === id ? 9 : 6;
    if (focus) dashedLine(p, start, end, width + 6 / scale, color, 5, 4);
    p.line(start.x, start.y, end.x, end.y, width, "#ffe7a1");
    return;
  }
  if (kind === "building" && !focus) return;
  const points = [];
  if (kind === "field") points.push(...board.hexes[id].vertices.map(vertex => board.vertices[vertex]));
  else {
    const v = board.vertices[id];
    const { body: { x, y, width, height } } = buildingTarget(v.x, v.y, v.building === "city", 48 / scale, 0);
    points.push({ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height });
  }
  for (const [i, a] of points.entries()) {
    const b = points[(i + 1) % points.length];
    if (focus) dashedLine(p, a, b, (kind === "field" ? 3 : 2) / scale, color, 5 / scale, 4 / scale);
    else p.line(a.x, a.y, b.x, b.y, 3 / scale, "#ffe7a180");
  }
}

function sameContent(a: MapState, b: MapState) {
  return a.game.id === b.game.id && a.game.sequence === b.game.sequence && a.game.me?.id === b.game.me?.id &&
    a.baseline === b.baseline && a.mode === b.mode && a.selected === b.selected && a.disabled === b.disabled &&
    a.visible === b.visible && a.menuOpen === b.menuOpen && a.ambient === b.ambient && a.water === b.water &&
    a.shipStyle === b.shipStyle && a.previewKind === b.previewKind && a.previewAtmosphere === b.previewAtmosphere &&
    a.choices.length === b.choices.length && a.choices.every((id, i) => id === b.choices[i]);
}

/** A single surface for both flat modes. Gestures have their own frame
 * scheduler, independent of the slower decorative animation clock. */
export class MapScene {
  private p;
  private art;
  private ambient;
  private sea;
  private playback;
  private abort = new AbortController();
  private motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private pending = 0;
  private lastDraw = 0;
  private dirty = true;
  private ready = false;
  private current?: MapFrame;
  private layout?: Layout;
  private camera?: BoardCameraFrame;
  private interacting = false;
  private focus: Highlight | null = null;
  private hover: Highlight | null = null;

  constructor(private gl: WebGL2RenderingContext, private state: MapState, private fail: (error: unknown) => void) {
    this.p = new MapPainter(gl, this.abort.signal);
    this.art = new MapArt(this.p);
    this.ambient = new MapAmbient(this.p);
    this.sea = new MapSea(gl, this.p);
    this.playback = new MapPlayback(this.p, state);
  }

  async prepare() {
    await Promise.all([this.art.prepare(this.state), this.ambient.prepare(this.state), this.sea.prepare(this.state)]);
    if (this.abort.signal.aborted) return;
    this.ready = true;
    this.motion.addEventListener("change", this.visibility);
    document.addEventListener("visibilitychange", this.visibility);
  }

  private visibility = () => {
    this.playback.clear();
    this.ambient.pause();
    this.invalidate();
  };

  private invalidate = () => {
    this.dirty = true;
    this.schedule();
  };

  mark(target: Highlight | null, focus: boolean) {
    if (focus) this.focus = target;
    else this.hover = target;
    this.invalidate();
  }

  sync(state: MapState) {
    if (state.buildingStyle !== this.state.buildingStyle) {
      void this.art.changeBuildings(state).then(this.invalidate, error => {
        if (!this.abort.signal.aborted && this.state.buildingStyle === state.buildingStyle) this.fail(error);
      });
    }
    if (!sameContent(this.state, state)) {
      if (state.mode !== this.state.mode || state.game.sequence !== this.state.game.sequence) {
        this.hover = null;
        if (state.mode !== this.state.mode) this.focus = null;
      }
      // A move confirmed while the old renderer was serving the map
      // already had its feedback. Adopt the latest snapshot on handover.
      if (this.current) this.playback.update(state, this.motion.matches);
      else this.playback.seek(state);
      this.dirty = true;
    }
    this.state = state;
    if (state.menuOpen) this.ambient.pause();
    if (!state.visible) { this.ambient.pause(); this.stop(); }
  }

  resize(layout: Layout) {
    const { screenWidth, screenHeight } = layout;
    if (screenHeight <= 0 || screenWidth <= 0) return;
    const canvas = this.gl.canvas;
    // Keep 3× on the iPhone 13 even in fullscreen. Bound large desktop
    // buffers independently of the water budget and the island zoom.
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(5000000 / (screenWidth * screenHeight)));
    const width = Math.round(screenWidth * dpr), height = Math.round(screenHeight * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
    } else if (this.layout && this.layout.centerX === layout.centerX && this.layout.centerY === layout.centerY &&
      screenWidth === this.layout.screenWidth && screenHeight === this.layout.screenHeight) return;
    this.layout = layout;
    this.invalidate();
  }

  paint(frame: BoardCameraFrame, interacting: boolean) {
    const before = this.camera;
    if (!this.dirty && before && this.interacting === interacting && frame.scale === before.scale &&
      frame.camera.x === before.camera.x && frame.camera.y === before.camera.y) return;
    if (interacting && !this.interacting) this.ambient.pause();
    if (this.interacting && !interacting) this.dirty = true;
    this.interacting = interacting;
    this.camera = frame;
    this.stop();
    this.draw(performance.now(), false);
  }

  private stop() {
    if (this.pending) cancelAnimationFrame(this.pending);
    this.pending = 0;
  }

  private schedule() {
    if (this.ready && !this.pending && this.state.visible && !document.hidden) this.pending = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.pending = 0;
    if (this.dirty || this.playback.busy || now - this.lastDraw >= 1000 / 30 - .5) this.draw(now, true);
    else this.schedule();
  };

  private draw(now: number, animationFrame: boolean) {
    const { state, p, gl, camera, layout, playback, interacting } = this;
    if (!this.ready || !camera || !layout || !state.visible || document.hidden) return;
    try {
      const { screenWidth, screenHeight, centerX, centerY } = layout;
      const { scale } = camera;
      const viewport = { x: camera.camera.x - centerX / scale, y: camera.camera.y - centerY / scale, width: screenWidth / scale, height: screenHeight / scale };
      const frame: MapFrame = { ...camera, ...layout, now, reduced: this.motion.matches, interacting, busy: playback.busy, viewport };
      const animate = !state.menuOpen && !interacting && !frame.reduced && (state.ambient || state.water);
      if (this.dirty || animate || playback.busy || this.current?.scale !== scale) {
        this.dirty = false;
        playback.tick(now, animationFrame);
        frame.busy = playback.busy;
        p.begin(frame);
        this.art.draw(state, frame, playback.effects,
          () => this.ambient.draw(state, frame), () => this.ambient.pedestrians(state, frame),
          () => playback.underRoads(state), () => playback.roll(state, frame), () => playback.construction(state));
        if (this.hover) highlight(p, state, frame, this.hover);
        if (this.focus) highlight(p, state, frame, this.focus);
        if (!state.menuOpen && state.winter && state.ambient && !frame.reduced && !interacting && !frame.busy) {
          p.overlay(frame);
          this.ambient.snow(state, frame);
        }
        p.upload();
      }
      this.sea.draw(state, frame);
      p.draw(frame);
      if (!this.current && (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)) throw new Error("Cannot draw 2D map");
      this.current = frame;
      this.lastDraw = now;
      if (animate || playback.busy) this.schedule();
    } catch (error) { this.fail(error); }
  }

  get painted() { return !!this.current; }

  dispose() {
    this.ready = false;
    this.abort.abort();
    this.stop();
    this.motion.removeEventListener("change", this.visibility);
    document.removeEventListener("visibilitychange", this.visibility);
    this.ambient.dispose();
    this.art.dispose();
    this.sea.dispose();
    this.p.dispose();
  }
}
