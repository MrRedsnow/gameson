"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { BoardCameraFrame } from "@/lib/catan-camera";
import type { CameraInput } from "../use-board-camera";
import { MapScene, type Layout, type Highlight } from "./scene";
import type { MapState } from "./types";

type Recovery = "waiting" | "restored" | "attempting" | "used" | "blocked";
const recoveries = new Map<string, Recovery>();
const restoredEvent = "catan-map-restored";
const recoveryKey = (game: string) => "catan-map-recovery:" + game;

function recovery(game: string) {
  const local = recoveries.get(game);
  if (local) return local;
  try {
    const saved = sessionStorage.getItem(recoveryKey(game));
    if (saved === "used" || saved === "blocked") return saved;
  } catch { /* The in-memory record survives a local handoff. */ }
}

function remember(game: string, value: Recovery) {
  recoveries.set(game, value);
  try {
    sessionStorage.setItem(recoveryKey(game), value === "used" ? "used" : "blocked");
  } catch { /* Storage may be disabled. */ }
}

// A local handoff unmounts the board. A late signal may wake the new board,
// but this listener must never retain a previous player's game or callbacks.
function awaitRestore(canvas: HTMLCanvasElement, game: string) {
  remember(game, "waiting");
  canvas.addEventListener("webglcontextrestored", () => {
    if (recovery(game) !== "waiting") return;
    remember(game, "restored");
    window.dispatchEvent(new Event(restoredEvent));
  }, { once: true });
}

export function useMap(state: MapState, tilted: boolean) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<CameraInput | null>(null);
  const latest = useRef(state);
  const scene = useRef<MapScene | null>(null);
  const camera = useRef<BoardCameraFrame | null>(null);
  const layout = useRef<Layout | null>(null);
  const resume = useRef<(() => void) | null>(null);
  const game = state.game.id;
  const key = tilted ? null : game + "/" + state.winter;
  const [shown, setShown] = useState<string | null>(null);
  if (shown && shown !== key) setShown(null);
  const active = !!key && shown === key;

  useLayoutEffect(() => {
    latest.current = state;
    scene.current?.sync(state);
    resume.current?.();
  });

  useLayoutEffect(() => {
    const node = canvas.current;
    if (!node || !key) return;
    let disposed = false;
    let attempt: MapScene | null = null;
    let context: WebGL2RenderingContext | null = null;
    let retrying = false;
    let prepared = false;
    let queued = 0;
    let deadline = 0;

    function clear() {
      window.clearTimeout(deadline);
      scene.current = null;
      attempt?.dispose();
      attempt = null;
      prepared = false;
    }
    function fail(error: unknown) {
      if (disposed || !attempt && recovery(game) === "waiting") return;
      clear();
      remember(game, "blocked");
      input.current?.cancel();
      setShown(null);
      if (error) console.warn("Die 2D-Karte verwendet die SVG-Sparansicht.", error);
    }
    function lost(event: Event) {
      event.preventDefault();
      if (disposed) return;
      clear();
      input.current?.cancel();
      setShown(null);
      if (recovery(game)) remember(game, "blocked");
      else awaitRestore(node!, game);
    }
    function allowed(retry: boolean) {
      const current = latest.current;
      return !document.hidden && current.visible && !input.current?.busy() && (!retry || (!current.menuOpen && !current.disabled));
    }
    function check() {
      queued = 0;
      if (disposed || scene.current || !layout.current || !camera.current) return;
      if (!attempt) {
        if (recovery(game) === "restored" && allowed(true)) start(true);
        return;
      }
      if (!prepared || !allowed(retrying)) return;
      const next = attempt;
      next.sync(latest.current);
      next.resize(layout.current);
      const target = node!.parentElement?.querySelector<SVGElement>("[data-map-kind]:focus-visible");
      if (target) {
        const { mapKind, mapId } = target.dataset;
        if (mapKind === "field" || mapKind === "building" || mapKind === "placement") {
          next.mark({ kind: mapKind, id: Number(mapId), focus: true }, true);
        }
      }
      next.paint(camera.current, false);
      if (attempt !== next || !next.painted) return;
      if (retrying) remember(game, "used");
      scene.current = next;
      setShown(key);
    }
    function wake() {
      if (!queued && !disposed && !scene.current && (prepared || recovery(game) === "restored")) {
        queued = requestAnimationFrame(check);
      }
    }
    function start(retry: boolean) {
      retrying = retry;
      if (retry) remember(game, "attempting");
      try {
        const gl = node!.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: true, powerPreference: "low-power" });
        if (!gl || gl.isContextLost()) { fail(null); return; }
        context = gl;
        const next = new MapScene(gl, latest.current, fail);
        attempt = next;
        deadline = window.setTimeout(() => fail(new Error("2D preparation timed out")), 30000);
        void next.prepare().then(() => {
          if (disposed || attempt !== next) return;
          window.clearTimeout(deadline);
          prepared = true;
          wake();
        }, error => {
          if (!disposed && attempt === next && !gl.isContextLost()) fail(error);
        });
      } catch (error) { fail(error); }
    }

    resume.current = wake;
    node.addEventListener("webglcontextlost", lost);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener(restoredEvent, wake);
    window.addEventListener("pointerup", wake, true);
    window.addEventListener("pointercancel", wake, true);
    window.addEventListener("blur", wake);
    const status = recovery(game);
    if (!status || status === "used") start(false);
    else wake();
    return () => {
      disposed = true;
      if (retrying && !scene.current && recovery(game) === "attempting") remember(game, "blocked");
      clear();
      cancelAnimationFrame(queued);
      resume.current = null;
      node.removeEventListener("webglcontextlost", lost);
      // Relinquish a detached surface on 3D switches and handoffs. A theme
      // change or StrictMode effect restart keeps the same connected canvas.
      if (context) {
        const gl = context;
        queueMicrotask(() => {
          if (!node.isConnected && !gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
        });
      }
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener(restoredEvent, wake);
      window.removeEventListener("pointerup", wake, true);
      window.removeEventListener("pointercancel", wake, true);
      window.removeEventListener("blur", wake);
    };
  }, [game, key]);

  const measure = useCallback((rect: DOMRect, viewport: DOMRect) => {
    if (!viewport.width || !viewport.height) return;
    layout.current = { screenWidth: viewport.width, screenHeight: viewport.height,
      centerX: rect.left - viewport.left + rect.width / 2, centerY: rect.top - viewport.top + rect.height / 2 };
    scene.current?.resize(layout.current);
    resume.current?.();
  }, []);
  const paint = useCallback((frame: BoardCameraFrame, interacting: boolean) => {
    camera.current = frame;
    scene.current?.paint(frame, interacting);
  }, []);
  const mark = useCallback((target: Highlight | null, focus: boolean) => scene.current?.mark(target, focus), []);
  return { canvas, input, active, paint, measure, mark };
}
