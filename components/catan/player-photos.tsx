"use client";

import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import type { Profile } from "@/lib/account";
import type { GameSession } from "@/lib/game-session";

type Photos = Record<string, string>;
type Access = GameSession | { lobbyId: string; overview: true } | { lobbyId: string; spectate: string };
const empty: Photos = {};
const PlayerPhotos = createContext<Photos>(empty);

// Keep photos out of game snapshots, moves and local saves. Scope them to this viewer and roster.
export function CatanPhotoProvider({ access, players, profile, children }: {
  access: Access | null;
  players?: readonly { id: string }[];
  profile?: Profile | null;
  children: ReactNode;
}) {
  const query = new URLSearchParams({ avatars: "1", lobby: access?.lobbyId ?? "" });
  if (access && "overview" in access) query.set("overview", "1");
  if (access && "spectate" in access) query.set("spectate", access.spectate);
  const token = access && "token" in access ? access.token : undefined;
  const url = access && players?.length ? `/api/catan?${query}` : null;
  const roster = players?.map(player => player.id).join(",");
  const scope = useMemo(() => ({ url, token, roster, profile }), [url, token, roster, profile]);
  const [snapshot, setSnapshot] = useState<{ scope: typeof scope; photos: Photos }>();

  useEffect(() => {
    if (!scope.url) return;
    const url = scope.url;
    let tag: string | null = null;
    let timer: number;
    let pending: AbortController | undefined;
    async function refresh() {
      window.clearTimeout(timer);
      pending?.abort();
      if (document.hidden) return;
      const request = new AbortController();
      pending = request;
      const headers = new Headers();
      if (scope.token) headers.set("Authorization", `Bearer ${scope.token}`);
      if (tag) headers.set("If-None-Match", tag);
      try {
        const response = await fetch(url, {
          cache: "no-store", headers, signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
        });
        if (response.status === 304) return;
        if (!response.ok) throw new Error();
        const { avatars } = await response.json() as { avatars: Photos };
        if (request.signal.aborted) return;
        tag = response.headers.get("ETag");
        setSnapshot({ scope, photos: avatars ?? empty });
      } catch {
        if (request.signal.aborted) return;
        tag = null;
        setSnapshot(undefined);
      } finally {
        if (!request.signal.aborted) timer = window.setTimeout(refresh, 60_000);
      }
    }
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      pending?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [scope]);

  return <PlayerPhotos.Provider value={snapshot?.scope === scope ? snapshot.photos : empty}>{children}</PlayerPhotos.Provider>;
}

export function PlayerPhoto({ playerId, fallback, style }: {
  playerId: string; fallback?: ReactNode; style?: CSSProperties;
}) {
  const photo = useContext(PlayerPhotos)[playerId];
  const [broken, setBroken] = useState<string>();
  if (typeof photo !== "string" || !photo.startsWith("data:image/jpeg;base64,") || photo === broken) {
    return fallback ?? <i className="catan-player-dot" aria-hidden="true" style={style} />;
  }
  return <picture className="catan-player-photo" style={style}>
    <img alt="" src={photo} width={42} height={42} draggable={false} onError={() => setBroken(photo)} />
  </picture>;
}
