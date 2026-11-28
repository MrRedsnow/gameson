"use client";

import { useCallback, useSyncExternalStore } from "react";

const KEY = "catan-winter-enabled";
const EVENT = "catan-winter-preference";
let memory = false;
let storageUnavailable = false;

function snapshot() {
  if (storageUnavailable) return memory;
  try { return window.localStorage.getItem(KEY) === "true"; } catch { return memory; }
}

function subscribe(listener: () => void) {
  const storage = (event: StorageEvent) => { if (event.key === KEY || event.key === null) listener(); };
  window.addEventListener("storage", storage);
  window.addEventListener(EVENT, listener);
  return () => { window.removeEventListener("storage", storage); window.removeEventListener(EVENT, listener); };
}

export function useWinterPreference() {
  const enabled = useSyncExternalStore(subscribe, snapshot, () => false);
  const setEnabled = useCallback((value: boolean) => {
    memory = value;
    try { window.localStorage.setItem(KEY, String(value)); storageUnavailable = false; } catch { storageUnavailable = true; }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return { enabled, setEnabled };
}
