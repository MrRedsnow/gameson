"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { MapPin } from "lucide-react";
import { PLAYER_COLORS, type CatanView } from "@/lib/catan";
import { islandProjection, type BoardBounds, type BoardCameraFrame, type ScreenPoint, type ViewportSize } from "@/lib/catan-camera";
import { isMapPingCoordinate, type CatanMapPingEvent, type CatanReactions } from "@/lib/catan-reactions";
import type { BoardTapHandler } from "./use-board-camera";

export type MapPingOptions = { local: boolean; reactions?: CatanReactions; showOthers: boolean; hidden: boolean };
export type MapPingHandle = {
  paint: (frame: BoardCameraFrame) => void;
  place: (point: ScreenPoint) => boolean;
};

const LIFETIME_MS = 3000;
type Ping = CatanMapPingEvent & { id: number; color: string; name: string };

function Marker({ ping, remove }: { ping: Ping; remove: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => remove(ping.id), LIFETIME_MS);
    return () => clearTimeout(timer);
  }, [ping.id, remove]);
  return <div className="catan-map-ping" data-player-id={ping.playerId}
    style={{ "--player-color": ping.color, "--ping-duration": LIFETIME_MS + "ms" } as CSSProperties}>
    <span><MapPin aria-hidden="true" /><bdi>{ping.name}</bdi><span className="sr-only"> markiert eine Stelle auf der Insel.</span></span>
  </div>;
}

// The WebGL hit layer stands still during gestures. Follow the actual camera
// frames in all renderers and keep labels upright at a constant screen size.
export function MapPingLayer({ ref, game, options, bounds, size, tilted }: {
  ref: Ref<MapPingHandle>; game: CatanView; options: MapPingOptions; bounds: BoardBounds; size: ViewportSize; tilted: boolean;
}) {
  const { local, reactions, showOthers } = options;
  const layer = useRef<HTMLDivElement>(null);
  const frame = useRef<BoardCameraFrame | null>(null);
  const [pings, setPings] = useState<Ping[]>([]);
  const serial = useRef(0);
  const me = game.me?.id;
  if (!showOthers && pings.some(p => p.playerId !== me)) setPings(pings.filter(p => p.playerId === me));
  const remove = useCallback((id: number) => setPings(items => items.filter(item => item.id !== id)), []);
  const show = useCallback((event: CatanMapPingEvent) => {
    if (document.hidden || game.id !== event.gameId || (!showOthers && event.playerId !== me)) return;
    const player = game.players.find(p => p.id === event.playerId);
    if (!player) return;
    const ping = { ...event, id: ++serial.current, name: player.name, color: PLAYER_COLORS[player.color] };
    setPings(items => [...items.filter(item => item.playerId !== event.playerId), ping]);
  }, [game.id, game.players, me, showOthers]);
  useEffect(() => reactions?.subscribeMapPings(show), [reactions, show]);
  useEffect(() => {
    const clear = () => { if (document.hidden) setPings([]); };
    document.addEventListener("visibilitychange", clear);
    return () => document.removeEventListener("visibilitychange", clear);
  }, []);

  function paint(next: BoardCameraFrame) {
    frame.current = next;
    if (!pings.length) return;
    const { camera, scale } = next;
    const projection = tilted ? islandProjection(camera, bounds, size) : null;
    pings.forEach((ping, index) => {
      const node = layer.current?.children[index] as HTMLElement | undefined;
      if (!node) return;
      const x = (bounds.x + ping.x * bounds.width - camera.x) * scale;
      const y = (bounds.y + ping.y * bounds.height - camera.y) * scale;
      const dx = projection ? projection.a * x + projection.c * y : x;
      const dy = projection ? projection.b * x + projection.d * y : y;
      node.style.transform = `translate3d(${dx}px,${dy}px,0)`;
    });
  }
  useLayoutEffect(() => { if (frame.current) paint(frame.current); });
  useImperativeHandle(ref, () => ({
    paint,
    place(point) {
      if (!me) return false;
      const x = (point.x - bounds.x) / bounds.width;
      const y = (point.y - bounds.y) / bounds.height;
      if (!isMapPingCoordinate(x) || !isMapPingCoordinate(y)) return false;
      if (local || reactions?.sendMapPing(game.id, x, y)) show({ gameId: game.id, playerId: me, x, y });
      return true;
    },
  }));
  return <div ref={layer} className="catan-map-pings" aria-live="polite" aria-relevant="additions">
    {pings.map(ping => <Marker key={ping.id} ping={ping} remove={remove} />)}
  </div>;
}

// This one-shot target sits above buildings and placements, but inside the
// gesture controller so a pan or pinch still suppresses its following click.
export function MapPingTarget({ toggle, ground, layer, keyboard, close, handleTap }: {
  toggle: RefObject<HTMLButtonElement | null>; ground: RefObject<SVGGElement | null>;
  layer: RefObject<MapPingHandle | null>; keyboard: boolean; close: () => void; handleTap: BoardTapHandler;
}) {
  const target = useRef<HTMLButtonElement>(null);
  const [cursor, setCursor] = useState<ScreenPoint | null>(keyboard ? { x: 50, y: 50 } : null);
  const [outside, setOutside] = useState(false);
  useLayoutEffect(() => {
    const cancel = (event: Event) => {
      if (event.target instanceof Node && !toggle.current?.contains(event.target) && !target.current?.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      close();
      toggle.current?.focus({ preventScroll: true });
    };
    if (keyboard) target.current?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", cancel, true);
    document.addEventListener("focusin", cancel);
    document.addEventListener("keydown", escape, true);
    document.addEventListener("visibilitychange", close);
    return () => {
      document.removeEventListener("pointerdown", cancel, true);
      document.removeEventListener("focusin", cancel);
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("visibilitychange", close);
    };
  }, [toggle, close, keyboard]);

  return <button ref={target} type="button" className="catan-map-ping-target"
    aria-label="Karten-Ping setzen. Mit Pfeiltasten bewegen, mit Eingabe bestätigen oder mit Escape abbrechen."
    onKeyDown={event => {
      const dx = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
      const dy = Number(event.key === "ArrowDown") - Number(event.key === "ArrowUp");
      if (!dx && !dy) return;
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      const step = event.shiftKey ? 3 : 16;
      const limit = (v: number) => Math.min(99, Math.max(1, v));
      setCursor({ x: limit((cursor?.x ?? 50) + dx * step * 100 / rect.width), y: limit((cursor?.y ?? 50) + dy * step * 100 / rect.height) });
    }}
    onClick={event => {
      event.stopPropagation();
      const matrix = ground.current?.getScreenCTM();
      if (!matrix) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const point = event.detail === 0
        ? new DOMPoint(rect.left + rect.width * (cursor?.x ?? 50) / 100, rect.top + rect.height * (cursor?.y ?? 50) / 100)
        : new DOMPoint(event.clientX, event.clientY);
      const location = point.matrixTransform(matrix.inverse());
      handleTap(event, () => {
        if (!layer.current?.place(location)) { setOutside(true); return; }
        close();
        if (!event.detail) toggle.current?.focus({ preventScroll: true });
      });
    }}>
    <span role="status">{outside ? "Näher an die Insel" : cursor ? "Pfeiltasten · Enter" : "Tippe auf die Karte"}</span>
    {cursor && <MapPin aria-hidden="true" style={{ left: cursor.x + "%", top: cursor.y + "%" }} />}
  </button>;
}
