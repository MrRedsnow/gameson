"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { SmilePlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLAYER_COLORS, type CatanPlayer, type CatanView } from "@/lib/catan";
import { CATAN_REACTIONS, type CatanReaction, type CatanReactionEvent, type CatanReactions } from "@/lib/catan-reactions";
import { ReactionFace } from "./reaction-face";

const labels = {
  angry: "Wut", smug: "Schadenfreude", despair: "Verzweiflung",
  pleading: "Betteln", cheer: "Jubel", love: "Liebe",
} satisfies Record<CatanReaction, string>;

type Flight = CatanReactionEvent & { id: number; name: string; color: string; style: CSSProperties };
type Lane = { index: number; time: number; slow: boolean };

// Scatter a burst over the available width before reusing a path. On narrow
// screens, stagger the rise speeds when two balloons share the same lane.
function chooseLane(width: number, recent: Lane[]) {
  const count = Math.max(3, Math.min(12, Math.floor(width / 92)));
  const now = performance.now();
  const free = Array.from({ length: count }, (_, i) => i)
    .filter(i => !recent.some(lane => lane.index === i && now - lane.time < 950));
  const last = recent.at(-1);
  const distant = free.filter(i => !last || Math.abs(i - last.index) >= count / 3);
  const choices = distant.length ? distant : free;
  const previous = recent.find(lane => lane.index < count);
  const index = choices.length ? choices[Math.floor(Math.random() * choices.length)] : previous!.index;
  const slow = !choices.length && !previous?.slow;
  const spacing = (width - 116) / (count - 1);
  const x = 58 + index * spacing + (Math.random() - .5) * spacing * .14;
  return { x, lane: { index, time: now, slow } };
}

const Balloon = memo(function Balloon({ flight, remove }: { flight: Flight; remove: (id: number) => void }) {
  const { playerId, reaction, name, color, style } = flight;
  // Reduced motion and custom browser styles can suppress animationend entirely.
  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => remove(flight.id), reduced ? 2200 : 5200);
    return () => window.clearTimeout(timer);
  }, [flight.id, remove]);
  return <div className="catan-reaction-flight" data-player-id={playerId} data-reaction={reaction} style={style}
    role="img" aria-label={name + " – " + labels[reaction]} onAnimationEnd={() => remove(flight.id)}>
    <ReactionFace reaction={reaction} color={color} />
    <bdi>{name}</bdi>
  </div>;
});

function origin(button: HTMLElement, stage: HTMLElement) {
  const box = button.getBoundingClientRect();
  const bounds = stage.getBoundingClientRect();
  return { x: box.left + box.width / 2 - bounds.left, y: box.top + box.height / 2 - bounds.top, width: bounds.width };
}

export function ReactionMenu({ game, me, local, hidden, showOthers, reactions }: {
  game: CatanView; me: CatanPlayer; local: boolean; hidden: boolean; showOthers: boolean; reactions?: CatanReactions;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  const bindButton = useCallback((element: HTMLButtonElement | null) => {
    button.current = element;
    setStage(element?.closest<HTMLElement>(".catan-world") ?? null);
  }, []);
  const [open, setOpen] = useState(false);
  const available = local || !!reactions;
  if (open && (hidden || !available)) setOpen(false);
  const [flights, setFlights] = useState<Flight[]>([]);
  // Discard active balloons so turning reactions back on never replays them.
  if (!showOthers && flights.some(flight => flight.playerId !== me.id)) {
    setFlights(flights.filter(flight => flight.playerId === me.id));
  }
  const serial = useRef(0);
  const recent = useRef<Lane[]>([]);
  const remove = useCallback((id: number) => setFlights(items => items.filter(item => item.id !== id)), []);
  const launch = useCallback((event: CatanReactionEvent) => {
    if (!showOthers && event.playerId !== me.id) return;
    if (!stage || !button.current || document.hidden || event.gameId !== game.id) return;
    const player = game.players.find(entry => entry.id === event.playerId);
    if (!player) return;
    const { x, y, width } = origin(button.current, stage);
    // On low landscape screens the two-row picker occupies most of one side.
    // Aim into the remaining width so a whole flight can't hide behind it.
    const panel = picker.current;
    const inset = panel && panel.offsetHeight > y / 3 && panel.offsetWidth < width / 2 ? panel.offsetWidth + 8 : 0;
    const target = chooseLane(width - inset, recent.current);
    const destination = target.x + (x < width / 2 ? inset : 0);
    recent.current = [...recent.current.filter(lane => lane.index !== target.lane.index), target.lane];
    const color = PLAYER_COLORS[player.color];
    const flight: Flight = {
      ...event, id: ++serial.current, name: player.name, color,
      style: {
        left: x, top: y, "--player-color": color,
        "--travel": (destination - x) + "px",
        "--rise": -(y + 44) + "px",
        "--sway": (Math.random() < .5 ? -1 : 1) * (10 + Math.random() * 12) + "px",
        "--flight-time": ((target.lane.slow ? 4.7 : 3.4) + Math.random() * .35) + "s",
      } as CSSProperties,
    };
    // Bound the SVG work both per player and across the whole board.
    setFlights(previous => {
      const own = previous.filter(item => item.playerId === event.playerId);
      const oldest = own.length >= 12 ? own[0] : null;
      return [...previous.filter(item => item !== oldest).slice(-47), flight];
    });
  }, [game.id, game.players, me.id, showOthers, stage]);

  useEffect(() => reactions?.subscribe(launch), [reactions, launch]);
  useEffect(() => {
    const hide = () => { if (document.hidden) { setOpen(false); setFlights([]); } };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  useLayoutEffect(() => {
    if (!open || !stage || !picker.current || !button.current) return;
    const panel = picker.current, trigger = button.current;
    const place = () => {
      const { x, y } = origin(trigger, stage);
      panel.style.setProperty("--origin-x", x + "px");
      panel.style.setProperty("--origin-y", y + "px");
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    observer.observe(trigger.closest(".catan-island-toolbar")!);
    const outside = (event: Event) => {
      if (event.target instanceof Node && !trigger.contains(event.target) && !panel.contains(event.target)) setOpen(false);
    };
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", close, true);
    return () => {
      observer.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", close, true);
    };
  }, [open, stage]);

  const choose = (reaction: CatanReaction) => {
    if (local || reactions?.send(game.id, reaction)) launch({ gameId: game.id, playerId: me.id, reaction });
  };
  return <>
    <Button ref={bindButton} type="button" className="catan-reaction-toggle" variant="ghost" size="icon"
      disabled={!available} aria-label="Reaktionen" aria-expanded={open} aria-controls={open ? id : undefined}
      title={available ? "Reaktionen" : "Reaktionen benötigen eine Live-Verbindung"}
      onClick={event => {
        setOpen(!open);
        if (!open && event.detail === 0) requestAnimationFrame(() => picker.current?.querySelector("button")?.focus());
      }}>
      <SmilePlus />
    </Button>
    {stage && createPortal(<div className="catan-reactions">
      <div className="catan-reaction-sky" aria-live="polite" aria-relevant="additions">
        {flights.map(flight => <Balloon key={flight.id} flight={flight} remove={remove} />)}
      </div>
      {open && <div ref={picker} id={id} role="group" aria-label="Reaktion auswählen" className="catan-reaction-picker">
        {CATAN_REACTIONS.map((reaction, index) => <button key={reaction} type="button" data-reaction={reaction}
          aria-label={labels[reaction]} title={labels[reaction]} onClick={() => choose(reaction)}
          onKeyDown={event => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            event.preventDefault();
            const count = CATAN_REACTIONS.length;
            const next = (index + (event.key === "ArrowRight" ? 1 : -1) + count) % count;
            picker.current?.querySelectorAll("button")[next]?.focus();
          }}>
          <ReactionFace reaction={reaction} color={PLAYER_COLORS[me.color]} />
        </button>)}
      </div>}
    </div>, stage)}
  </>;
}
