"use client";

import { useEffect, useState } from "react";
import { Bot, Clock3, Flag, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublicCatanPlayer } from "@/lib/catan";
import { CATAN_ABSENT_MS, type CatanOnlineState } from "@/lib/catan-live";

// The server advances the game. A background tab can skip ticks without losing time.
export function TurnTimer({ deadline, serverOffsetMs = 0 }: { deadline: number; serverOffsetMs?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const end = deadline - serverOffsetMs;
    let timer: number;
    function tick() {
      window.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      const left = end - time;
      if (left > 0) timer = window.setTimeout(tick, left % 1000 || 1000);
    }
    tick();
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", tick); };
  }, [deadline, serverOffsetMs]);
  const seconds = Math.max(0, Math.ceil((deadline - serverOffsetMs - now) / 1000));
  return <span className="catan-turn-timer" role="timer" aria-label={`Noch ${seconds} Sekunden`} data-urgent={seconds <= 10 || undefined}>
    <Clock3 aria-hidden="true" />{clock(seconds)}
  </span>;
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function PlayerPresence({ online, id, self, offline }: {
  online: CatanOnlineState; id: string; self: boolean; offline: boolean;
}) {
  // A lost connection tells us nothing about the other seats.
  const present = offline ? (self ? false : undefined) : online.onlineIds.includes(id);
  return <>
    <span className="catan-seat-presence" data-online={present}>
      {present === undefined ? "Unbekannt" : present ? "Online" : "Offline"}
    </span>
    {!offline && online.botIds.includes(id) && <span className="catan-seat-bot"><Bot aria-hidden="true" />Bot</span>}
  </>;
}

export function OnlineMatchDetails({ players, playerId, online, serverOffsetMs, offline, busy, onVote }: {
  players: PublicCatanPlayer[]; playerId: string; online: CatanOnlineState; serverOffsetMs?: number;
  offline: boolean; busy: boolean; onVote?: (vote: boolean) => Promise<boolean>;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const { turnSeconds, deadline, abortVotes, abortNeeded } = online;
  const voted = abortVotes.includes(playerId);
  const voters = players.filter(p => abortVotes.includes(p.id)).map(p => p.name);

  async function vote() {
    if (!onVote || pending || busy || offline) return;
    setPending(true);
    setFailed(false);
    try { setFailed(!await onVote(!voted)); }
    catch { setFailed(true); }
    finally { setPending(false); }
  }

  return <details className="catan-rule-section catan-online-details">
    <summary>
      <span className="catan-overview-link-copy">
        <strong>Onlinepartie</strong>
        <small>{voters.length ? <b>{voters.length} von {abortNeeded} Stimmen für den Abbruch</b> : "Zugtimer · Bot-Vertretung · Abbruch"}</small>
      </span>
      {deadline !== null && <TurnTimer deadline={deadline} serverOffsetMs={serverOffsetMs} />}
    </summary>
    <div className="catan-online-rules">
      <p><Clock3 aria-hidden="true" /><span><strong>Zugtimer {turnSeconds ? clock(turnSeconds) : "aus"}</strong>
        {!!turnSeconds && <small>Bei Ablauf übernimmt das Spiel offene Pflichtaktionen. Für die Kartenwahl und das Abwerfen gilt jeweils eine eigene Frist.</small>}
      </span></p>
      <p><Bot aria-hidden="true" /><span><strong>Bot-Vertretung {online.substitute ? "an" : "aus"}</strong>
        {online.substitute && <small>Nach {CATAN_ABSENT_MS / 1000} Sekunden offline übernimmt ein Bot, bis du wieder da bist.</small>}
      </span></p>
      {onVote && <>
        <p><Flag aria-hidden="true" /><span><strong>Spielabbruch</strong>
          <small>Mit {abortNeeded} Stimmen endet die Partie sofort. Ihr kehrt ohne Sieg in die Lobby zurück.</small>
          {voters.length > 0 && <small>Für den Abbruch {voters.length === 1 ? "stimmt" : "stimmen"} {voters.join(", ")}.</small>}
        </span></p>
        <Button type="button" className={voted ? undefined : "game-danger-action"} variant={voted ? "outline" : "default"}
          disabled={pending || busy || offline} onClick={() => void vote()}>
          {voted ? <><RotateCcw />Stimme zurückziehen</> : <><Flag />Für Abbruch stimmen</>}
        </Button>
        {failed && <p role="alert">Stimme nicht gespeichert. Bitte versuche es erneut.</p>}
      </>}
    </div>
  </details>;
}
