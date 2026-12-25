"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BatteryCharging, Box, Check, ChevronDown, Map as MapIcon, Pyramid, RotateCcw, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GameFooter } from "@/components/gameson-footer";
import { CATAN_MAP_THEMES, CATAN_MAP_THEME_LABELS, type CatanMapTheme } from "@/lib/catan-map-theme";
import type { IslandDesigns } from "./use-island-designs";
import { CATAN_TIMES_OF_DAY, CATAN_TIME_OF_DAY_HELP, CATAN_TIME_OF_DAY_LABELS, type CatanTimeOfDay } from "@/lib/catan-time-of-day";
import { DesignNotice, DesignSettings } from "./island-designs";
import { is3DView, type ViewControls } from "./island-view";
import type { useCatanInteractions } from "./interactions";
import { Screen } from "./play-primitives";
import type { useAmbientPreference } from "./use-ambient-preference";
import type { useMapThemePreference } from "./use-map-theme-preference";
import type { useTimeOfDayPreference } from "./use-time-of-day-preference";
import type { useWaterPreference } from "./use-water-preference";

const MODES = [
  { id: "detailed", format: "3D", label: "Detailreich", Icon: Box },
  { id: "simple", format: "3D", label: "Vereinfacht", Icon: Pyramid },
  { id: "map", format: "2D", label: "Animiert", Icon: MapIcon },
  { id: "battery", format: "2D", label: "Stromsparend", Icon: BatteryCharging },
] as const;

function PreferencePicker<T extends string>({ title, defaultChoice, choices, labels, preference, helpId }: {
  title: string; defaultChoice: T; choices: readonly T[]; labels: Record<T, string>;
  preference: { override: T | null; setOverride: (choice: T | null) => void }; helpId?: string;
}) {
  const id = useId();
  return <label htmlFor={id} className="catan-ambient-preference">
    <span><strong id={`${id}-label`}>{title}</strong><small id={`${id}-description`}>Standard der Runde · {labels[defaultChoice]}</small></span>
    <span className="catan-lobby-select-control">
      <select id={id} aria-labelledby={`${id}-label`} aria-describedby={helpId ? `${id}-description ${helpId}` : `${id}-description`}
        value={preference.override ?? ""} onChange={(event) => {
          const value = event.currentTarget.value;
          preference.setOverride(choices.find((choice) => choice === value) ?? null);
        }}>
        <option value="">Automatisch</option>
        {choices.map((choice) => <option key={choice} value={choice}>{labels[choice]}</option>)}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  </label>;
}

function ResetSettings({ onReset }: { onReset: () => boolean }) {
  const statusId = useId();
  const area = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ saved: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!result) return;
    area.current?.scrollIntoView({ block: "end" });
    const timer = window.setTimeout(() => setResult(null), 3500);
    return () => window.clearTimeout(timer);
  }, [result]);
  const message = !result ? "Gilt nur für Catan in diesem Browser."
    : result.saved ? "Einstellungen zurückgesetzt." : "Zurückgesetzt. Der Browser konnte die Änderung nicht dauerhaft speichern.";
  return <div className="catan-settings-reset" ref={area}>
    <Button type="button" variant="outline" aria-describedby={statusId} onClick={() => setResult({ saved: onReset() })}>
      <RotateCcw aria-hidden="true" /><span>Auf Standard zurücksetzen</span>
    </Button>
    <small role="status" id={statusId}>{message}</small>
  </div>;
}

export function SettingsPanel({ open, controls, mapTheme, defaultMapTheme, timeOfDay, defaultTimeOfDay, ambient, water, interactions, spectatorSetting, designs, onClose, onReset }: {
  open: boolean; controls: Pick<ViewControls, "view" | "choose" | "no3d" | "notice">;
  mapTheme: ReturnType<typeof useMapThemePreference>; defaultMapTheme: CatanMapTheme;
  timeOfDay: ReturnType<typeof useTimeOfDayPreference>; defaultTimeOfDay: CatanTimeOfDay;
  ambient: ReturnType<typeof useAmbientPreference>; water: ReturnType<typeof useWaterPreference>;
  interactions?: ReturnType<typeof useCatanInteractions>;
  spectatorSetting?: ReactNode;
  designs?: IslandDesigns;
  onClose: () => void;
  onReset: () => boolean;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const timeHelpId = useId();
  const controlHelpId = useId();
  useLayoutEffect(() => {
    if (!open) return;
    bodyRef.current?.scrollTo(0, 0);
    bodyRef.current?.parentElement?.scrollTo(0, 0);
  }, [open]);
  const is3d = !controls.no3d && is3DView(controls.view);
  const winter = (mapTheme.override ?? defaultMapTheme) === "winter";
  const automaticTime = (timeOfDay.override ?? defaultTimeOfDay) === "auto";
  return <Screen title="Einstellungen" headingIcon={<Settings aria-hidden="true" />} onClose={onClose} bodyRef={bodyRef} className="catan-settings-screen">
    {open && designs && <DesignNotice rewards={designs.newRewards} />}
    <fieldset className="catan-view-options">
      <legend>Anzeigemodus</legend>
      <div>{MODES.filter(({ format }) => !controls.no3d || format === "2D").map(({ id, format, label, Icon }) =>
        <button type="button" key={id} data-catan-view-option={id} aria-pressed={controls.view === id} onClick={() => controls.choose(id)}>
          <Icon aria-hidden="true" />
          <span><strong>{format}</strong><small>{label}</small></span>
          {controls.view === id && <Check className="catan-view-check" aria-hidden="true" />}
        </button>
      )}</div>
    </fieldset>
    {controls.no3d ? <p className="catan-inline-hint">Auf diesem Gerät ist nur 2D verfügbar.</p>
      : open && controls.notice && <p className="catan-inline-hint" role="status">{controls.notice}</p>}
    <div className="catan-appearance-pickers">
      <PreferencePicker title="Kartendesign" defaultChoice={defaultMapTheme}
        choices={CATAN_MAP_THEMES} labels={CATAN_MAP_THEME_LABELS} preference={mapTheme} />
      {is3d && <PreferencePicker title="Tageszeit in 3D" defaultChoice={defaultTimeOfDay}
        choices={CATAN_TIMES_OF_DAY} labels={CATAN_TIME_OF_DAY_LABELS} preference={timeOfDay} helpId={automaticTime ? timeHelpId : undefined} />}
    </div>
    {is3d && <>
      {automaticTime && <p id={timeHelpId} className="catan-inline-hint">{CATAN_TIME_OF_DAY_HELP}</p>}
      <fieldset className="catan-animation-preferences">
        <legend>Animationen in 3D</legend>
        <label className="catan-ambient-preference"><span><strong>Lebendige Insel</strong><small>Tiere, Boote und kleine Bewegungen</small></span><input type="checkbox" aria-label="Lebendige Insel" checked={ambient.enabled} onChange={(event) => ambient.setEnabled(event.target.checked)} /></label>
        {!winter && <label className="catan-ambient-preference"><span><strong>Bewegtes Wasser</strong><small>Wellen und Wasserbewegung</small></span><input type="checkbox" aria-label="Bewegtes Wasser" checked={water.enabled} onChange={(event) => water.setEnabled(event.target.checked)} /></label>}
      </fieldset>
    </>}
    {interactions && <fieldset className="catan-animation-preferences">
      <legend>Bedienung auf diesem Gerät</legend>
      <label className="catan-ambient-preference">
        <span><strong>Zugende absichern</strong><small id={`${controlHelpId}-hold`}>Halte „Zug beenden“ 0,7&nbsp;Sekunden gedrückt.</small></span>
        <input type="checkbox" aria-label="Zugende absichern" aria-describedby={`${controlHelpId}-hold`} checked={interactions.hold} onChange={(event) => interactions.setHold(event.target.checked)} />
      </label>
      {interactions.vibration !== null && <label className="catan-ambient-preference">
        <span><strong>Vibration</strong><small id={`${controlHelpId}-vibration`}>Wenn du Rohstoffe erhältst, baust, Karten kaufst, Angebote bekommst oder am Zug bist.</small></span>
        <input type="checkbox" aria-label="Vibration" aria-describedby={`${controlHelpId}-vibration`} checked={interactions.vibration} onChange={(event) => interactions.setVibration(event.target.checked)} />
      </label>}
      {interactions.showOtherReactions !== null && <label className="catan-ambient-preference">
        <span><strong>Reaktionen anderer Spieler</strong><small id={`${controlHelpId}-reactions`}>Gilt auch für Karten-Pings. Eigene Reaktionen und Pings bleiben sichtbar.</small></span>
        <input type="checkbox" aria-label="Reaktionen anderer Spieler" aria-describedby={`${controlHelpId}-reactions`} checked={interactions.showOtherReactions} onChange={(event) => interactions.setShowOtherReactions(event.target.checked)} />
      </label>}
    </fieldset>}
    {spectatorSetting}
    {open && designs && controls.view !== "battery" && <fieldset className="catan-animation-preferences">
      <legend>Inselwetter</legend>
      <label className="catan-ambient-preference"><span><strong>Regen</strong><small>Alle zehn Minuten ein Schauer von 45 Sekunden</small></span><input type="checkbox" aria-label="Regen" checked={designs.weather} onChange={event => designs.change({ weather: event.target.checked })} /></label>
    </fieldset>}
    {open && designs && <DesignSettings key={is3d ? "3d" : "2d"} designs={designs} is3d={is3d} no3d={controls.no3d} />}
    {open && <ResetSettings onReset={onReset} />}
    {open && <GameFooter />}
  </Screen>;
}
