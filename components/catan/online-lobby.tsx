"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { CATAN_ABSENT_MS, CATAN_PATCH_READ_SECONDS, CATAN_TURN_SECONDS, type CatanOnlineState, type CatanSavedSeat } from "@/lib/catan-live";

export function OnlineRules({ online, busy, onChange }: {
  online: CatanOnlineState; busy: boolean;
  onChange: (settings: { turnSeconds: number } | { substitute: boolean }) => void;
}) {
  return <>
    <div className="catan-field catan-lobby-select catan-lobby-timer">
      <label htmlFor="catan-turn-seconds"><strong>Zugtimer</strong></label>
      <div className="catan-lobby-select-control">
        <select id="catan-turn-seconds" value={online.turnSeconds} disabled={busy} aria-describedby="catan-clock-help"
          onChange={event => onChange({ turnSeconds: Number(event.currentTarget.value) })}>
          {CATAN_TURN_SECONDS.map(seconds => <option key={seconds} value={seconds}>{seconds ? seconds + " Sekunden" : "Aus"}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </div>
      <small id="catan-clock-help">Bei Zeitablauf erledigt das Spiel Pflichtaktionen und beendet den Zug. Für die erste Kartenwahl gibt es {CATAN_PATCH_READ_SECONDS} Sekunden zusätzlich. Ohne Antwort zählt ein Ja.</small>
    </div>
    <div className="catan-target catan-discoverable">
      <label htmlFor="catan-substitute"><strong>Bot-Vertretung</strong>
        <small>Nach {CATAN_ABSENT_MS / 1000} Sekunden ohne Verbindung übernimmt ein Bot. Er darf bauen, Karten spielen und mit der Bank handeln. Sobald du zurück bist, spielst du selbst weiter.</small>
      </label>
      <Switch id="catan-substitute" checked={online.substitute} disabled={busy}
        onCheckedChange={substitute => onChange({ substitute })} />
    </div>
  </>;
}

export function ReadyButton({ online, playerId, count, busy, onChange }: {
  online: CatanOnlineState; playerId: string; count: number; busy: boolean; onChange: (ready: boolean) => void;
}) {
  const ready = online.readyIds.includes(playerId);
  return <div className="catan-ready">
    <span role="status">{online.readyIds.length} von {count} bereit</span>
    <Button type="button" disabled={busy} variant="outline" aria-pressed={ready} onClick={() => onChange(!ready)}>
      <Check aria-hidden="true" />{ready ? "Bereit zurücknehmen" : "Ich bin bereit"}
    </Button>
  </div>;
}

export function AccountSeats({ busy, onResume }: { busy: boolean; onResume: (id: string) => void }) {
  const [seats, setSeats] = useState<CatanSavedSeat[]>([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/catan?mine=1", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]) })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json() as { seats: CatanSavedSeat[] };
        if (!controller.signal.aborted) { setSeats(data.seats); setFailed(false); }
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);
  if (failed) return <Button className="catan-resume" variant="outline" onClick={() => setAttempt(value => value + 1)}>Meine Partien erneut laden</Button>;
  if (!seats.length) return null;
  return <section className="catan-seats" aria-label="Meine Onlinepartien">
    <h2>Meine Onlinepartien</h2>
    <p>Beim Fortsetzen wird dein Platz auf dem bisherigen Gerät geschlossen.</p>
    {seats.map(seat => <button type="button" key={seat.lobbyId} disabled={busy} onClick={() => onResume(seat.lobbyId)}>
      <span><strong>{seat.name}</strong><small>{seat.playerName} · {seat.playing ? "Partie läuft" : "In der Lobby"}</small></span>
      <span><RotateCcw aria-hidden="true" /> Fortsetzen</span>
    </button>)}
  </section>;
}
