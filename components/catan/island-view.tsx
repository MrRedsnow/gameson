"use client";

import { useCallback, useEffect, useState } from "react";
import { BatteryCharging, Box, Map as MapIcon, Pyramid, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

const views = ["map", "battery", "detailed", "simple"] as const;
export type IslandView = typeof views[number];
const DEFAULT_VIEW: IslandView = "detailed";
const labels = { map: "Lebendige Insel in 2D", battery: "Batteriesparen in 2D", detailed: "Detailreiches 3D", simple: "Vereinfachtes 3D" };
const icons = { map: MapIcon, battery: BatteryCharging, detailed: Box, simple: Pyramid };
const SESSION_KEY = "catan-island-view";
let lastView: { game: string; view: IslandView } | undefined;
let unavailable = false;
let checked = false;
let hintSeen = false;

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
  if (typeof window === "undefined") return DEFAULT_VIEW;
  if (lastView?.game === game) return lastView.view;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(SESSION_KEY) ?? "null");
    if (saved?.game === game && views.includes(saved.view)) return saved.view;
  } catch { /* The in-memory choice still survives a handoff. */ }
  return DEFAULT_VIEW;
}

// The board is remounted after map voting and the whole UI between local
// players. The view belongs to this tab and game, never to the lobby.
export function useIslandView(game: string) {
  const [selection, setSelection] = useState(() => ({ game, view: readView(game) }));
  const [notice, setNotice] = useState("");
  const [no3d, setNo3d] = useState(unavailable);
  const requested = selection.game === game ? selection.view : readView(game);
  const view = no3d && (requested === "detailed" || requested === "simple") ? "map" : requested;
  const next = views[(views.indexOf(view) + 1) % (no3d ? 2 : 4)];
  const choose = useCallback((view: IslandView) => {
    lastView = { game, view };
    try { window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(lastView)); } catch { /* private storage */ }
    setSelection(lastView);
  }, [game]);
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
    choose("map");
    if (unsupported) disable3D();
    else setNotice("3D ist gerade nicht verfügbar. Du kannst in 2D weiterspielen und es später erneut versuchen.");
  }, [choose, disable3D]);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 5200);
    return () => clearTimeout(timeout);
  }, [notice]);
  const cycle = () => {
    setNotice("");
    if (next === "battery" && !supports3D()) {
      choose(next);
      disable3D();
    } else if (next === "detailed" && !supports3D()) fallback(true);
    else choose(next);
  };
  return { view, next, cycle, fallback, notice, no3d };
}
export type ViewControls = ReturnType<typeof useIslandView>;

export function IslandViewButton({ controls: { view, next, cycle }, loading }: { controls: ViewControls; loading: boolean }) {
  const Icon = icons[view];
  const label = `Ansicht: ${labels[view]}${loading ? " wird geladen" : ""}. Wechseln zu ${labels[next]}`;
  return <Button type="button" variant="outline" size="icon" className="catan-view-switch"
    data-catan-view={view} aria-label={label} title={label} aria-busy={loading} onClick={cycle}>
    <span key={view} aria-hidden="true"><Icon />{view === "detailed" && <Sparkles />}</span>
  </Button>;
}
