"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { CatanMapTheme } from "@/lib/catan-map-theme";

// Keep the previous boolean values as explicit choices. No value follows the lobby.
const KEY = "catan-winter-enabled";
const EVENT = "catan-winter-preference";
let memory: CatanMapTheme | null = null;
let storageUnavailable = false;

function snapshot(): CatanMapTheme | null {
  if (storageUnavailable) return memory;
  try {
    const saved = window.localStorage.getItem(KEY);
    if (saved === "true") return "winter";
    if (saved === "false") return "classic";
    return null;
  } catch { return memory; }
}

function subscribe(listener: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) listener(); };
  window.addEventListener("storage", storage);
  window.addEventListener(EVENT, listener);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener(EVENT, listener); };
}

export function useMapThemePreference() {
  const override = useSyncExternalStore(subscribe, snapshot, () => null);
  const setOverride = useCallback((value: CatanMapTheme | null) => {
    memory = value;
    try {
      if (value === null) window.localStorage.removeItem(KEY);
      else window.localStorage.setItem(KEY, String(value === "winter"));
      storageUnavailable = false;
    } catch { storageUnavailable = true; }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { override, setOverride };
}
