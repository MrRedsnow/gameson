"use client";

import { Suspense, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { CatanDiceOverlay } from "@/components/catan/dice";
import { CatanPhotoProvider } from "@/components/catan/player-photos";
import { CatanGameUI } from "@/components/catan/game-ui";
import type { CatanSpectatorState } from "@/lib/catan-live";
import { withServerOffset } from "@/lib/catan-time-of-day";
import "./spectator.css";

const REFRESH_INTERVAL_MS = 3000;

function SpectatorGame({ lobby, gameId }: { lobby: string; gameId: string }) {
  const [snapshot, setSnapshot] = useState<(CatanSpectatorState & { serverOffsetMs?: number }) | null>(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!lobby || !gameId) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ lobby, spectate: gameId });
    let timer: ReturnType<typeof setTimeout>;

    const refresh = async () => {
      try {
        if (!document.hidden) {
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
          const response = await fetch(`/api/catan?${query}`, { cache: "no-store", signal });
          if (controller.signal.aborted) return;
          if (response.status === 400 || response.status === 404) {
            setSnapshot(null);
            setError("Diese Partie ist nicht mehr verfügbar.");
            return;
          }
          if (!response.ok) throw new Error("Die Verbindung wurde unterbrochen.");
          const next = withServerOffset(await response.json() as CatanSpectatorState);
          if (controller.signal.aborted) return;
          setSnapshot((previous) => previous && previous.lobby.revision >= next.lobby.revision ? previous : next);
          setOffline(false);
          if (next.game.phase === "finished") return;
        }
      } catch {
        if (!controller.signal.aborted) setOffline(true);
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, REFRESH_INTERVAL_MS);
    };

    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [lobby, gameId]);

  const problem = error || (!lobby || !gameId ? "Öffne eine Partie über die Lobbyübersicht." : "");
  const showGame = snapshot && !problem;
  const backHref = lobby ? `/catan?${new URLSearchParams({ lobby, join: "1" })}` : "/catan";
  return <main className={`catan-shell${showGame ? " catan-shell-wide catan-shell-play" : ""}`}>
    <header className="catan-spectator-header">
      <a className="game-back-link" href={backHref}><ArrowLeft aria-hidden="true" />{lobby ? "Zur Lobbyübersicht" : "Zur Spielauswahl"}</a>
      <div className="catan-spectator-label">
        {showGame && <h1 title={snapshot.lobby.name}>{snapshot.lobby.name}</h1>}
        <span>Zuschauermodus</span>
      </div>
    </header>
    {showGame ? <CatanPhotoProvider access={{ lobbyId: lobby, spectate: gameId }} players={snapshot.game.players}>
      <CatanGameUI game={snapshot.game} defaultMapTheme={snapshot.lobby.mapTheme} defaultTimeOfDay={snapshot.lobby.timeOfDay} serverOffsetMs={snapshot.serverOffsetMs} busy={false} local={false} offline={offline} lobbyHref={backHref} />
      <CatanDiceOverlay game={snapshot.game} defaultMapTheme={snapshot.lobby.mapTheme} />
    </CatanPhotoProvider> : <section className="catan-panel">
      {problem ? <p role="alert">{problem}</p> : <p role="status">{offline ? "Die Verbindung fehlt. Wir versuchen es erneut." : "Partie wird geladen …"}</p>}
    </section>}
  </main>;
}

function SpectatorEntry() {
  const params = useSearchParams();
  const lobby = params.get("lobby")?.trim().toUpperCase() ?? "";
  const gameId = params.get("game")?.trim() ?? "";
  return <SpectatorGame key={`${lobby}:${gameId}`} lobby={lobby} gameId={gameId} />;
}

export default function CatanSpectatorPage() {
  return <Suspense fallback={<main className="catan-shell"><p role="status">Partie wird geladen …</p></main>}><SpectatorEntry /></Suspense>;
}
