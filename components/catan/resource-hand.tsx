"use client";

import { useLayoutEffect, useRef } from "react";
import { WalletCards } from "lucide-react";
import { RESOURCES, RESOURCE_INFO, emptyResources, requiredDiscard, resourceCount, type CatanView, type Resource } from "@/lib/catan";
import { resourceGainBatch, resourceLossBatch, type ResourceGainBatch, type ResourceLossBatch } from "@/lib/catan-resource-gains";
import { ResourceIcon } from "./resource-icon";
import { resourceArrivals } from "./resource-flights";

const HOLD_MS = 4000;
const FADE_MS = 200;

function resourceCell(hand: HTMLElement, resource: Resource) {
  return hand.querySelector<HTMLElement>(`[data-catan-resource="${resource}"]`)!;
}

function cardCountCell(hand: HTMLElement) {
  return hand.querySelector<HTMLElement>(".catan-hand-total")!;
}

function clearGain(cell: HTMLElement) {
  cell.classList.remove("is-gaining");
  cell.querySelector("b")?.classList.remove("is-gaining");
  const badge = cell.querySelector<HTMLElement>(".catan-hand-gain")!;
  badge.hidden = true; badge.textContent = "";
}

/** The game stays authoritative; only the presentation of its confirmed inventory is delayed. */
export function playResourceGain(hand: HTMLElement, previous: CatanView, game: CatanView, batch: ResourceGainBatch) {
  const final = game.me!.resources;
  const cells = Object.fromEntries(RESOURCES.map((resource) => [resource, resourceCell(hand, resource)])) as Record<Resource, HTMLElement>;
  const totalCell = cardCountCell(hand);
  const resourceCells = Object.values(cells);
  const announcement = hand.querySelector<HTMLElement>("[data-catan-gain-announcement]")!;
  const previousTotal = resourceCount(previous.me!.resources);
  const netGain = Math.max(0, resourceCount(final) - previousTotal);
  const display = emptyResources(); const arrived = emptyResources();
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pops = new Map<HTMLElement, Animation>();
  let frame = 0; let holdTimer = 0; let fadeTimer = 0;
  let started = 0;
  let playback: ReturnType<typeof resourceArrivals> | undefined;
  let nextStep = 0;
  let disposed = false; let complete = false;

  const setCount = (cell: HTMLElement, value: number, pop = false) => {
    const count = cell.querySelector<HTMLElement>("b")!;
    const changed = count.textContent !== String(value);
    count.textContent = String(value);
    if (changed && pop && !motion.matches && typeof count.animate === "function") {
      pops.get(count)?.cancel();
      pops.set(count, count.animate([{ transform: "scale(.88)" }, { transform: "scale(1.14)", offset: .45 }, { transform: "scale(1)" }], { duration: 250, easing: "ease-out" }));
    }
  };
  const setGain = (cell: HTMLElement, value: number) => {
    if (!value) return;
    cell.classList.add("is-gaining"); cell.querySelector("b")!.classList.add("is-gaining");
    const badge = cell.querySelector<HTMLElement>(".catan-hand-gain")!;
    badge.textContent = `+${value}`; badge.hidden = false;
  };
  const paintFinal = () => {
    for (const resource of RESOURCES) setCount(cells[resource], final[resource]);
    setCount(totalCell, resourceCount(final));
  };
  const stopArrivals = () => {
    cancelAnimationFrame(frame);
    playback?.dispose();
    playback = undefined;
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopArrivals(); clearTimeout(holdTimer); clearTimeout(fadeTimer);
    pops.forEach((animation) => animation.cancel());
    paintFinal(); resourceCells.forEach(clearGain);
    hand.classList.remove("is-fading"); announcement.textContent = "";
    document.removeEventListener("visibilitychange", onVisibility);
    motion.removeEventListener("change", onMotion);
  };
  const finish = () => {
    if (disposed || complete) return;
    complete = true; stopArrivals(); paintFinal();
    for (const resource of RESOURCES) setGain(cells[resource], batch.gains[resource]);
    announcement.textContent = `Erhalten: ${RESOURCES.filter((resource) => batch.gains[resource]).map((resource) => `${batch.gains[resource]} ${RESOURCE_INFO[resource].label}`).join(", ")}. ${netGain ? `Insgesamt +${netGain}. ` : ""}Neuer Bestand: ${RESOURCES.map((resource) => `${final[resource]} ${RESOURCE_INFO[resource].label}`).join(", ")}.`;
    holdTimer = window.setTimeout(() => {
      hand.classList.add("is-fading");
      fadeTimer = window.setTimeout(dispose, FADE_MS);
    }, HOLD_MS);
  };
  const onVisibility = () => { if (document.hidden) dispose(); };
  const onMotion = () => {
    if (motion.matches) { pops.forEach((animation) => animation.cancel()); finish(); }
  };
  document.addEventListener("visibilitychange", onVisibility);
  motion.addEventListener("change", onMotion);
  hand.classList.remove("is-fading"); resourceCells.forEach(clearGain);

  // Payments are already confirmed. Count receipts up to the confirmed final hand,
  // keeping even a batched gain followed by a loss visible in the +N badges.
  for (const resource of RESOURCES) {
    display[resource] = Math.max(0, final[resource] - batch.gains[resource]);
    setCount(cells[resource], display[resource]);
  }
  setCount(totalCell, resourceCount(display));

  const tick = (now: number) => {
    if (disposed) return;
    // The page-level dice effect mounts after this hand. Waiting until the next
    // frame observes its actual lifecycle, including cancellation and reduced motion.
    if (!playback) {
      if (document.documentElement.classList.contains("catan-dice-rolling")) { frame = requestAnimationFrame(tick); return; }
      started = now;
      playback = resourceArrivals(hand, game.board, cells, batch.steps);
    }
    const elapsed = now - started;
    playback.paint(elapsed);
    const { arrivals } = playback;
    while (nextStep < arrivals.length && arrivals[nextStep].at <= elapsed) {
      const { resource } = arrivals[nextStep++];
      arrived[resource]++;
      display[resource] = Math.min(final[resource], display[resource] + 1);
      setCount(cells[resource], display[resource], true);
      setGain(cells[resource], arrived[resource]);
      setCount(totalCell, resourceCount(display));
    }
    if (nextStep === arrivals.length) finish();
    else frame = requestAnimationFrame(tick);
  };
  if (motion.matches) finish();
  else frame = requestAnimationFrame(tick);
  return { dispose };
}

export function playResourceLoss(hand: HTMLElement, batch: ResourceLossBatch) {
  let timer = 0;
  let disposed = false;
  const cells = RESOURCES.map((resource) => ({ cell: resourceCell(hand, resource), amount: batch.losses[resource] }));
  const announcement = hand.querySelector<HTMLElement>("[data-catan-loss-announcement]");
  const dispose = () => {
    if (disposed) return;
    disposed = true; clearTimeout(timer);
    cells.forEach(({ cell }) => {
      cell.classList.remove("is-losing");
      const badge = cell.querySelector<HTMLElement>(".catan-hand-loss");
      if (badge) { badge.hidden = true; badge.textContent = ""; }
    });
    if (announcement) announcement.textContent = "";
    document.removeEventListener("visibilitychange", hide);
  };
  const hide = () => { if (document.hidden) dispose(); };
  cells.forEach(({ cell, amount }) => {
    const badge = cell.querySelector<HTMLElement>(".catan-hand-loss");
    if (amount && badge) { badge.textContent = `−${amount}`; badge.hidden = false; cell.classList.add("is-losing"); }
  });
  if (announcement) announcement.textContent = `Abgegeben: ${RESOURCES.filter((r) => batch.losses[r]).map((r) => `${batch.losses[r]} ${RESOURCE_INFO[r].label}`).join(", ")}.`;
  document.addEventListener("visibilitychange", hide);
  timer = window.setTimeout(dispose, HOLD_MS);
  return { dispose };
}

export function CatanResourceHand({ game, animationBaseline = 0, interactive = false, onResource, selectedResource, resourceMenuId, menuOpen }: {
  game: CatanView; animationBaseline?: number; interactive?: boolean;
  onResource?: (resource: Resource) => void; selectedResource?: Resource; resourceMenuId?: string; menuOpen?: boolean;
}) {
  const hand = useRef<HTMLDivElement>(null);
  const seen = useRef(game);
  const playback = useRef<ReturnType<typeof playResourceGain> | null>(null);
  const lossPlayback = useRef<ReturnType<typeof playResourceLoss> | null>(null);
  const baseline = useRef(animationBaseline);
  const resources = game.me!.resources; const count = resourceCount(resources);
  const discardCount = requiredDiscard(game);
  const countLabel = `${count} ${count === 1 ? "Rohstoffkarte" : "Rohstoffkarten"}`;
  const warning = discardCount > 0 ? `. Jetzt ${discardCount} ${discardCount === 1 ? "Karte" : "Karten"} abgeben.`
    : count > 7 ? `. Mehr als sieben Karten: Bei einer 7 musst du ${Math.floor(count / 2)} abgeben.` : "";

  useLayoutEffect(() => {
    const previous = seen.current;
    const reset = previous.id !== game.id || previous.me?.id !== game.me?.id || baseline.current !== animationBaseline;
    if (!reset && game.sequence < previous.sequence) return;
    seen.current = game; baseline.current = animationBaseline;
    const batch = reset ? null : resourceGainBatch(previous, game);
    const lossBatch = reset ? null : resourceLossBatch(previous, game);
    const changed = previous.id !== game.id || previous.me?.id !== game.me?.id || RESOURCES.some((resource) => previous.me?.resources[resource] !== game.me?.resources[resource]);
    if (!reset && !batch && !lossBatch && !changed) return;
    playback.current?.dispose(); playback.current = null;
    lossPlayback.current?.dispose(); lossPlayback.current = null;
    // Disposal restores the preceding confirmed hand. A loss-only update must
    // immediately replace it with the latest hand, just like a new receipt does.
    if (hand.current) {
      for (const resource of RESOURCES) resourceCell(hand.current, resource).querySelector("b")!.textContent = String(game.me!.resources[resource]);
      cardCountCell(hand.current).querySelector("b")!.textContent = String(resourceCount(game.me!.resources));
    }
    if (batch && !document.hidden && hand.current) playback.current = playResourceGain(hand.current, previous, game, batch);
    if (lossBatch && !document.hidden && hand.current) lossPlayback.current = playResourceLoss(hand.current, lossBatch);
  }, [game, animationBaseline]);
  useLayoutEffect(() => () => { playback.current?.dispose(); lossPlayback.current?.dispose(); }, []);

  return <div ref={hand} className={`catan-hand-bar ${discardCount > 0 ? "is-alert" : count > 7 ? "is-warn" : ""}`} onPointerDown={(event) => {
    // A touch-generated mousedown after release would steal focus from the newly opened menu.
    if (event.pointerType === "touch") event.preventDefault();
  }}>
    <div className="catan-hand-strip" role="group" aria-label={`Deine Rohstoffe: ${RESOURCES.map((resource) => `${resources[resource]} ${RESOURCE_INFO[resource].label}`).join(", ")}`}>
      {RESOURCES.map((resource) => <button key={resource} type="button" disabled={!onResource} className="catan-hand-resource" data-catan-resource={resource}
        data-catan-menu-trigger={resource === selectedResource ? "rohstoff" : undefined}
        aria-haspopup={onResource ? "dialog" : undefined} aria-expanded={onResource ? menuOpen && resource === selectedResource : undefined}
        aria-controls={menuOpen && resource === selectedResource ? resourceMenuId : undefined} onClick={() => onResource?.(resource)}>
        <ResourceIcon resource={resource} /><b className="catan-hand-count">{resources[resource]}</b><small>{RESOURCE_INFO[resource].label}</small>
        <span className="catan-hand-feedback"><em className="catan-hand-gain" hidden aria-hidden="true" /><em className="catan-hand-loss" hidden aria-hidden="true" /></span>
      </button>)}
      <button type="button" disabled={!interactive} className="catan-hand-resource catan-hand-total" data-catan-resource="cards" aria-label={countLabel + warning}>
        <WalletCards aria-hidden="true" />
        <b className="catan-hand-count">{count}</b>
        <small>Karten</small>
      </button>
    </div>
    <span className="sr-only" data-catan-gain-announcement role="status" aria-live="polite" aria-atomic="true" />
    <span className="sr-only" data-catan-loss-announcement role="status" aria-live="polite" aria-atomic="true" />
  </div>;
}
