"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import {
  BoardCameraFrameScheduler, BoardGestureController, cameraMetrics, fitCamera, resizeCamera, transformIslandCamera, zoomCamera,
  type BoardBounds, type BoardCamera, type BoardCameraFrame, type BoardGestureResult, type ScreenPoint, type ViewportSize,
} from "@/lib/catan-camera";

const WHEEL_IDLE_MS = 160;
const sameCamera = (a: BoardCamera, b: BoardCamera) => a.x === b.x && a.y === b.y && a.zoom === b.zoom;

export type CameraInput = { busy: () => boolean; cancel: () => void };
export type BoardTapHandler = (event: React.MouseEvent, action: () => void) => void;
type BoardCameraOptions = {
  input?: RefObject<CameraInput | null>;
  onFrame?: (frame: BoardCameraFrame, base: BoardCameraFrame | null, layerOnly: boolean) => void;
  onTouchLayer?: (state: "prepare" | "retain" | "release", zoom: number) => void;
  coordinateRef?: RefObject<Element | null>;
  tilted?: boolean;
};

export function useBoardCamera({ x, y, width, height }: BoardBounds, { width: viewportWidth, height: viewportHeight, islandFit }: ViewportSize, { onFrame, onTouchLayer, coordinateRef, input, tilted = false }: BoardCameraOptions = {}) {
  const bounds = useMemo(() => ({ x, y, width, height }), [x, y, width, height]);
  const size = useMemo(() => ({ width: viewportWidth, height: viewportHeight, islandFit }), [viewportWidth, viewportHeight, islandFit]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const controller = useRef<BoardGestureController | null>(null);
  if (controller.current === null) controller.current = new BoardGestureController(bounds, size);
  const [chosenCamera, setCamera] = useState(() => ({ camera: fitCamera(bounds), bounds, size }));
  const [interactionActive, setInteractionActive] = useState(false);
  const interaction = useRef(false);
  const wheelIdle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTap = useRef<((tap: BoardGestureController["pendingTap"]) => void) | null>(null);
  const coordinateRect = useRef<DOMRect | null>(null);
  const capturedPointers = useRef(new Set<number>());
  const scheduler = useRef<BoardCameraFrameScheduler | null>(null);
  // React owns settled camera-dependent controls and hit areas. Pointer and wheel
  // movement paint through the frame callback without rebuilding the SVG tree.
  const camera = resizeCamera(chosenCamera.camera, chosenCamera.bounds, chosenCamera.size, bounds, size);
  const rendered = { camera, ...cameraMetrics(bounds, size, camera) };
  const frameContext = useRef({ bounds, size, onFrame, rendered });

  const paint = useCallback((layerOnly = false) => {
    const current = frameContext.current;
    const gesture = controller.current!;
    const preview = gesture.previewCamera;
    const camera = preview ?? gesture.camera;
    // Use the last React frame as the reference even after a resize or game update.
    const base = preview || gesture.interactionActive ? current.rendered : null;
    current.onFrame?.({ camera, ...cameraMetrics(current.bounds, current.size, camera) }, base, layerOnly || !!preview);
  }, []);

  const snapshot = useCallback((result: BoardGestureResult, explicit = false) => {
    const { bounds, size } = frameContext.current;
    setCamera((previous) => {
      const visible = resizeCamera(previous.camera, previous.bounds, previous.size, bounds, size);
      // Taps preserve the original scale reference across temporary resize limits.
      return !explicit && sameCamera(visible, result.camera)
        ? previous : { camera: result.camera, bounds, size };
    });
  }, []);

  const publish = useCallback((result: BoardGestureResult, settled = false, explicit = false) => {
    const active = result.interactionActive || wheelIdle.current !== null;
    const changed = interaction.current !== active;
    if (changed) {
      interaction.current = active;
      setInteractionActive(active);
    }
    // Keep the 2D board at its last sharp snapshot until the pointers lift.
    // Wheel zoom and the projected 3D view still update the SVG directly.
    if (explicit || (changed && (tilted || wheelIdle.current !== null)) || (settled && !active)) snapshot(result, explicit);
    scheduler.current!.request();
  }, [snapshot, tilted]);

  useLayoutEffect(() => {
    controller.current!.updateViewport(bounds, size, tilted);
    coordinateRect.current = null;
  }, [bounds, size, tilted]);

  useLayoutEffect(() => {
    frameContext.current = { bounds, size, onFrame, rendered };
    // An unrelated game update can move the viewport without resizing it.
    // Re-read its position on the next input, never on every movement event.
    coordinateRect.current = null;
    if (scheduler.current === null) scheduler.current = new BoardCameraFrameScheduler(paint,
      (callback) => window.requestAnimationFrame(callback), (id) => window.cancelAnimationFrame(id));
    // A game update can render while a gesture is moving. Restore the current
    // camera before paint rather than letting its settled React snapshot jump.
    scheduler.current!.flush();
  });

  const pointAt = useCallback((clientX: number, clientY: number, refresh = false): ScreenPoint => {
    // Gestures start on the whole viewport but anchor to the SVG camera frame.
    const coordinates = coordinateRef?.current ?? viewportRef.current!;
    const rect = (!refresh && coordinateRect.current) || coordinates.getBoundingClientRect();
    coordinateRect.current = rect;
    return { x: (clientX - rect.left) * size.width / (rect.width || 1), y: (clientY - rect.top) * size.height / (rect.height || 1) };
  }, [coordinateRef, size.width, size.height]);

  const capture = useCallback((result: BoardGestureResult) => {
    const node = viewportRef.current;
    if (!node) return;
    for (const id of result.capture) {
      try {
        if (!node.hasPointerCapture(id)) node.setPointerCapture(id);
        capturedPointers.current.add(id);
      } catch {
        // A pointer may have ended before its final movement reaches this handler.
      }
    }
  }, []);

  const releaseCapture = useCallback((id?: number) => {
    const node = viewportRef.current;
    const ids = id === undefined ? [...capturedPointers.current] : [id];
    for (const pointer of ids) {
      capturedPointers.current.delete(pointer);
      try {
        if (node?.hasPointerCapture(pointer)) node.releasePointerCapture(pointer);
      } catch {
        // The browser may already have released an ended or cancelled pointer.
      }
    }
  }, []);

  const move = useCallback((event: { pointerId: number; pointerType: string; clientX: number; clientY: number }) => {
    const gesture = controller.current!;
    const previous = gesture.camera;
    const preview = gesture.previewCamera;
    const wasActive = gesture.interactionActive;
    const result = gesture.pointerMove({ id: event.pointerId, ...pointAt(event.clientX, event.clientY) });
    // Apply the very first touch delta in this event, before React or the next
    // animation frame. A possible tap moves only the existing map layer.
    if (!result.interactionActive) {
      if (!preview && gesture.previewCamera) paint(true);
      else if (preview && !gesture.previewCamera) scheduler.current!.flush();
      else if (preview && gesture.previewCamera && !sameCamera(preview, gesture.previewCamera)) scheduler.current!.request();
      return;
    }
    // Keep tracking the fingers at the pan limits without requesting identical frames.
    if (wasActive && sameCamera(previous, result.camera)) return;
    if (!wasActive) {
      if (!tilted && event.pointerType === "touch") paint(true);
      capture(result);
    }
    publish(result);
  }, [pointAt, capture, publish, paint, tilted]);

  const finish = useCallback((event: { pointerId: number; clientX: number; clientY: number }) => {
    // Include movement that arrived only with pointerup in the tap decision.
    const preview = controller.current!.previewCamera;
    const last = controller.current!.pointerMove({ id: event.pointerId, ...pointAt(event.clientX, event.clientY) });
    const result = controller.current!.pointerUp(event.pointerId);
    if (!result.interactionActive) {
      coordinateRect.current = null;
      onTouchLayer?.(last.interactionActive ? "retain" : "release", result.camera.zoom);
    }
    if (!last.interactionActive) {
      if (preview) scheduler.current!.flush();
      return;
    }
    releaseCapture(event.pointerId);
    publish(result, true);
  }, [pointAt, publish, releaseCapture, onTouchLayer]);

  const cancel = useCallback((id: number) => {
    if (!controller.current!.hasPointer(id)) return;
    const wasActive = controller.current!.interactionActive;
    const preview = controller.current!.previewCamera;
    const result = controller.current!.pointerCancel(id);
    if (!result.interactionActive) onTouchLayer?.("release", result.camera.zoom);
    if (preview) scheduler.current!.flush();
    if (!wasActive) return;
    releaseCapture(id);
    publish(result, true);
  }, [publish, releaseCapture, onTouchLayer]);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1;
      const delta = Math.max(-600, Math.min(600, event.deltaY * unit));
      const factor = Math.exp(-delta * (event.ctrlKey ? .01 : .002));
      const anchor = pointAt(event.clientX, event.clientY, wheelIdle.current === null);
      const next = tilted ? transformIslandCamera(controller.current!.camera, bounds, size, factor, anchor, anchor)
        : zoomCamera(controller.current!.camera, bounds, size, factor, anchor);
      if (wheelIdle.current !== null) clearTimeout(wheelIdle.current);
      wheelIdle.current = setTimeout(() => {
        wheelIdle.current = null;
        coordinateRect.current = null;
        publish({ camera: controller.current!.camera, capture: [], interactionActive: controller.current!.interactionActive }, true);
      }, WHEEL_IDLE_MS);
      publish(controller.current!.setCamera(next));
    };
    // React delegates wheel handlers passively; a local native listener keeps wheel
    // and trackpad pinch confined to this viewport without changing page gestures.
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, [bounds, size, pointAt, publish, tilted]);

  const cancelAll = useCallback(() => {
    settleTap.current?.(null);
    if (wheelIdle.current !== null) clearTimeout(wheelIdle.current);
    wheelIdle.current = null;
    coordinateRect.current = null;
    const preview = controller.current!.previewCamera;
    const result = controller.current!.cancelAll();
    onTouchLayer?.("release", result.camera.zoom);
    if (preview) scheduler.current!.flush();
    if (!interaction.current) return;
    releaseCapture();
    publish(result, true);
  }, [onTouchLayer, publish, releaseCapture]);

  useImperativeHandle(input, () => ({
    busy: () => controller.current!.hasInput || wheelIdle.current !== null,
    cancel: cancelAll,
  }), [cancelAll]);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const node = viewportRef.current;
      return node && controller.current!.hasPointer(event.pointerId) && !(event.target instanceof Node && node.contains(event.target));
    };
    const outsideMove = (event: PointerEvent) => { if (outside(event)) move(event); };
    const outsideUp = (event: PointerEvent) => { if (outside(event)) finish(event); };
    const outsideCancel = (event: PointerEvent) => { if (outside(event)) cancel(event.pointerId); };
    const blur = cancelAll;
    const visibility = () => { if (document.hidden) blur(); };
    const invalidateRect = () => { coordinateRect.current = null; };
    // Pending taps intentionally have no explicit capture, so also observe a
    // pointer that leaves the viewport before reaching the pan threshold.
    window.addEventListener("pointermove", outsideMove);
    window.addEventListener("pointerup", outsideUp);
    window.addEventListener("pointercancel", outsideCancel);
    window.addEventListener("blur", blur);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("scroll", invalidateRect, true);
    return () => {
      window.removeEventListener("pointermove", outsideMove);
      window.removeEventListener("pointerup", outsideUp);
      window.removeEventListener("pointercancel", outsideCancel);
      window.removeEventListener("blur", blur);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("scroll", invalidateRect, true);
    };
  }, [move, finish, cancel, cancelAll]);

  useEffect(() => () => {
    settleTap.current?.(null);
    controller.current!.cancelAll();
    releaseCapture();
    scheduler.current!.cancel();
    if (wheelIdle.current !== null) clearTimeout(wheelIdle.current);
    wheelIdle.current = null;
  }, [releaseCapture]);

  const viewportProps: Pick<HTMLAttributes<HTMLDivElement>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture" | "onClickCapture"> = {
    onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      // A pointer can arrive before the wheel's idle timeout. Settle the
      // zoom immediately so the following drag/tap has the right hit areas.
      if (wheelIdle.current !== null) {
        clearTimeout(wheelIdle.current);
        wheelIdle.current = null;
        publish({ camera: controller.current!.camera, capture: [], interactionActive: controller.current!.interactionActive }, true);
      }
      const touch = event.pointerType === "touch";
      const previousTap = controller.current!.pendingTap;
      const result = controller.current!.pointerDown({ id: event.pointerId, ...pointAt(event.clientX, event.clientY, true) }, touch);
      // A new contact elsewhere confirms the first tap immediately.
      settleTap.current?.(controller.current!.isSecondTap ? null : previousTap);
      if (touch && !tilted && !result.interactionActive) onTouchLayer?.("prepare", result.camera.zoom);
      if (!result.interactionActive) return;
      capture(result);
      publish(result);
    },
    onPointerMove: (event) => { if (controller.current!.hasPointer(event.pointerId)) move(event); },
    onPointerUp: (event) => { if (controller.current!.hasPointer(event.pointerId)) finish(event); },
    onPointerCancel: (event) => cancel(event.pointerId),
    onLostPointerCapture: (event) => {
      // Taking explicit viewport capture from a touched SVG child causes that
      // child's implicit capture to be lost. Only our own loss is cancellation.
      if (event.target === event.currentTarget) cancel(event.pointerId);
    },
    onClickCapture: (event) => {
      const native = event.nativeEvent as MouseEvent & { pointerType?: string };
      const pointerGenerated = event.detail !== 0 || Boolean(native.pointerType);
      if (controller.current!.suppressClick(pointerGenerated)) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
  };

  // The browser clicks the first tap before we know whether the next contact
  // will zoom. Wait only for 2D touch actions and discard invalidated targets.
  const handleTap: BoardTapHandler = (event, action) => {
    const tap = controller.current!.pendingTap;
    settleTap.current?.(null);
    if (!tap || !event.detail) return action();
    const target = event.currentTarget;
    const timer = window.setTimeout(() => settleTap.current?.(controller.current!.pendingTap), tap.expires - performance.now());
    settleTap.current = current => {
      window.clearTimeout(timer);
      settleTap.current = null;
      if (current === tap && target.isConnected && !target.closest('[inert], [aria-disabled="true"]')) action();
    };
  };
  const reset = () => publish(controller.current!.setCamera(fitCamera(bounds)), true, true);
  const zoomBy = (factor: number) => publish(controller.current!.setCamera(zoomCamera(controller.current!.camera, bounds, size, factor)), true, true);
  return { camera, viewBox: rendered.viewBox, scale: rendered.scale, reset, zoomBy, viewportRef, viewportProps, interactionActive, handleTap };
}
