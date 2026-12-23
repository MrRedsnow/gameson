"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Bot, Check, Clock3, Flag, RotateCcw, UsersRound, WifiOff } from "lucide-react";
import { GameDialog } from "@/components/game-entry";
import { Button } from "@/components/ui/button";
import { PLAYER_COLORS, type PublicCatanPlayer } from "@/lib/catan";
import { CATAN_ABSENT_MS, type CatanOnlineState } from "@/lib/catan-live";
import { PlayerPhoto } from "./player-photos";

// The server advances the game. A background tab can skip ticks without losing time.
function useCountdown(deadline: number | null, serverOffsetMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === null) return;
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
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - serverOffsetMs - now) / 1000));
}

function clock(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function OnlineStatus({ players, playerId, online, serverOffsetMs = 0, offline, busy, onOpen, onVote }: {
  players: PublicCatanPlayer[]; playerId: string; online: CatanOnlineState; serverOffsetMs?: number;
  offline: boolean; busy: boolean; onOpen: () => void; onVote?: (vote: boolean) => Promise<boolean>;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const { turnSeconds, deadline, actors, onlineIds, botIds, abortVotes, abortNeeded } = online;
  const seconds = useCountdown(deadline, serverOffsetMs);
  const voted = abortVotes.includes(playerId);
  const voting = abortVotes.length > 0;
  const botTurn = actors.some(id => botIds.includes(id));
  const presence = offline ? "Verbindung unterbrochen" : `${onlineIds.length} von ${players.length} online`;
  const votes = `${abortVotes.length} von ${abortNeeded} Stimmen für den Abbruch`;
  const label = ["Onlinepartie öffnen", presence, botTurn && "Bot am Zug", voting && votes, seconds !== null && `Noch ${seconds} Sekunden`].filter(Boolean).join(", ");
  const Icon = offline ? WifiOff : voting ? Flag : botTurn ? Bot : UsersRound;

  async function vote() {
    if (!onVote || pending || busy || offline) return;
    setPending(true);
    setFailed(false);
    try { setFailed(!await onVote(!voted)); }
    catch { setFailed(true); }
    finally { setPending(false); }
  }

  return <>
    <button ref={trigger} type="button" className="catan-online-toggle" aria-label={label} aria-haspopup="dialog"
      aria-expanded={open} title={label} data-voting={voting || undefined} data-urgent={seconds !== null && seconds <= 10 || undefined}
      onClick={() => { onOpen(); setFailed(false); setOpen(true); }}>
      <span aria-hidden="true"><Icon />{botTurn && !offline ? "Bot" : voting ? `${abortVotes.length}/${abortNeeded}` : offline ? "" : `${onlineIds.length}/${players.length}`}</span>
      <strong aria-hidden="true">{seconds !== null ? clock(seconds) : offline ? "Offline" : voting ? "Abbruch" : "Online"}</strong>
    </button>
    <span className="sr-only" role="status">{voting && `${votes}. Öffne die Onlinepartie zum Abstimmen.`}</span>
    {open && <GameDialog theme="catan" className="catan-online-dialog" kicker={presence} title="Onlinepartie"
      closeLabel="Onlinepartie schließen" onClose={() => {
        setOpen(false);
        // The modal traps focus until it unmounts.
        requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
      }}
      footer={onVote && <>
        <strong role="status">{votes}</strong>
        <p>Mit {abortNeeded} Stimmen endet die Partie sofort. Ihr kehrt ohne Sieg in die Lobby zurück.</p>
        <Button type="button" className={voted ? undefined : "game-danger-action"} variant={voted ? "outline" : "default"}
          disabled={pending || busy || offline} onClick={() => void vote()}>
          {voted ? <><RotateCcw />Stimme zurückziehen</> : <><Flag />Für Abbruch stimmen</>}
        </Button>
        {failed && <p role="alert">Stimme nicht gespeichert. Bitte versuche es erneut.</p>}
      </>}>
      <ul className="catan-online-roster" aria-label="Verbindungsstatus">
        {players.map(player => {
          const bot = botIds.includes(player.id);
          const connected = onlineIds.includes(player.id);
          return <li key={player.id} style={{ "--player-color": PLAYER_COLORS[player.color] } as CSSProperties}>
            <PlayerPhoto playerId={player.id} />
            <div><strong>{player.name}{player.id === playerId && " (du)"}</strong>
              {actors.includes(player.id) && <small>Am Zug</small>}
              {abortVotes.includes(player.id) && <small><Check aria-hidden="true" />Für Abbruch</small>}
            </div>
            <span data-state={bot ? "bot" : connected ? "online" : "offline"}>
              {bot ? <><Bot aria-hidden="true" />Bot</> : connected ? "Online" : "Offline"}
            </span>
          </li>;
        })}
      </ul>
      <div className="catan-online-rules">
        <p><Clock3 aria-hidden="true" /><span><strong>Zugtimer {turnSeconds ? clock(turnSeconds) : "aus"}</strong>
          {seconds !== null && <span role="timer"> · Noch {clock(seconds)}</span>}
          {!!turnSeconds && <small>Bei Ablauf übernimmt das Spiel offene Pflichtaktionen. Für die Kartenwahl und das Abwerfen gilt jeweils eine eigene Frist.</small>}
        </span></p>
        <p><Bot aria-hidden="true" /><span><strong>Bot-Vertretung {online.substitute ? "an" : "aus"}</strong>
          {online.substitute && <small>Nach {CATAN_ABSENT_MS / 1000} Sekunden offline übernimmt ein Bot, bis du wieder da bist.</small>}
        </span></p>
      </div>
    </GameDialog>}
  </>;
}
