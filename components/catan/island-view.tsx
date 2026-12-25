"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { storePreference } from "./store-preference";

const views = ["map", "battery", "detailed", "simple"] as const;
export type IslandView = typeof views[number];
const DEFAULT_VIEW: IslandView = "detailed";
const VIEW_KEY = "catan-island-view";
let unsavedView: IslandView | undefined;
// Keep a failed load in 2D across local handoffs, without changing the next game's preference.
let fallbackGame: string | undefined;
let unavailable = false;
let checked = false;
let hintSeen = false;

export function is3DView(view: IslandView) {
  return view === "detailed" || view === "simple";
}

// Some browsers expose the constructor even though context creation is
// disabled. Probe once before downloading 3D assets or offering a switch to 3D.
export function supports3D() {
  if (!checked) {
    checked = true;
    try {
      const gl = typeof WebGL2RenderingContext !== "undefined" && document.createElement("canvas").getContext("webgl2");
      unavailable = !gl;
      if (gl) gl.getExtension("WEBGL_lose_context")?.loseContext();
    } catch { unavailable = true; }
  }
  return !unavailable;
}

function readView(game: string): IslandView {
  if (fallbackGame === game) return "map";
  if (unsavedView) return unsavedView;
  try {
    const saved = window.localStorage.getItem(VIEW_KEY);
    return views.find((view) => view === saved) ?? DEFAULT_VIEW;
  } catch { return DEFAULT_VIEW; }
}

function subscribe(listener: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key !== VIEW_KEY && event.key !== null) return;
    unsavedView = undefined;
    fallbackGame = undefined;
    listener();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(VIEW_KEY, listener);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(VIEW_KEY, listener);
  };
}

export function useIslandView(game: string) {
  const [notice, setNotice] = useState("");
  const [no3d, setNo3d] = useState(unavailable);
  const requested = useSyncExternalStore(subscribe, () => readView(game), () => DEFAULT_VIEW);
  const view = no3d && is3DView(requested) ? "map" : requested;
  const choose = useCallback((view: IslandView | null) => {
    setNotice("");
    fallbackGame = undefined;
    const saved = storePreference(VIEW_KEY, view);
    unsavedView = saved ? undefined : view ?? DEFAULT_VIEW;
    window.dispatchEvent(new Event(VIEW_KEY));
    return saved;
  }, []);
  const disable3D = useCallback(() => {
    unavailable = true;
    checked = true;
    setNo3d(true);
    try { hintSeen ||= localStorage.getItem("catan-3d-hint") === "seen"; } catch { /* memory only */ }
    if (!hintSeen) {
      hintSeen = true;
      try { localStorage.setItem("catan-3d-hint", "seen"); } catch { /* memory only */ }
      setNotice("Dieses Gerät unterstützt 3D nicht. Du kannst zwischen 2D und Batteriesparen wechseln.");
    }
  }, []);
  const fallback = useCallback((unsupported: boolean) => {
    if (unsupported) return disable3D();
    fallbackGame = game;
    window.dispatchEvent(new Event(VIEW_KEY));
    setNotice("3D ist gerade nicht verfügbar. Du kannst in 2D weiterspielen und es später erneut versuchen.");
  }, [game, disable3D]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 5200);
    return () => clearTimeout(timeout);
  }, [notice]);
  const checkSupport = () => {
    if (!supports3D()) disable3D();
  };
  return { view, choose, checkSupport, fallback, notice, no3d };
}
export type ViewControls = ReturnType<typeof useIslandView>;
