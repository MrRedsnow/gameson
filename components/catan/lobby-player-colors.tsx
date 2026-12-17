"use client";

import { useId, type CSSProperties } from "react";
import { ChevronDown, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLAYER_COLORS, PLAYER_COLOR_NAMES } from "@/lib/catan";
import type { CatanLobbyPlayer } from "@/lib/catan-live";

type LobbyPlayerColorsProps = {
  members: CatanLobbyPlayer[];
  playerId: string;
  hostId: string;
  busy: boolean;
  onColorChange: (color: number | null) => void;
  onRemove?: (playerId: string) => void;
};

export function LobbyPlayerColors({ members, playerId, hostId, busy, onColorChange, onRemove }: LobbyPlayerColorsProps) {
  const colorId = useId();
  const preferredColor = members.find((member) => member.id === playerId)?.preferredColor;

  return <>
    <div className="catan-lobby-select catan-lobby-color-wish">
      <label htmlFor={colorId}>Deine Wunschfarbe</label>
      <div className="catan-lobby-select-control">
        <select id={colorId} value={preferredColor ?? ""} disabled={busy} aria-describedby={`${colorId}-help`} onChange={(event) => {
          const { value } = event.currentTarget;
          onColorChange(value === "" ? null : Number(value));
        }}>
          <option value="">Kein Wunsch</option>
          {PLAYER_COLOR_NAMES.map((name, color) => <option key={name} value={color}>{name}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </div>
      <small id={`${colorId}-help`}>Dieser Browser merkt sich deine Wahl. Bei gleichen Wünschen entscheidet beim Start das Los.</small>
    </div>
    <ul className="catan-lobby-players">
      {members.map((member) => {
        const { id, name, preferredColor } = member;
        return <li key={id}>
          <span aria-hidden="true">{name.slice(0, 1)}</span>
          <div>
            <strong>{name}{id === playerId ? " (du)" : ""}</strong>
            <div className="catan-lobby-player-meta">
              <small className="catan-lobby-player-color">
                {preferredColor !== undefined && <i className="catan-player-dot" aria-hidden="true" style={{ "--player-color": PLAYER_COLORS[preferredColor] } as CSSProperties} />}
                {preferredColor === undefined ? "Kein Wunsch" : PLAYER_COLOR_NAMES[preferredColor]}
              </small>
              {id === hostId && <small>Spielleitung</small>}
            </div>
          </div>
          {onRemove && id !== playerId && <Button type="button" variant="ghost" size="icon" disabled={busy} onClick={() => onRemove(id)} aria-label={`${name} aus der Lobby entfernen`}><X /></Button>}
        </li>;
      })}
    </ul>
  </>;
}
