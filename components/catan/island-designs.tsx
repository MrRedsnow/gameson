"use client";

import { useId, useState, type ReactNode } from "react";
import { Check, ChevronDown, LockKeyhole, Trophy } from "lucide-react";
import { buildingStyles, shipStyles, type CatanBuildingStyle, type CatanShipStyle, type Reward } from "@/lib/catan-rewards";
import { BUILDING_ART } from "./building-art";
import type { IslandDesigns } from "./use-island-designs";

const labels = {
  classic: ["Klassisch", "Von Beginn an"],
  market: ["Markthaus", "Baue eine Stadt"],
  palace: ["Residenz", "Baue drei Städte"],
  merchant: ["Kaufmann", "Besiedle einen Hafen"],
  royal: ["Königsflotte", "Gewinne eine Partie"],
};

export function DesignNotice({ rewards }: { rewards: Reward[] }) {
  const id = useId();
  if (!rewards.length) return null;
  return <button type="button" className="catan-design-notice" aria-label="Neue Inseldesigns ansehen" aria-describedby={id}
    onClick={event => {
      const first = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(".catan-designs [data-new]");
      first?.focus({ preventScroll: true });
      first?.parentElement?.scrollIntoView({ block: "start" });
      first?.scrollIntoView({ block: "nearest" });
    }}>
    <Trophy aria-hidden="true" />
    <span id={id} aria-live="polite"><strong>Neu freigeschaltet</strong>{rewards.map(key => labels[key][0]).join(" · ")}</span>
    <ChevronDown aria-hidden="true" />
  </button>;
}

function BuildingArt({ id, model }: { id: CatanBuildingStyle; model: boolean }) {
  const art = BUILDING_ART[id];
  const atlas = model ? { src: "/catan/building-previews-3d-v1.png", width: 768, height: 512 } : art;
  return <span className="catan-design-buildings" aria-hidden="true">
    {(["settlement", "city"] as const).map((kind, row) => {
      const crop = model ? { x: buildingStyles.indexOf(id) * 256, y: row * 256, width: 256, height: 256 } : art[kind];
      return <svg key={kind} viewBox={`${crop.x} ${crop.y} ${crop.width} ${crop.height}`} overflow="hidden" preserveAspectRatio="none"
        style={{ aspectRatio: `${crop.width} / ${crop.height}` }}>
        <image href={atlas.src} width={atlas.width} height={atlas.height} />
      </svg>;
    })}
  </span>;
}

function ShipArt({ id }: { id: CatanShipStyle }) {
  const gold = "#ffc459", blue = "#295d9f", red = "#ba4927";
  return <svg className="catan-design-art" aria-hidden="true" viewBox="0 0 64 44" fill="#ffe5ab" stroke="#432716" strokeWidth="1.5" strokeLinejoin="round">
    <path d="M29 36V4M15 10h32" strokeWidth="3" />
    <path d="M29 3h15l-5 4 5 2H29Z" fill={id === "royal" ? gold : red} />
    <path d="M17 10H43Q52 19 43 29Q28 25 14 29Q23 19 17 10Z" fill={id === "royal" ? blue : "#fff3ce"} />
    {id === "merchant" && <path d="M24 11h6q5 8-2 16h-5q6-8 1-16m11 0h5q6 9 0 16h-5q5-9 0-16" fill={red} stroke="none" />}
    {id === "royal" && <path d="M25 17l5 3 3-6 3 6 5-3-3 7H28Z" fill={gold} stroke="none" />}
    <path d="M10 28q19 8 45-1l-9 12H19Z" fill="#994e26" />
    <path d="M12 30q19 8 40-1" stroke={gold} fill="none" strokeWidth="2" />
    <path d="M7 39q6-3 12 0t12 0t12 0t13 0" stroke="#7ce6df" fill="none" strokeWidth="3" />
  </svg>;
}

function Choice({ id, designs, selected, onSelect, children }: {
  id: Reward | "classic"; designs: IslandDesigns; selected: boolean; onSelect: () => void; children: ReactNode;
}) {
  const locked = id !== "classic" && !designs.earned.includes(id);
  const fresh = id !== "classic" && designs.newRewards.includes(id);
  return <button type="button" className="catan-design-choice" disabled={locked} data-new={fresh || undefined}
    aria-pressed={selected} onClick={onSelect}>
    {children}
    {fresh && <span className="catan-design-badge">Neu</span>}
    {locked ? <LockKeyhole aria-hidden /> : selected ? <Check aria-hidden /> : null}
    <strong>{labels[id][0]}</strong>
    <small>{locked ? labels[id][1] : selected ? "Aktiv" : "Auswählen"}</small>
  </button>;
}

export function DesignSettings({ designs, is3d, no3d }: { designs: IslandDesigns; is3d: boolean; no3d: boolean }) {
  const [model, setModel] = useState(is3d);
  const field = model ? "building3d" : "building";
  return <fieldset className="catan-designs">
    <legend>Inseldesigns · {designs.earned.length}/{is3d ? 4 : 2} freigeschaltet</legend>
    <div role="group" aria-label="Gebäude">
      <div className="catan-design-heading">
        <strong>Gebäude</strong>
        {!no3d && <div role="group" aria-label="Gebäudestil bearbeiten">
          <button type="button" aria-pressed={!model} onClick={() => setModel(false)}>2D</button>
          <button type="button" aria-pressed={model} onClick={() => setModel(true)}>3D</button>
        </div>}
      </div>
      <p>Gebäude schaltest du in jeder Partie neu frei. {!no3d && "Du kannst für 2D und 3D unterschiedliche Stile wählen."}</p>
      {buildingStyles.map(id => <Choice key={id} id={id} designs={designs} selected={id === designs[field]}
        onSelect={() => designs.change({ [field]: id })}>
        <BuildingArt id={id} model={model} />
      </Choice>)}
    </div>
    {is3d && <div role="group" aria-label="Schiffe">
      <strong>Schiffe in 3D</strong>
      {shipStyles.map(id => <Choice key={id} id={id} designs={designs} selected={id === designs.ship}
        onSelect={() => designs.change({ ship: id })}>
        <ShipArt id={id} />
      </Choice>)}
    </div>}
    <p>Deine Auswahl gilt für deine Ansicht der ganzen Insel.{is3d && " Schiffe bleiben in diesem Browser freigeschaltet."}</p>
  </fieldset>;
}
