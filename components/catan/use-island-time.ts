"use client";

import { useEffect, useState } from "react";
import { resolveIslandTime, type CatanTimeOfDay, type IslandTime } from "@/lib/catan-time-of-day";

const hour = 3_600_000;

export function useIslandTime(enabled: boolean, choice: CatanTimeOfDay, serverOffsetMs?: number): IslandTime {
  const [automatic, setAutomatic] = useState<IslandTime>("noon");
  useEffect(() => {
    if (!enabled || choice !== "auto") return;
    const controller = new AbortController();
    let offset = serverOffsetMs ?? 0;
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      if (document.hidden || controller.signal.aborted) return;
      const now = Date.now() + offset;
      setAutomatic(resolveIslandTime("auto", now));
      // All Berlin phase boundaries fall on full hours, including DST days.
      timer = window.setTimeout(refresh, hour - now % hour + 50);
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    // Online seats already have a server sample. A local game can also run
    // offline, so keep the device's current instant if the request fails.
    if (serverOffsetMs === undefined) {
      void fetch("/api/catan?clock=1", { cache: "no-store", signal: controller.signal })
        .then(response => response.ok ? response.json() : null)
        .then(clock => {
          if (!clock || typeof clock !== "object" || !("serverNow" in clock) ||
            typeof clock.serverNow !== "number" || !Number.isFinite(clock.serverNow)) return;
          offset = clock.serverNow - Date.now();
          refresh();
        })
        .catch(() => {});
    }
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, choice, serverOffsetMs]);
  return choice === "auto" ? automatic : choice;
}
