"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowRightLeft, ChevronRight, FileBadge, Hourglass, Landmark, Minus, Plus, Tag, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLAYER_COLORS, RESOURCES, RESOURCE_INFO, catanResourceCardsPerType, emptyResources, isTradeRecipient, resourceCount, tradeRatio, type CatanView, type Resource, type Resources } from "@/lib/catan";
import { missingResources } from "@/lib/catan-ux";
import { ResourceIcon } from "./board";
import { BagText, ResourceChoices, Screen, type Send } from "./play-primitives";
import { PlayerPhoto } from "./player-photos";

export function TradeInventoryPreview({ resources, give, receive, unavailable, showReason = true }: { resources: Resources; give: Partial<Resources>; receive: Partial<Resources>; unavailable?: string; showReason?: boolean }) {
  const reason = unavailable || missingResources(resources, give);
  const changes = RESOURCES.map((resource) => ({ resource, amount: (receive[resource] ?? 0) - (give[resource] ?? 0) }))
    .filter(({ amount }) => amount !== 0)
    .sort((a, b) => Math.sign(a.amount) - Math.sign(b.amount));
  return <section className="catan-trade-result" aria-label="Rohstoffvorschau">
    <h3>Dein Bestand danach</h3>
    <div>{changes.map(({ resource, amount }) => <span key={resource} className={amount > 0 ? "is-gain" : "is-loss"}><ResourceIcon resource={resource} /><strong>{RESOURCE_INFO[resource].label}</strong><b>{`${amount > 0 ? "+" : "-"}${Math.abs(amount)}`}</b><small>{reason ? "Danach —" : `Danach ${resources[resource] + amount}`}</small></span>)}</div>
    {reason && showReason && <p className="catan-inline-hint" role="status">{reason}</p>}
  </section>;
}

type View = "choice" | "offers" | "bank" | "who" | "compose";
const firstAcceptanceHint = "Die erste Annahme schließt das Angebot ab.";

function signedQuantity(quantity: number) {
  if (quantity === 0) return "0";
  return `${quantity < 0 ? "−" : "+"}${Math.abs(quantity)}`;
}

function summarizeQuantities(quantities: Resources, sign: -1 | 1) {
  return RESOURCES.filter((resource) => quantities[resource] * sign > 0)
    .map((resource) => `${signedQuantity(quantities[resource])} ${RESOURCE_INFO[resource].label}`)
    .join(", ") || "Keine Rohstoffe";
}

export type TradeShortcut =
  | { action: "request"; wanted: Partial<Resources> }
  | { action: "offer"; resource: Resource }
  | { action: "bank"; resource: Resource };

type TradePanelProps = { shortcut?: TradeShortcut | null; game: CatanView; send: Send; busy: boolean; menuOpen?: boolean; turnActions?: ReactNode; onClose?: () => void };

export function TradePanel({ game, send, busy, menuOpen = true, shortcut = null, turnActions, onClose }: TradePanelProps) {
  const me = game.me!; const active = game.players[game.currentPlayer]; const isTurn = active.id === me.id; const open = game.phase === "main";
  const recipients = game.players.filter((p) => p.id !== me.id && (isTurn || p.id === active.id));
  const onlyRecipient = recipients.length === 1 ? recipients[0] : undefined;
  const [view, setView] = useState<View>("choice"); const [toId, setToId] = useState<string | null>("");
  const [give, setGive] = useState<Resource>("wood"); const [receive, setReceive] = useState<Resource>("brick");
  const [quantities, setQuantities] = useState(emptyResources);
  const offer = game.trade; const partner = recipients.find((p) => p.id === toId); const toAll = toId === null && isTurn;
  const recipientName = toAll ? "alle" : partner?.name;
  const incoming = isTradeRecipient(offer, me.id);
  const [navigation, setNavigation] = useState({ turn: game.turn, offerId: offer?.id, shortcut: null as TradeShortcut | null });
  const start = shortcut && shortcut !== navigation.shortcut && menuOpen && open && !offer;
  if (game.turn !== navigation.turn || offer?.id !== navigation.offerId || shortcut !== navigation.shortcut || (!menuOpen && view !== "choice")) {
    setNavigation({ turn: game.turn, offerId: offer?.id, shortcut });
    setToId("");
    setQuantities(emptyResources());
    if (start && shortcut.action !== "bank") {
      const initial = emptyResources();
      if (shortcut.action === "offer") initial[shortcut.resource] = -1;
      else Object.assign(initial, shortcut.wanted);
      setQuantities(initial);
      setToId(onlyRecipient?.id ?? "");
      setView(onlyRecipient ? "compose" : "who");
    } else if (start && shortcut.action === "bank" && isTurn) {
      setGive(shortcut.resource);
      const alternatives = RESOURCES.filter((r) => r !== shortcut.resource);
      setReceive(alternatives.find((r) => game.bank[r] > 0) ?? alternatives[0]);
      setView("bank");
    } else {
      setView("choice");
    }
  }
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const focusNextHeading = useRef(false);
  const hintId = useId();
  useEffect(() => {
    if (!focusNextHeading.current) return;
    focusNextHeading.current = false;
    bodyRef.current?.scrollTo({ top: 0 });
    headingRef.current?.closest(".catan-screen")?.scrollTo({ top: 0 });
    headingRef.current?.focus({ preventScroll: true });
  });
  const screenProps = { headingRef, bodyRef, onClose, motionKey: view };
  const navigate = (next: View) => {
    focusNextHeading.current = true;
    setView(next);
  };
  const ratioFor = (resource: Resource) => tradeRatio(game, me.id, resource);
  const ratio = ratioFor(give); const bestRatio = Math.min(...RESOURCES.map(ratioFor));
  const reset = () => { navigate("choice"); setToId(""); setQuantities(emptyResources()); };
  const selectPartner = (id: string | null) => {
    if (view === "who" && toId !== "" && toId !== id) setQuantities(emptyResources());
    setToId(id);
    navigate("compose");
  };
  const tradeHint = (reason?: string) => <p id={hintId} className="catan-trade-action-hint" role="status">{reason}</p>;
  const reviseOffer = () => {
    if (!offer) return;
    const payment = incoming ? offer.receive : offer.give;
    const receipt = incoming ? offer.give : offer.receive;
    const revision = emptyResources();
    for (const resource of RESOURCES) revision[resource] = receipt[resource] - payment[resource];
    setQuantities(revision);
    selectPartner(incoming ? offer.fromId : offer.toId);
  };
  if (!open) return <Screen {...screenProps} title="Handeln" headingIcon={<ArrowRightLeft />} actions={turnActions}>
    <div className="catan-empty-state"><Hourglass aria-hidden="true" /><h3>{game.phase === "finished" ? "Die Partie ist beendet." : "Handel ist noch nicht möglich."}</h3>{game.phase !== "finished" && <p>{game.phase === "roll" ? isTurn ? "Würfle zuerst. Danach kannst du mit der Bank oder Mitspielenden tauschen." : `${active.name} muss zuerst würfeln. Danach kannst du ein Angebot machen.` : "Schließt zuerst die aktuelle Spielaufgabe ab."}</p>}</div>
  </Screen>;

  if (offer && ((view === "offers" && offer.fromId === me.id) || (view === "choice" && offer.fromId !== me.id))) {
    const ownOffer = offer.fromId === me.id; const involved = ownOffer || incoming;
    const from = game.players.find((p) => p.id === offer.fromId)!; const toName = offer.toId === null ? "alle" : game.players.find((p) => p.id === offer.toId)!.name;
    const waitingNames = game.players.filter((p) => isTradeRecipient(offer, p.id)).map((p) => p.name).join(", ");
    const payment = incoming ? offer.receive : offer.give; const receipt = incoming ? offer.give : offer.receive;
    const reason = incoming ? missingResources(me.resources, payment) : undefined;
    const isGift = resourceCount(offer.receive) === 0;
    const isRequest = resourceCount(offer.give) === 0;
    const offerType = isGift ? "Geschenk" : isRequest ? "Rohstoffanfrage" : "Offener Handel";
    const acceptLabel = isGift ? "Geschenk annehmen" : isRequest ? "Rohstoffe geben" : "Annehmen";
    return <Screen {...screenProps} title={incoming ? `Angebot von ${from.name}` : ownOffer ? `Angebot an ${toName}` : `Angebot von ${from.name} an ${toName}`} eyebrow={offerType} subtitle={ownOffer ? "Warte auf eine Antwort oder passe dein Angebot an." : undefined} headingIcon={<ArrowRightLeft />} back={ownOffer ? () => navigate("choice") : undefined} actions={involved || isTurn ? <>
      {incoming && tradeHint(reason)}
      <Button variant="outline" data-intent={incoming ? "decline" : undefined} disabled={busy} onClick={async () => { if (await send({ type: "cancel_trade", offerId: offer.id })) reset(); }}>{ownOffer ? "Zurückziehen" : incoming ? "Ablehnen" : "Handel schließen"}</Button>
      {involved && <Button variant="outline" className={ownOffer ? "catan-primary" : undefined} disabled={busy} onClick={reviseOffer}>{incoming ? "Gegenangebot" : "Ändern"}</Button>}
      {incoming && <Button className="catan-primary" aria-describedby={reason ? hintId : undefined} disabled={busy || Boolean(reason)} onClick={async () => { if (await send({ type: "accept_trade", offerId: offer.id })) reset(); }}>{acceptLabel}</Button>}
    </> : undefined}>
      <div className="catan-exchange"><p><span>{involved ? "Du gibst" : `${from.name} gibt`}</span><strong><BagText bag={payment} /></strong></p><p><span>{involved ? "Du erhältst" : `${from.name} erhält`}</span><strong><BagText bag={receipt} /></strong></p></div>
      {involved && <TradeInventoryPreview resources={me.resources} give={payment} receive={receipt} showReason={!incoming} />}
      {offer.toId === null ? <p className="catan-inline-hint">{ownOffer ? `${waitingNames} können dein Angebot annehmen. ${firstAcceptanceHint}` : incoming ? `${firstAcceptanceHint} Wenn du ablehnst, bleibt das Angebot für die anderen offen.` : "Du hast dieses Angebot abgelehnt. Die anderen können weiterhin antworten."}</p> : !incoming && <p className="catan-inline-hint">{ownOffer ? `${toName} entscheidet über dein Angebot.` : "Dieser Handel muss zuerst abgeschlossen werden."}</p>}
    </Screen>;
  }

  if (view === "offers") return <Screen {...screenProps} title="Eigene Angebote" headingIcon={<Tag />} back={() => navigate("choice")} actions={turnActions}>
    <div className="catan-empty-state"><Tag aria-hidden="true" /><h3>Keine offenen Angebote</h3><p>Dein Angebot wurde abgeschlossen oder beendet.</p></div>
  </Screen>;

  if (view === "bank") {
    let reason: string | undefined;
    if (!isTurn) reason = "Bank und Hafen sind in deinem Zug verfügbar.";
    else if (offer) reason = "Schließe zuerst das offene Handelsangebot ab.";
    else if (give === receive) reason = "Wähle zwei unterschiedliche Rohstoffe.";
    else if (!game.bank[receive]) reason = `In der Bank ist ${RESOURCE_INFO[receive].label} aufgebraucht.`;
    else reason = missingResources(me.resources, { [give]: ratio });
    return <Screen {...screenProps} title="Hafen & Bank" subtitle={`${ratio}:1 · ${ratio < 4 ? "Hafenkurs" : "Bankkurs"}`} headingIcon={<Landmark />} back={() => navigate("choice")} actions={<>
      {tradeHint(reason)}
      <Button className="catan-primary" aria-describedby={reason ? hintId : undefined} disabled={busy || Boolean(reason)} onClick={() => void send({ type: "bank_trade", give, receive })}><ResourceIcon resource={receive} />Tausch bestätigen</Button>
    </>}>
      <div className="catan-bank-selection">
        <ResourceChoices label={`Du gibst ${ratio}`} value={give} counts={me.resources} countsLabel="in deiner Hand" onChange={setGive} unavailable={(resource) => me.resources[resource] < ratioFor(resource)} disabled={busy} />
        <ResourceChoices label="Du erhältst 1 · Bankvorrat" value={receive} counts={game.bank} countsLabel="in der Bank" onChange={setReceive} unavailable={(resource) => game.bank[resource] === 0} disabled={busy} />
      </div>
      <TradeInventoryPreview resources={me.resources} give={{ [give]: ratio }} receive={{ [receive]: 1 }} unavailable={reason} showReason={false} />
    </Screen>;
  }

  if (view === "who" || (view === "compose" && !recipientName)) return <Screen {...screenProps} title="Mit wem handelst du?" subtitle={toId === "" && RESOURCES.some((r) => quantities[r])
    ? RESOURCES.filter((r) => quantities[r]).map((r) => `${signedQuantity(quantities[r])} ${RESOURCE_INFO[r].label}`).join(" · ")
    : "Wähle, wer dein Angebot erhält."} headingIcon={<Users />} back={reset} actions={turnActions}>
    {isTurn && <button type="button" className="catan-person-choice catan-trade-everyone" disabled={busy} onClick={() => selectPartner(null)}><Users aria-hidden="true" /><span><strong>An alle schicken</strong><small>{firstAcceptanceHint}</small></span><ChevronRight aria-hidden="true" /></button>}
    {recipients.map((p) => <button type="button" className="catan-person-choice" key={p.id} style={{ "--player-color": PLAYER_COLORS[p.color] } as React.CSSProperties} disabled={busy} onClick={() => selectPartner(p.id)}><PlayerPhoto playerId={p.id} /><span><strong>{p.name}</strong><small>{p.resourceCount} {p.resourceCount === 1 ? "Rohstoffkarte" : "Rohstoffkarten"}</small></span><ChevronRight aria-hidden="true" /></button>)}
  </Screen>;

  if (view === "compose") {
    const resourceLimit = catanResourceCardsPerType(game.playerTier);
    const offered = emptyResources();
    const wanted = emptyResources();
    for (const resource of RESOURCES) {
      offered[resource] = Math.max(0, -quantities[resource]);
      wanted[resource] = Math.max(0, quantities[resource]);
    }
    const ownOffer = offer?.fromId === me.id;
    const blockedByOffer = offer && !ownOffer && !incoming;
    const hasOffered = resourceCount(offered) > 0;
    const hasWanted = resourceCount(wanted) > 0;
    const incomplete = !hasOffered && !hasWanted ? "Wähle mindestens einen Rohstoff zum Abgeben oder Erhalten." : undefined;
    const reason = blockedByOffer ? "Schließe zuerst das offene Handelsangebot ab." : missingResources(me.resources, offered) ?? incomplete;
    const hint = reason ?? (toAll ? firstAcceptanceHint : undefined);
    const newOfferLabel = hasOffered === hasWanted ? "Handel anbieten" : hasOffered ? "Geschenk anbieten" : "Rohstoffe anfragen";
    const submitLabel = incoming ? "Gegenangebot senden" : ownOffer ? "Änderung senden" : newOfferLabel;
    const changeQuantity = (resource: Resource, step: -1 | 1) => {
      setQuantities((current) => ({ ...current, [resource]: current[resource] + step }));
    };
    return <Screen {...screenProps} className="catan-trade-compose" title={`Angebot an ${recipientName}`} subtitle="Minus zum Abgeben, Plus zum Erhalten." back={ownOffer ? () => navigate("offers") : onlyRecipient || incoming ? reset : () => navigate("who")} actions={<>
      {tradeHint(hint)}
      <Button className="catan-primary" aria-describedby={hint ? hintId : undefined} disabled={busy || Boolean(reason)} onClick={async () => { if (await send({ type: "offer_trade", toId, give: offered, receive: wanted })) reset(); }}>{submitLabel}</Button>
    </>}>
      <div className="catan-trade-composition-summary" aria-live="polite">
        <section className="is-loss"><h3>− Du gibst ab</h3><strong>{summarizeQuantities(quantities, -1)}</strong></section>
        <section className="is-gain"><h3>+ Du erhältst</h3><strong>{summarizeQuantities(quantities, 1)}</strong></section>
      </div>
      <div className="catan-trade-quantities" role="group" aria-label="Rohstoffmengen für das Angebot">
        {RESOURCES.map((resource) => {
          const quantity = quantities[resource];
          const { label } = RESOURCE_INFO[resource];
          const available = me.resources[resource];
          const minimum = -Math.min(available, resourceLimit);
          const tone = quantity < 0 ? " is-loss" : quantity > 0 ? " is-gain" : "";
          return <div className={`catan-trade-quantity${tone}`} key={resource}>
            <ResourceIcon resource={resource} />
            <div className="catan-trade-quantity-label"><strong>{label}</strong><small>{available} verfügbar</small></div>
            <div className="catan-stepper">
              <Button type="button" variant="outline" size="icon" className="catan-trade-minus" aria-label={`${label}: Minus`} disabled={busy || quantity <= minimum} onClick={() => changeQuantity(resource, -1)}><Minus /></Button>
              <output aria-label={`${label}: Tauschmenge`} aria-live="off">{signedQuantity(quantity)}</output>
              <Button type="button" variant="outline" size="icon" aria-label={`${label}: Plus`} disabled={busy || quantity >= resourceLimit} onClick={() => changeQuantity(resource, 1)}><Plus /></Button>
            </div>
          </div>;
        })}
      </div>
    </Screen>;
  }

  const ownOffer = offer?.fromId === me.id;
  const developmentCount = me.development.length;
  return <Screen
    {...screenProps}
    title="Handeln"
    subtitle={ownOffer ? "Dein Handelsangebot wartet auf eine Antwort." : undefined}
    headingIcon={<ArrowRightLeft />}
    actions={turnActions}
  >
    <div className="catan-trade-options">
      {ownOffer ? (
        <button type="button" className="catan-trade-option catan-menu-choice catan-trade-open-offer" disabled={busy} onClick={() => navigate("offers")}>
          <Tag aria-hidden="true" />
          <span><strong>Eigene Angebote</strong><small>Offenes Angebot ansehen, ändern oder zurückziehen.</small></span>
          <ChevronRight aria-hidden="true" />
        </button>
      ) : <>
        <button
          type="button"
          className={`catan-trade-option catan-menu-choice${isTurn ? "" : " is-unavailable"}`}
          disabled={busy}
          aria-disabled={!isTurn || undefined}
          onClick={() => { if (isTurn) navigate("bank"); }}
        >
          <Landmark aria-hidden="true" />
          <span>
            <strong>Hafen & Bank</strong>
            <small>{isTurn ? `Fester Kurs ab ${bestRatio}:1 · Tausch sofort abschließen` : "In deinem Zug verfügbar"}</small>
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
        <button
          type="button"
          className="catan-trade-option catan-menu-choice"
          disabled={busy || !recipients.length}
          onClick={() => onlyRecipient ? selectPartner(onlyRecipient.id) : navigate("who")}
        >
          <Users aria-hidden="true" />
          <span>
            <strong>Mitspielende</strong>
            <small>{onlyRecipient ? `Angebot an ${onlyRecipient.name} senden` : "Ein Angebot an eine Person oder an alle schicken"}</small>
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      </>}
    </div>
    <p className="catan-trade-development"><FileBadge aria-hidden="true" />{developmentCount} {developmentCount === 1 ? "Entwicklungskarte" : "Entwicklungskarten"}</p>
  </Screen>;
}
