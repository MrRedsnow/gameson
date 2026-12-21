"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { catanSoundEvents } from "@/lib/catan-sound-events";
import { CatanSoundPlayer, RESOURCE_SOUNDS, type CatanSoundId } from "@/lib/catan-sounds";
import type { CatanView, Resource } from "@/lib/catan";
import { storePreference } from "./store-preference";

const SOUND_KEY = "catan-sound-enabled";
const SOUND_PREFERENCE_EVENT = "catan-sound-preference";
const AUDIO_GESTURES = ["pointerdown", "pointerup", "touchend", "keydown"] as const;
let soundEnabledInMemory = true;
let storageUnavailable = false;

function soundPreference() {
  if (storageUnavailable) return soundEnabledInMemory;
  try { return window.localStorage.getItem(SOUND_KEY) !== "false"; } catch { return soundEnabledInMemory; }
}

function subscribeSoundPreference(listener: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === SOUND_KEY || event.key === null) listener(); };
  window.addEventListener("storage", storage);
  window.addEventListener(SOUND_PREFERENCE_EVENT, listener);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(SOUND_PREFERENCE_EVENT, listener);
  };
}

function setSoundPreference(enabled: boolean | null) {
  soundEnabledInMemory = enabled ?? true;
  storageUnavailable = !storePreference(SOUND_KEY, enabled);
  window.dispatchEvent(new Event(SOUND_PREFERENCE_EVENT));
  return !storageUnavailable;
}

export function useCatanSounds(game: CatanView, animationBaseline = 0) {
  const enabled = useSyncExternalStore(subscribeSoundPreference, soundPreference, () => true);
  const player = useRef<CatanSoundPlayer | null>(null);
  const previous = useRef(game);
  const baseline = useRef(animationBaseline);
  const pending = useRef<CatanSoundId[]>([]);
  const frame = useRef(0);

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pending.current = [];
    player.current?.stop();
  }, []);

  const unlock = useCallback(async () => {
    if (document.hidden || player.current?.running || !soundPreference() || typeof AudioContext === "undefined") return;
    try {
      player.current ??= new CatanSoundPlayer();
      await player.current.resume();
    } catch { /* A later gesture can retry audio initialization. */ }
  }, []);

  useEffect(() => {
    const hide = () => {
      if (document.hidden) stop();
      else if (player.current || window.navigator.userActivation?.hasBeenActive) void unlock();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      stop();
      player.current?.close();
      player.current = null;
    };
  }, [stop, unlock]);

  useEffect(() => {
    if (!enabled) { stop(); return; }
    const gesture = (event: Event) => {
      // A cold AudioContext can block the first drag. The trusted release
      // still unlocks audio in capture phase before a board click plays its cue.
      if (event.type === "pointerdown" && (event as PointerEvent).pointerType === "touch" &&
        event.target instanceof Element && event.target.closest("[data-catan-2d]")) return;
      if (event.isTrusted && window.navigator.userActivation?.isActive !== false) void unlock();
    };
    // Capture before board tap and keyboard handlers so the first action can play a cue.
    for (const event of AUDIO_GESTURES) document.addEventListener(event, gesture, true);
    if (window.navigator.userActivation?.hasBeenActive) void unlock();
    return () => {
      for (const event of AUDIO_GESTURES) document.removeEventListener(event, gesture, true);
    };
  }, [enabled, stop, unlock]);

  useEffect(() => {
    const last = previous.current;
    if (last.id !== game.id || last.me?.id !== game.me?.id || baseline.current !== animationBaseline) {
      previous.current = game;
      baseline.current = animationBaseline;
      stop();
      return;
    }
    // A delayed older snapshot must not become the next playback baseline.
    if (game.sequence < last.sequence) return;
    previous.current = game;
    // Advance the baseline while muted/hidden, so enabling never replays old events.
    if (!enabled || document.hidden || !player.current) return;
    const effects = catanSoundEvents(last, game);
    if (effects.includes("dice_roll")) void player.current.play(["dice_roll"], "ui");
    pending.current.push(...effects.filter((effect) => effect !== "dice_roll"));
    if (!pending.current.length || frame.current) return;
    const flush = () => {
      frame.current = 0;
      if (!soundPreference() || document.hidden) { pending.current = []; return; }
      // The dice overlay sets this class in its layout effect before effects run.
      if (document.documentElement.classList.contains("catan-dice-rolling")) { frame.current = requestAnimationFrame(flush); return; }
      const batch = pending.current;
      pending.current = [];
      void player.current?.play(batch);
    };
    flush();
  }, [game, enabled, animationBaseline, stop]);

  const toggle = async () => {
    const next = !soundPreference();
    setSoundPreference(next);
    if (next) await unlock();
    else stop();
  };
  const cue = (effect: "ui_cancel" | "ui_error") => {
    if (enabled && !document.hidden) void player.current?.play([effect], "ui");
  };
  const preview = (resource: Resource) => {
    if (enabled && !document.hidden) void player.current?.play([RESOURCE_SOUNDS[resource]], "preview");
  };
  return { enabled, toggle, preview, cue, reset: () => setSoundPreference(null) };
}
