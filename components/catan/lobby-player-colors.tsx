"use client";

import { useId, useRef, useState, type CSSProperties } from "react";
import { Check, ChevronDown, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PLAYER_COLORS, PLAYER_COLOR_NAMES } from "@/lib/catan";
import type { CatanLobbyPlayer, CatanOnlineState } from "@/lib/catan-live";
import { PlayerPhoto } from "./player-photos";

type LobbyPlayerColorsProps = {
  members: CatanLobbyPlayer[];
  playerId: string;
  online?: CatanOnlineState;
  hostId: string;
  busy: boolean;
  onColorChange: (color: number | null) => void;
  onRename?: (name: string) => Promise<boolean>;
  onRemove?: (playerId: string) => void;
};

function selectName(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

export function LobbyPlayerColors({ members, online, playerId, hostId, busy, onColorChange, onRename, onRemove }: LobbyPlayerColorsProps) {
  const colorId = useId();
  const preferredColor = members.find((member) => member.id === playerId)?.preferredColor;
  const [draft, setDraft] = useState<string | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const finishEdit = () => {
    setDraft(null);
    requestAnimationFrame(() => editButton.current?.focus());
  };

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
        const present = online?.onlineIds.includes(id);
        const ready = online?.readyIds.includes(id);
        if (id === playerId && onRename && draft !== null) return <li key={id}>
          <form className="catan-field catan-round-name" onSubmit={async (event) => {
            event.preventDefault();
            if (!busy && draft.trim() && (draft.trim() === name || await onRename(draft))) finishEdit();
          }}>
            <label htmlFor="catan-round-name">Dein Rundenname</label>
            <div className="catan-name-field">
              <Input id="catan-round-name" ref={selectName} value={draft} required maxLength={24}
                autoComplete="nickname" readOnly={busy} onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (!busy && event.key === "Escape") finishEdit(); }} />
              <Button type="submit" className="game-accept-action" size="icon" aria-label="Rundennamen speichern" disabled={busy || !draft.trim()}><Check /></Button>
              <Button type="button" variant="ghost" size="icon" aria-label="Umbenennen abbrechen" disabled={busy} onClick={finishEdit}><X /></Button>
            </div>
          </form>
        </li>;
        return <li key={id}>
          <span aria-hidden="true"><PlayerPhoto playerId={id} fallback={Array.from(name)[0]} /></span>
          <div>
            <strong>{name}{id === playerId ? " (du)" : ""}</strong>
            <div className="catan-lobby-player-meta">
              <small className="catan-lobby-player-color">
                {preferredColor !== undefined && <i className="catan-player-dot" aria-hidden="true" style={{ "--player-color": PLAYER_COLORS[preferredColor] } as CSSProperties} />}
                {preferredColor === undefined ? "Kein Wunsch" : PLAYER_COLOR_NAMES[preferredColor]}
              </small>
              {id === hostId && <small>Spielleitung</small>}
              {online && <small className="catan-seat-presence" data-online={present}>
                {present ? ready ? "Online · bereit" : "Online" : "Offline"}
              </small>}
            </div>
          </div>
          {onRename && id === playerId && <Button ref={editButton} type="button" variant="ghost" size="icon" disabled={busy}
            onClick={() => setDraft(name)} aria-label="Rundennamen ändern" title="Rundennamen ändern"><Pencil /></Button>}
          {onRemove && id !== playerId && <Button type="button" variant="ghost" size="icon" disabled={busy} onClick={() => onRemove(id)} aria-label={`${name} aus der Lobby entfernen`}><X /></Button>}
        </li>;
      })}
    </ul>
  </>;
}
