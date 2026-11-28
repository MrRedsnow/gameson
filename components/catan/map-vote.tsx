"use client";

import { Button } from "@/components/ui/button";
import type { Send } from "./play-primitives";

export function MapVoteActions({ mapId, resolvesTie, send, busy }: { mapId: string; resolvesTie: boolean; send: Send; busy: boolean }) {
  const type = resolvesTie ? "resolve_map_tie" : "map_vote";
  return <>
    <Button className="catan-map-vote-button catan-map-vote-reject" disabled={busy} onClick={() => void send({ type, mapId, accept: false })}>Ablehnen</Button>
    <Button className="catan-map-vote-button catan-map-vote-accept" disabled={busy} onClick={() => void send({ type, mapId, accept: true })}>Akzeptieren</Button>
  </>;
}
