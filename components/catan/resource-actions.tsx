"use client";

import { ArrowDownLeft, ArrowUpRight, Landmark } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESOURCE_INFO, tradeRatio, type CatanView, type Resource } from "@/lib/catan";
import { Screen } from "./play-primitives";
import { ResourceIcon } from "./resource-icon";
import type { TradeShortcut } from "./trade-panel";

export function ResourceActions({ game, resource, busy, onClose, onTrade, onOffer }: {
  game: CatanView; resource: Resource; busy: boolean; onClose: () => void;
  onTrade: (shortcut: TradeShortcut) => void; onOffer: () => void;
}) {
  const me = game.me!;
  const own = game.players[game.currentPlayer].id === me.id;
  const count = me.resources[resource];
  const ratio = tradeRatio(game, me.id, resource);
  const label = RESOURCE_INFO[resource].label;
  const ready = game.phase === "main" && !busy;
  const hint = game.phase === "roll" ? "Handel ist nach dem Würfeln möglich."
    : game.phase !== "main" ? "Schließt zuerst die aktuelle Spielaufgabe ab."
    : !own ? "Bank und Hafen sind in deinem Zug verfügbar."
    : count < ratio ? `Noch ${ratio - count} ${label} für den Tausch mit der Bank.` : null;
  return <Screen title={label} subtitle={`${count} auf der Hand · ${ratio < 4 ? "Hafenkurs" : "Bankkurs"} ${ratio}:1`}
    headingIcon={<ResourceIcon resource={resource} />} onClose={onClose} className="catan-resource-actions">
    {game.trade ? <Button variant="outline" onClick={onOffer}>Offenen Handel ansehen</Button> : <>
      <div className="catan-quick-actions">
        <Button variant="outline" disabled={!ready || count === 0} onClick={() => onTrade({ resource, action: "offer" })}><ArrowUpRight />Anbieten</Button>
        <Button variant="outline" disabled={!ready} onClick={() => onTrade({ action: "request", wanted: { [resource]: 1 } })}><ArrowDownLeft />Anfragen</Button>
        <Button variant="outline" disabled={!ready || !own || count < ratio} onClick={() => onTrade({ resource, action: "bank" })}>
          <Landmark />{ratio} {label} tauschen
        </Button>
      </div>
      {hint && <p className="catan-inline-hint">{hint}</p>}
    </>}
  </Screen>;
}
