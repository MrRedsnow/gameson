"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { CatanView } from "@/lib/catan";
import { defaultDesigns, readDesigns, roundDesigns, saveDesigns, type DesignChoices, type DesignView, type Reward } from "@/lib/catan-rewards";
import { storePreference } from "./store-preference";

const key = "catan-island-designs";
let fallback: string | null | undefined;

function snapshot() {
  if (fallback !== undefined) return fallback;
  try { return localStorage.getItem(key); } catch { return null; }
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => { if (!event.key || event.key === key) listener(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(key, listener);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(key, listener); };
}

function save(game: CatanView, settingsView: DesignView | null, choice?: Partial<DesignChoices>) {
  const raw = snapshot();
  const next = saveDesigns(game, raw, settingsView, choice);
  if (raw === next && fallback === undefined) return true;
  const saved = storePreference(key, next);
  fallback = saved ? undefined : next;
  window.dispatchEvent(new Event(key));
  return saved;
}

export function useIslandDesigns(game: CatanView, settingsOpen: boolean, view: DesignView) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const designs = useMemo(() => roundDesigns(game, readDesigns(raw), view), [game, raw, view]);
  const { scope, unseen, newShips } = designs;

  // The settings banner names every new reward immediately. Keep its markers
  // for this visit even after recording that the player has seen the banner.
  const [visit, setVisit] = useState<{ scope: string; rewards: Reward[] } | null>(null);
  if (!settingsOpen && visit) setVisit(null);
  if (settingsOpen && (!visit || visit.scope !== scope || unseen.some(id => !visit.rewards.includes(id)))) {
    const previous = visit?.scope === scope ? visit.rewards : [];
    setVisit({ scope, rewards: [...new Set([...previous, ...unseen])] });
  }

  useEffect(() => {
    if (newShips.length || (settingsOpen && unseen.length)) save(game, settingsOpen ? view : null);
  }, [game, settingsOpen, view, newShips, unseen]);

  const change = (choice: Partial<DesignChoices>) => save(game, view, choice);
  const newRewards = visit?.rewards.filter(id => designs.earned.includes(id)) ?? unseen;
  return { ...designs, newRewards, change, reset: () => change(defaultDesigns) };
}

export type IslandDesigns = ReturnType<typeof useIslandDesigns>;
