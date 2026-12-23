"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CatanView } from "@/lib/catan";
import { cameraMetrics, constrainCamera, type BoardBounds, type BoardCamera, type BoardCameraFrame, type ViewportSize } from "@/lib/catan-camera";
import { victoryLandmarks, victoryCamera, VICTORY_TOUR_MS } from "@/lib/catan-victory";

const reducedMotion = "(prefers-reduced-motion: reduce)";

// A reconnect, a handoff or a restored result must never replay a win.
export function useVictoryTour(game: CatanView, baseline: number, enabled: boolean) {
  const finished = game.phase === "finished";
  const [last, setLast] = useState({ id: game.id, finished, baseline, running: false });
  if (last.id !== game.id || last.baseline !== baseline || last.finished !== finished || (last.running && !enabled)) {
    const running = finished && !last.finished && last.id === game.id && last.baseline === baseline && enabled &&
      !document.hidden && !window.matchMedia(reducedMotion).matches && !!victoryLandmarks(game);
    setLast({ id: game.id, finished, baseline, running });
  }
  const end = useCallback(() => setLast(current => current.running ? { ...current, running: false } : current), []);
  return last.running && enabled ? end : undefined;
}

type CameraState = {
  game: CatanView; camera: BoardCamera; bounds: BoardBounds; size: ViewportSize;
  paint: (frame: BoardCameraFrame) => void;
};

export function useVictoryCamera(end: (() => void) | undefined, state: CameraState) {
  const current = useRef(state);
  useLayoutEffect(() => { current.current = state; });
  useLayoutEffect(() => {
    if (!end) return;
    const path = victoryLandmarks(current.current.game);
    const motion = window.matchMedia(reducedMotion);
    if (!path || motion.matches || document.hidden) { end(); return; }
    const start = performance.now();
    let frame = 0;
    function draw(progress: number) {
      const { camera, bounds, size, paint } = current.current;
      const next = path && progress < 1 ? constrainCamera(victoryCamera(camera, path, progress), bounds, size) : camera;
      paint({ camera: next, ...cameraMetrics(bounds, size, next) });
    }
    const tick = (now: number) => {
      const progress = (now - start) / VICTORY_TOUR_MS;
      if (progress >= 1) { end(); return; }
      draw(progress);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.stopPropagation(); end(); }
    };
    document.addEventListener("keydown", escape, true);
    document.addEventListener("visibilitychange", end);
    motion.addEventListener("change", end);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("visibilitychange", end);
      motion.removeEventListener("change", end);
      draw(1);
    };
  }, [end]);
}
