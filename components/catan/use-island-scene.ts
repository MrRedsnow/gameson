"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { islandProjection, type BoardBounds, type BoardCameraFrame, type ViewportSize } from "@/lib/catan-camera";
import { supports3D, type ViewControls } from "./island-view";
import type { IslandScene, SceneFrame, SceneState } from "./three/scene";

// The last displayed scene remains interactive until the next one is ready.
// The graphics package is never imported on a normal 2D visit.
export function useIslandScene(controls: ViewControls | undefined, state: SceneState, winter: boolean) {
  const view = controls?.view;
  const requested = view === "simple" || view === "detailed" ? view : null;
  const key = requested && [state.game.id, requested, winter].join("/");
  const [shown, setShown] = useState<string | null>(null);
  if (!key && shown) setShown(null);
  const surface = useRef<HTMLDivElement>(null);
  const world = useRef<SVGGElement>(null);
  const current = useRef<IslandScene | null>(null);
  const layout = useRef<SceneFrame | null>(null);
  const latest = useRef(state);
  const fallback = controls?.fallback;

  useLayoutEffect(() => {
    latest.current = state;
    current.current?.sync(state);
  });

  useLayoutEffect(() => {
    if (!requested || !key || !fallback) {
      current.current?.dispose();
      current.current = null;
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const deadline = window.setTimeout(() => {
      controller.abort();
      fallback(false);
    }, 30000);
    const start = async () => {
      try {
        if (!supports3D()) { fallback(true); return; }
        const { createIslandScene } = await import("./three/scene");
        if (signal.aborted) return;
        const scene = await createIslandScene(latest.current.game, winter, requested === "detailed", signal, fallback);
        if (!scene) return;
        if (signal.aborted || !surface.current) { scene.dispose(); return; }
        current.current?.dispose();
        current.current = scene;
        surface.current.replaceChildren(scene.canvas);
        scene.sync(latest.current);
        setShown(key);
      } catch (error) {
        if (!signal.aborted) {
          console.warn("Die 3D-Insel konnte nicht geladen werden.", error);
          fallback(false);
        }
      } finally {
        window.clearTimeout(deadline);
      }
    };
    const timer = window.setTimeout(start, 230);
    return () => { controller.abort(); window.clearTimeout(timer); window.clearTimeout(deadline); };
  }, [key, requested, winter, fallback]);

  useLayoutEffect(() => () => {
    current.current?.dispose();
    current.current = null;
  }, []);

  const draw = useCallback((svg: SVGSVGElement, frame: BoardCameraFrame, bounds: BoardBounds, size: ViewportSize) => {
    const scene = current.current;
    if (!scene || !world.current) return;
    const projection = islandProjection(frame.camera, bounds, size);
    world.current.setAttribute("transform", projection.transform);
    svg.style.setProperty("--catan-upright", projection.upright);
    const scale = frame.scale * projection.fit;
    svg.style.setProperty("--catan-token-scale", String(Math.max(.6, Math.min(1.19, .74 / scale ** .43))));
    svg.style.setProperty("--catan-port-scale", String(Math.max(1, Math.min(1.35, .63 / scale))));
    if (layout.current) scene.paint(frame, projection, layout.current);
  }, []);
  // The full surface can extend behind the toolbar or the resource hand.
  const measure = useCallback((rect: DOMRect) => {
    const area = surface.current?.getBoundingClientRect();
    if (!area) return;
    layout.current = { width: area.width, height: area.height,
      centerX: rect.left - area.left + rect.width / 2, centerY: rect.top - area.top + rect.height / 2 };
  }, []);
  return { surface, world, draw, measure, active: !!key && !!shown, loading: !!key && key !== shown };
}
