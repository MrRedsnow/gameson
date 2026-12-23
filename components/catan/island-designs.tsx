"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Check, LockKeyhole } from "lucide-react";
import type { CatanView } from "@/lib/catan";
import { defaultDesigns, earnedDesigns, readDesigns, type IslandDesigns, type Reward } from "@/lib/catan-rewards";
import { storePreference } from "./store-preference";

const key = "catan-island-designs";
let fallback: string | null = null;
function snapshot() {
  if (fallback !== null) return fallback;
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => { if (!event.key || event.key === key) listener(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(key, listener);
  return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(key, listener); };
}

function save(change: Partial<IslandDesigns>) {
  const current = readDesigns(snapshot());
  const earned = [...new Set([...current.earned, ...(change.earned ?? [])])];
  const next = { ...current, ...change, earned };
  const empty = !earned.length && next.weather && next.ship === "classic" && next.building === "classic";
  const value = JSON.stringify(next);
  fallback = storePreference(key, empty ? null : value) ? null : value;
  window.dispatchEvent(new Event(key));
  return fallback === null;
}

export function useIslandDesigns(game: CatanView, settingsOpen: boolean) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  useEffect(() => {
    const earned = earnedDesigns(game);
    const current = readDesigns(snapshot());
    if (earned.some(id => !current.earned.includes(id))) save({ earned, unseen: !settingsOpen });
    else if (settingsOpen && current.unseen) save({ unseen: false });
  }, [game, settingsOpen]);
  return { ...readDesigns(raw), reset: () => save(defaultDesigns) };
}

const labels = {
  classic: ["Klassisch", "Von Beginn an"],
  market: ["Markthaus", "Baue eine Stadt"],
  palace: ["Residenz", "Baue drei Städte"],
  merchant: ["Kaufmann", "Besiedle einen Hafen"],
  royal: ["Königsflotte", "Gewinne eine Partie"],
};

function DesignArt({ ship, id }: { ship: boolean; id: Reward | "classic" }) {
  const gold = "#ffc459", blue = "#295d9f", red = "#ba4927";
  return <svg className="catan-design-art" aria-hidden="true" viewBox="0 0 64 44" fill="#ffe5ab" stroke="#432716" strokeWidth="1.5" strokeLinejoin="round">
    {ship ? <>
      <path d="M29 36V4M15 10h32" strokeWidth="3" />
      <path d="M29 3h15l-5 4 5 2H29Z" fill={id === "royal" ? gold : red} />
      <path d="M17 10H43Q52 19 43 29Q28 25 14 29Q23 19 17 10Z" fill={id === "royal" ? blue : "#fff3ce"} />
      {id === "merchant" && <path d="M24 11h6q5 8-2 16h-5q6-8 1-16m11 0h5q6 9 0 16h-5q5-9 0-16" fill={red} stroke="none" />}
      {id === "royal" && <path d="M25 17l5 3 3-6 3 6 5-3-3 7H28Z" fill={gold} stroke="none" />}
      <path d="M10 28q19 8 45-1l-9 12H19Z" fill="#994e26" />
      <path d="M12 30q19 8 40-1" stroke={gold} fill="none" strokeWidth="2" />
      <path d="M7 39q6-3 12 0t12 0t12 0t13 0" stroke="#7ce6df" fill="none" strokeWidth="3" />
    </> : <>
      <path d="M14 20h36v19H14z" />
      <path d="M9 22l13-14h20l13 14Z" fill={id === "palace" ? blue : red}/>
      <path d="M27 39V29a5 5 0 0 1 10 0v10M18 28h5v5h-5zM41 28h5v5h-5z" fill="#733d21" />
      {id === "market" && <><path d="M14 22H50L55 30H9Z" /><path d="M19 23l-3 6h6l2-6m5 0v6h6v-6m5 0 2 6h6l-3-6" fill={red} stroke="none" /></>}
      {id === "palace" && <><path d="M9 38V18h13v20Z" /><path d="M7 18 15 3l9 15Z" fill={blue}/><path d="M7 18h17M25 21h29" stroke={gold} strokeWidth="3"/><circle cx="15" cy="4" r="2.5" fill={gold}/></>}
    </>}
  </svg>;
}

export function DesignSettings({ designs, showWeather }: { designs: IslandDesigns; showWeather: boolean }) {
  return <>
    {showWeather && <fieldset className="catan-animation-preferences">
      <legend>Inselwetter</legend>
      <label className="catan-ambient-preference"><span><strong>Wetterwechsel</strong><small>Regen, Gewitter, Sonnenstrahlen und im Winter Schnee</small></span><input type="checkbox" aria-label="Wetterwechsel" checked={designs.weather} onChange={event => save({ weather: event.target.checked })} /></label>
    </fieldset>}
    <fieldset className="catan-designs">
      <legend>Inseldesigns · {designs.earned.length}/4 freigeschaltet</legend>
      <p>Deine Auswahl gilt für die ganze Insel in diesem Browser. Freigeschaltete Designs bleiben beim Zurücksetzen erhalten.</p>
      {(["building", "ship"] as const).map(kind => {
        const name = kind === "building" ? "Gebäude" : "Schiffe";
        const options: ("classic" | Reward)[] = kind === "building" ? ["classic", "market", "palace"] : ["classic", "merchant", "royal"];
        return <div key={kind} role="group" aria-label={name}>
          <strong>{name}</strong>
          {options.map(id => {
            const locked = id !== "classic" && !designs.earned.includes(id);
            const selected = id === designs[kind];
            return <button type="button" key={id} disabled={locked} aria-pressed={selected} onClick={() => save({ [kind]: id })}>
              <DesignArt ship={kind === "ship"} id={id} />
              {locked ? <LockKeyhole aria-hidden /> : selected ? <Check aria-hidden /> : null}
              <strong>{labels[id][0]}</strong>
              <small>{locked ? labels[id][1] : selected ? "Aktiv" : "Auswählen"}</small>
            </button>;
          })}
        </div>;
      })}
    </fieldset>
  </>;
}
