"use client";

import { useEffect, useEffectEvent } from "react";
import { settleCatanCheat, type CatanGame } from "@/lib/catan";

/** A resumed local game keeps its original deadline, even after the tab was asleep. */
export function useLocalCheatTimer(game: CatanGame | null, save: (next: CatanGame) => void) {
  const deadline = game?.pendingCheat?.expiresAt;
  const settle = useEffectEvent(() => {
    if (!game) return;
    const next = settleCatanCheat(game);
    if (next !== game) save(next);
  });
  useEffect(() => {
    if (deadline === undefined) return;
    let timer: number;
    const check = () => {
      const delay = deadline - Date.now();
      if (delay > 0) timer = window.setTimeout(check, delay);
      else settle();
    };
    check();
    return () => window.clearTimeout(timer);
  }, [deadline]);
}
