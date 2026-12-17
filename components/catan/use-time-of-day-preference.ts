"use client";

import { useSyncExternalStore } from "react";
import { isCatanTimeOfDay, type CatanTimeOfDay } from "@/lib/catan-time-of-day";

// Missing = inherit the lobby. An explicit "auto" follows the clock even
// when the host has picked a fixed time.
const KEY = "catan-3d-time-of-day";
const EVENT = "catan-time-of-day-preference";
let memory: CatanTimeOfDay | null = null;
let storageUnavailable = false;

function snapshot() {
  if (storageUnavailable) return memory;
  try {
    const saved = window.localStorage.getItem(KEY);
    return isCatanTimeOfDay(saved) ? saved : null;
  } catch { return memory; }
}

function subscribe(listener: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) listener(); };
  window.addEventListener("storage", storage);
  window.addEventListener(EVENT, listener);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener(EVENT, listener); };
}

function setOverride(value: CatanTimeOfDay | null) {
  memory = value;
  try {
    if (value === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, value);
    storageUnavailable = false;
  } catch { storageUnavailable = true; }
  window.dispatchEvent(new Event(EVENT));
}

export function useTimeOfDayPreference() {
  const override = useSyncExternalStore(subscribe, snapshot, () => null);
  return { override, setOverride };
}
