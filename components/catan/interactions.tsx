"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Check, Timer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isTradeRecipient, localActorId, type CatanGame, type CatanView } from "@/lib/catan";
import { constructionBatch } from "@/lib/catan-construction";
import { storePreference } from "./store-preference";

const coarsePointer = typeof window !== "undefined" ? window.matchMedia?.("(pointer: coarse)") : undefined;

function deviceOption(key: string, defaultValue?: boolean) {
  let unsaved: boolean | null | undefined;
  const read = () => {
    const deviceDefault = defaultValue ?? coarsePointer?.matches ?? false;
    if (unsaved !== undefined) return unsaved ?? deviceDefault;
    try {
      const saved = window.localStorage.getItem(key);
      if (saved === "true" || saved === "false") return saved === "true";
    } catch { /* Use the device default when storage is blocked. */ }
    return deviceDefault;
  };
  const write = (value: boolean | null) => {
    const saved = storePreference(key, value);
    unsaved = saved ? undefined : value;
    window.dispatchEvent(new Event(key));
    return saved;
  };
  const subscribe = (listener: () => void) => {
    const storage = (event: StorageEvent) => { if (!event.key || event.key === key) listener(); };
    window.addEventListener("storage", storage);
    window.addEventListener(key, listener);
    coarsePointer?.addEventListener("change", listener);
    return () => {
      window.removeEventListener("storage", storage);
      window.removeEventListener(key, listener);
      coarsePointer?.removeEventListener("change", listener);
    };
  };
  return { read, write, subscribe };
}

const holdOption = deviceOption("catan-hold-end-turn");
const vibrationOption = deviceOption("catan-vibration-enabled");
const otherReactionsOption = deviceOption("catan-show-other-reactions", true);
const vibrationSetting = () => typeof window.navigator.vibrate === "function" ? vibrationOption.read() : null;

// One pulse per confirmed update, even when a new settlement also grants resources.
function vibrateForChange(before: CatanGame | CatanView, game: CatanGame | CatanView, playerId: string, handoff = false) {
  if (document.hidden || !vibrationSetting()) return;
  const newTurn = game.phase !== "map_vote" && game.phase !== "finished" && game.players[game.currentPlayer].id === playerId
    && (before.phase === "map_vote" || before.turn !== game.turn || before.currentPlayer !== game.currentPlayer);
  const offer = (handoff || game.trade?.id !== before.trade?.id) && isTradeRecipient(game.trade, playerId);
  const built = constructionBatch(before, game)?.events.some((event) => event.ownerId === playerId);
  const gain = game.notifications?.some((notice) => notice.id > before.sequence && notice.id <= game.sequence &&
    notice.playerId === playerId && notice.tone === "gain" && (notice.kind === "resources" || notice.kind === "card"));
  const duration = newTurn ? 24 : offer ? 18 : built ? 16 : gain ? 12 : 0;
  if (!duration) return;
  try { window.navigator.vibrate(duration); } catch { /* Device policy may block haptics. */ }
}

export function useCatanInteractions(game: CatanView | null, animationBaseline = 0) {
  const hold = useSyncExternalStore(holdOption.subscribe, holdOption.read, () => false);
  const vibration = useSyncExternalStore(vibrationOption.subscribe, vibrationSetting, () => null);
  const showOtherReactions = useSyncExternalStore(otherReactionsOption.subscribe, otherReactionsOption.read, () => true);
  const previous = useRef({ game, animationBaseline });
  useEffect(() => {
    const last = previous.current;
    if (game && last.game && game.id === last.game.id && game.me?.id === last.game.me?.id && last.animationBaseline === animationBaseline) {
      if (game.sequence <= last.game.sequence) return;
      if (game.me) vibrateForChange(last.game, game, game.me.id);
    }
    previous.current = { game, animationBaseline };
  }, [game, animationBaseline]);
  return {
    hold, setHold: holdOption.write, vibration, setVibration: vibrationOption.write,
    showOtherReactions: game ? showOtherReactions : null, setShowOtherReactions: otherReactionsOption.write,
  };
}

// Observe local games once at page level, even when the previous hand stays visible during a build.
export function useLocalGameVibration(game: CatanGame | null) {
  const previous = useRef(game);
  useEffect(() => {
    const last = previous.current;
    previous.current = game;
    if (!last || !game || game.id !== last.id || game.sequence <= last.sequence) return;
    const actor = localActorId(game);
    vibrateForChange(last, game, actor, actor !== localActorId(last));
  }, [game]);
}

const HOLD_MS = 700;
type EndAction = () => void | Promise<void>;

export function EndTurnButton({ hold, disabled, onEnd }: { hold: boolean; disabled: boolean; onEnd: EndAction }) {
  if (hold && !disabled) return <HoldToEnd onEnd={onEnd} />;
  return <Button type="button" variant="outline" className="catan-end-turn" disabled={disabled} onClick={onEnd}>
    <Check aria-hidden="true" />Zug beenden
  </Button>;
}

function HoldToEnd({ onEnd }: { onEnd: EndAction }) {
  const [press, setPress] = useState<number | "Enter" | " " | null>(null);
  const finish = useEffectEvent(() => {
    setPress(null);
    if (!document.hidden) void onEnd();
  });
  useLayoutEffect(() => {
    if (press === null) return;
    const timer = window.setTimeout(() => finish(), HOLD_MS);
    const cancel = () => setPress(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); cancel(); }
    };
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", escape, true);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", escape, true);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [press]);
  const release = (event: { pointerId: number }) => { if (event.pointerId === press) setPress(null); };
  return <Button type="button" variant="outline" className="catan-end-turn catan-hold-end"
    aria-label="Zug beenden" aria-description="Zum Beenden gedrückt halten. Loslassen zum Abbrechen."
    data-holding={press !== null || undefined} style={{ "--hold-duration": `${HOLD_MS}ms` } as CSSProperties}
    onPointerDown={(event) => {
      if (event.isPrimary && event.button === 0 && press === null) setPress(event.pointerId);
    }}
    onPointerMove={(event) => {
      if (press !== event.pointerId) return;
      // Touch pointers have implicit capture, so leaving the button may not fire pointerleave.
      const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) setPress(null);
    }}
    onPointerLeave={release} onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}
    onBlur={() => setPress(null)} onContextMenu={(event) => event.preventDefault()}
    onKeyDown={(event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (!event.repeat && press === null) setPress(event.key);
    }}
    onKeyUp={(event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (press === event.key) setPress(null);
    }}
    onClick={(event) => {
      // Assistive technology can activate a button without pointer or keyboard events.
      if (event.detail === 0 && press === null) void onEnd();
    }}>
    <span>
      <strong><Timer aria-hidden="true" />Zug beenden</strong>
      <small>{press === null ? "Gedrückt halten" : "Loslassen zum Abbrechen"}</small>
    </span>
  </Button>;
}
