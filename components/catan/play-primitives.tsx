"use client";

import { useId, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { ArrowLeft, ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RESOURCES, RESOURCE_INFO, type Resource, type Resources } from "@/lib/catan";
import { ResourceIcon } from "./board";

export type Send = (action: import("@/lib/catan").CatanAction) => Promise<boolean>;

export function Screen({ title, eyebrow, subtitle, headingIcon, back, children, actions, headingAction, headingRef, bodyRef, onClose, className = "", motionKey }: {
  motionKey?: string;
  title: string; eyebrow?: string; subtitle?: string; headingIcon?: ReactNode; back?: () => void; children: ReactNode; actions?: ReactNode; headingAction?: ReactNode; headingRef?: Ref<HTMLHeadingElement>; bodyRef?: Ref<HTMLDivElement>; onClose?: () => void; className?: string;
}) {
  const screen = useRef<HTMLElement>(null);
  const previous = useRef(motionKey);
  const backwards = useRef(false);
  useLayoutEffect(() => {
    if (previous.current === motionKey) return;
    previous.current = motionKey;
    const distance = backwards.current ? "-12%" : "12%";
    if (!backwards.current) {
      screen.current?.scrollTo(0, 0);
      screen.current?.querySelector(".catan-screen-body")?.scrollTo(0, 0);
    }
    backwards.current = false;
    const panel = screen.current?.closest<HTMLElement>('[role="dialog"][data-state="active"]');
    if (!panel || !screen.current) return;
    // When the previous control disappears, keep Escape and keyboard navigation in the menu.
    if (document.activeElement === document.body) panel.focus({ preventScroll: true });
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Keep controls mounted and focusable throughout the transition.
    const animations = Array.from(screen.current.querySelectorAll(".catan-screen-body, .catan-screen-title"), (part) =>
      part.animate?.([{ transform: `translateX(${distance})`, opacity: .4 }, { transform: "translateX(0)", opacity: 1 }],
        { duration: 190, easing: "cubic-bezier(.2,.8,.25,1)" }));
    return () => animations.forEach((animation) => animation?.cancel());
  }, [motionKey]);
  return <section ref={screen} className={`catan-screen ${className}`}>
    <header className="catan-screen-heading">{back && <Button variant="ghost" size="icon" aria-label="Einen Schritt zurück" onClick={() => { backwards.current = true; back(); }}><ArrowLeft /></Button>}{headingIcon}<div className="catan-screen-title">{eyebrow && <span className="catan-eyebrow">{eyebrow}</span>}<h2 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h2>{subtitle && <p className="catan-screen-subtitle">{subtitle}</p>}</div>{headingAction}{onClose && <Button type="button" variant="ghost" size="icon" className="catan-menu-close" data-catan-sound="cancel" aria-label="Menü schließen" onClick={onClose}><X /></Button>}</header>
    <div className="catan-screen-body" ref={bodyRef}>{children}</div>
    {actions && <footer className="catan-screen-actions">{actions}</footer>}
  </section>;
}

export function Pager({ index, total, onChange, label = "Seite" }: { index: number; total: number; onChange: (index: number) => void; label?: string }) {
  return <nav className="catan-pager" aria-label={`${label} wechseln`}>
    <Button variant="outline" size="icon" aria-label={`Vorherige ${label}`} disabled={index === 0} onClick={() => onChange(index - 1)}><ChevronLeft /></Button>
    <span role="status">{label} <strong>{index + 1}</strong> / {Math.max(1, total)}</span>
    <Button variant="outline" size="icon" aria-label={`Nächste ${label}`} disabled={index >= total - 1} onClick={() => onChange(index + 1)}><ChevronRight /></Button>
  </nav>;
}

export function ResourceChoices({ label, value, onChange, counts, countsLabel, unavailable, disabled = false }: {
  label: string; value: Resource; onChange: (value: Resource) => void; counts?: Partial<Resources>; countsLabel?: string; unavailable?: (resource: Resource) => boolean; disabled?: boolean;
}) {
  const countId = useId();
  return <fieldset className="catan-resource-choices"><legend>{label}</legend><div>{RESOURCES.map((r) => <button type="button" key={r} aria-label={`${label}: ${RESOURCE_INFO[r].label}`} aria-describedby={counts && countsLabel ? `${countId}-${r}` : undefined} aria-pressed={value === r} disabled={disabled || unavailable?.(r)} onClick={() => onChange(r)}>
    <ResourceIcon resource={r} /><span>{RESOURCE_INFO[r].label}</span>{counts && <strong id={countsLabel ? `${countId}-${r}` : undefined}>{counts[r] ?? 0}{countsLabel && <span className="sr-only"> {countsLabel}</span>}</strong>}
  </button>)}</div></fieldset>;
}

export function ResourceAmounts({ label, value, maximum, onChange, disabled, limit, availabilityLabel = "verfügbar" }: {
  label: string; value: Resources; maximum: Resources; onChange: (value: Resources) => void; disabled: boolean; limit?: number; availabilityLabel?: string;
}) {
  const total = RESOURCES.reduce((sum, r) => sum + value[r], 0);
  return <div className="catan-resource-amounts" role="group" aria-label={label}>
    <div className="catan-amount-heading"><strong>{label}</strong><output aria-label={`${label}: insgesamt gewählt`} aria-live="polite">{limit === undefined ? `${total} gewählt` : `${total} / ${limit} gewählt`}</output></div>
    {RESOURCES.map((r) => <div className="catan-amount-controls" key={r}><ResourceIcon resource={r} /><div><strong>{RESOURCE_INFO[r].label}</strong><small>{maximum[r]} {availabilityLabel}</small></div><div className="catan-stepper">
      <Button type="button" variant="outline" size="icon" aria-label={`${label}: weniger ${RESOURCE_INFO[r].label}`} disabled={disabled || !value[r]} onClick={() => onChange({ ...value, [r]: value[r] - 1 })}><Minus /></Button>
      <output aria-label={`${label}: ${RESOURCE_INFO[r].label}`}>{value[r]}</output>
      <Button type="button" variant="outline" size="icon" aria-label={`${label}: mehr ${RESOURCE_INFO[r].label}`} disabled={disabled || value[r] >= maximum[r] || (limit !== undefined && total >= limit)} onClick={() => onChange({ ...value, [r]: value[r] + 1 })}><Plus /></Button>
    </div></div>)}
  </div>;
}

export function BagText({ bag }: { bag: Partial<Resources> }) {
  return <span>{RESOURCES.filter((r) => bag[r]).map((r) => `${bag[r]} ${RESOURCE_INFO[r].label}`).join(", ") || "Keine Rohstoffe"}</span>;
}
