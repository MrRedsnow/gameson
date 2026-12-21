"use client";

import { useState, type ReactNode } from "react";
import { CirclePlay, FileBadge, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEVELOPMENT_INFO, RESOURCE_INFO, canAfford, emptyResources, requiredDiscard, resourceCount, type CatanView, type Development, type Resource } from "@/lib/catan";
import { developmentGroups } from "@/lib/catan-ux";
import { DevelopmentArt } from "./development-art";
import { ResourceAmounts, ResourceChoices, Screen, type Send } from "./play-primitives";

export function Discard({ game, send, busy, onClose }: { game: CatanView; send: Send; busy: boolean; onClose?: () => void }) {
  const [bag, setBag] = useState(emptyResources());
  const needed = requiredDiscard(game);
  const penalty = game.cheatPenalty;
  const notice = penalty && game.notifications?.find((entry) => entry.kind === "cheat_caught" && entry.actionId === penalty.attemptId);
  const confirm = () => send(penalty
    ? { type: "pay_cheat_penalty", attemptId: penalty.attemptId, resources: bag }
    : { type: "discard", resources: bag });
  return <Screen onClose={onClose} title="Rohstoffe abgeben" eyebrow={penalty ? "Strafe fürs Mogeln" : "Eine 7 wurde gewürfelt"} headingIcon={<WalletCards />} className="catan-discard"
    actions={<Button className="catan-primary" disabled={busy || resourceCount(bag) !== needed || !canAfford(game.me!.resources, bag)} onClick={confirm}>Abgabe bestätigen</Button>}>
    {notice ? <div className="catan-mogeln-rules" role="alert"><strong>{notice.title}</strong><p>{notice.message}</p></div>
      : <p className="catan-inline-hint">Wähle genau <strong>{needed}</strong> {needed === 1 ? "Rohstoffkarte" : "Rohstoffkarten"}. Entwicklungskarten bleiben bei dir.</p>}
    <ResourceAmounts label="Abgeben" value={bag} maximum={game.me!.resources} limit={needed} onChange={setBag} disabled={busy} />
  </Screen>;
}

function DevelopmentCards({ game, busy, send, turnActions, onClose }: { game: CatanView; busy: boolean; send: Send; turnActions?: ReactNode; onClose?: () => void }) {
  const [selected, setSelected] = useState<Development | null>(null); const [choosing, setChoosing] = useState(false);
  const [choiceStep, setChoiceStep] = useState(0);
  const [first, setFirst] = useState<Resource>("wood"); const [second, setSecond] = useState<Resource>("grain");
  const groups = developmentGroups(game); const group = groups.find((item) => item.type === selected); const card = group?.card; const reason = group?.reason;
  const list = () => { setSelected(null); setChoosing(false); setChoiceStep(0); };
  const required = Math.min(2, resourceCount(game.bank)); const chosen = emptyResources(); if (required > 0) chosen[first]++; if (required > 1) chosen[second]++;
  if (!groups.length) return <Screen onClose={onClose} title="Entwicklungskarten" headingIcon={<FileBadge />} className="catan-cards-screen" actions={<Button className="catan-primary" disabled><CirclePlay />Karte spielen</Button>}><div className="catan-empty-state catan-cards-empty"><div className="catan-card-illustration" aria-hidden="true"><FileBadge className="catan-card-illustration-icon" /></div><h3>Noch keine Entwicklungskarten</h3><p>Eine Karte pro Zug ist spielbar,<br />auch vor dem Würfeln.</p></div></Screen>;
  if (!card) return <Screen onClose={onClose} title="Entwicklungskarten" headingIcon={<FileBadge />} className="catan-cards-screen" motionKey="list" actions={turnActions}>
    <div className="catan-development-list">{groups.map((item) => (
      <button type="button" className={`catan-development-choice catan-menu-choice ${item.reason ? "is-unavailable" : "is-playable"}`} key={item.type} onClick={() => { setSelected(item.type); setChoosing(false); setChoiceStep(0); }}>
        <DevelopmentArt type={item.type} />
        <span>
          <strong>{DEVELOPMENT_INFO[item.type].label}</strong>
          <small>{item.reason || "Spielbar"}{item.fresh && item.type !== "victory" ? ` · ${item.fresh} neu gekauft` : ""}</small>
        </span>
        <b aria-label={`${item.count} ${item.count === 1 ? "Karte" : "Karten"}`}>{item.count}×</b>
      </button>
    ))}</div>
  </Screen>;
  const firstOfTwo = card.type === "plenty" && required > 1 && choiceStep === 0;
  if (choosing && ["plenty", "monopoly"].includes(card.type)) return <Screen motionKey={`resource-${choiceStep}`} onClose={onClose} title={DEVELOPMENT_INFO[card.type].label} headingIcon={<FileBadge />} eyebrow={card.type === "plenty" && required > 1 ? `Rohstoff ${choiceStep + 1} von 2` : undefined} back={() => choiceStep ? setChoiceStep(0) : setChoosing(false)} actions={<Button className="catan-primary" disabled={busy || Boolean(reason) || (card.type === "plenty" && (firstOfTwo ? game.bank[first] < 1 : !canAfford(game.bank, chosen)))} onClick={async () => { if (firstOfTwo) setChoiceStep(1); else if (await send({ type: "play_development", cardId: card.id, resource: first, resources: chosen })) list(); }}>{firstOfTwo ? "Weiter: Zweiter Rohstoff" : "Karte bestätigen"}</Button>}>
    <p className="catan-inline-hint">{choiceStep ? `Bereits gewählt: 1 ${RESOURCE_INFO[first].label}. Wähle deinen zweiten Rohstoff.` : DEVELOPMENT_INFO[card.type].description}</p>
    <ResourceChoices label={card.type === "monopoly" ? "Diesen Rohstoff fordern" : choiceStep ? "Zweiter Rohstoff" : "Erster Rohstoff"} value={choiceStep ? second : first} onChange={choiceStep ? setSecond : setFirst} counts={card.type === "plenty" ? game.bank : undefined} disabled={busy} />
    <p className="catan-inline-hint" role="status">{reason || (card.type === "plenty" ? !required ? "Die Bank ist leer. Du würdest keine Rohstoffe erhalten." : (firstOfTwo ? !game.bank[first] : !canAfford(game.bank, chosen)) ? "Von dieser Auswahl hat die Bank nicht genug. Die Zahlen zeigen den Bankbestand." : "Die Zahlen zeigen den verfügbaren Bankbestand." : "Alle anderen geben dir ihre Karten dieser Rohstoffart.")}</p>
  </Screen>;
  return <Screen motionKey="detail" onClose={onClose} title="Kartendetails" className="catan-cards-screen catan-card-detail" back={list} actions={
    card.type === "victory" ? turnActions : <Button className="catan-primary" disabled={busy || Boolean(reason)} onClick={async () => { if (["plenty", "monopoly"].includes(card.type)) { setChoiceStep(0); setChoosing(true); } else if (await send({ type: "play_development", cardId: card.id })) list(); }}>{DEVELOPMENT_INFO[card.type].label} ausspielen</Button>
  }>
    <article className={`catan-development-card${reason ? "" : " is-playable"}`}>
      <header><DevelopmentArt type={card.type} /><h3>{DEVELOPMENT_INFO[card.type].label} · {group!.count}×</h3></header>
      <p>{DEVELOPMENT_INFO[card.type].description}</p>
      <p className="catan-inline-hint">{card.type === "victory" ? `+${group!.count} ${group!.count === 1 ? "Siegpunkt" : "Siegpunkte"} · bereits in deinem Punktestand enthalten` : reason || "Spielbar · höchstens eine Entwicklungskarte pro Zug"}</p>
    </article>
  </Screen>;
}

export function CardsPanel({ game, busy, send, turnActions, onClose }: { game: CatanView; busy: boolean; send: Send; turnActions?: ReactNode; onClose?: () => void }) {
  const me = game.me!;
  if (requiredDiscard(game)) return <Discard onClose={onClose} key={`${game.turn}-${me.id}-${game.cheatPenalty?.attemptId ?? "seven"}`} game={game} busy={busy} send={send} />;
  return <DevelopmentCards onClose={onClose} game={game} busy={busy} send={send} turnActions={turnActions} />;
}
