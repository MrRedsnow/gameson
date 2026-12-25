"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { ArrowRightLeft, BookOpen, Castle, Check, Dices, FileBadge, Flag, Hammer, Maximize2, Minimize2, Route, Trophy, VenetianMask, Volume2, VolumeX, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CatanBoard, ResourceIcon, boardAction, type BoardMode } from "./board";
import { CatanDice } from "./dice";
import { CatanResourceHand } from "./resource-hand";
import { ResourceActions } from "./resource-actions";
import { EndTurnButton, useCatanInteractions } from "./interactions";
import { useCatanActivity } from "./activity";
import { useCatanSounds } from "./sound";
import { useAmbientPreference } from "./use-ambient-preference";
import { useWaterPreference } from "./use-water-preference";
import { is3DView, useIslandView } from "./island-view";
import { useMapThemePreference } from "./use-map-theme-preference";
import { useTimeOfDayPreference } from "./use-time-of-day-preference";
import { CatanEventNotice } from "./event-notice";
import { ReactionMenu } from "./reactions";
import type { CatanReactions } from "@/lib/catan-reactions";
import { CheatNotice } from "./cheat-notice";
import { CatanScoreboard, CatanStatusPlayerStats } from "./scoreboard";
import { TurnTimer } from "./online-status";
import type { CatanOnlineState } from "@/lib/catan-live";
import { ScoreCup, ScoreLaurel, VictoryTrim } from "./score-art";
import { NavigationHammer, NavigationMap, NavigationPlayers } from "./navigation-art";
import { CardsPanel } from "./cards-panel";
import { useVictoryTour } from "./victory-tour";
import { useIslandDesigns } from "./use-island-designs";
import { SettingsPanel } from "./settings-panel";
import { OverviewPanel, type OverviewPage } from "./overview-panel";
import { ResourceAmounts, Screen, type Send } from "./play-primitives";
import { MapVoteActions } from "./map-vote";
import { TradePanel, type TradeShortcut } from "./trade-panel";
import type { Resource } from "@/lib/catan";
import { useIslandFullscreen } from "./use-island-fullscreen";
import { useFullscreenMenu, type FullscreenMenu } from "./use-fullscreen-menu";
import { CHEAT_WINDOW_MS, COSTS, MAX_CHEAT_CARDS, MAX_TARGET_POINTS, MIN_TARGET_POINTS, PLAYER_COLORS, PLAYER_COLOR_NAMES, RESOURCES, RESOURCE_INFO, canAfford, cheatCardLimit, cheatPenaltyCount, cheatResourceLimits, emptyResources, isTradeRecipient, legalCities, legalRoads, legalSettlements, mapVoteProgress, remainingPieces, requiredDiscard, resourceCount, victoryPoints, type CatanView, type Resources } from "@/lib/catan";
import { DEFAULT_CATAN_MAP_THEME, type CatanMapTheme } from "@/lib/catan-map-theme";
import { DEFAULT_CATAN_TIME_OF_DAY, type CatanTimeOfDay } from "@/lib/catan-time-of-day";
import { catanTurnStatus } from "@/lib/catan-status";
import { buildAvailability, buildPhaseUnavailable, buildUnavailable, type BuildKind } from "@/lib/catan-ux";
export { TradePanel } from "./trade-panel";
import { PlayerPhoto } from "./player-photos";

export function TargetPoints({ value, onChange, disabled = false }: { value: number; onChange: (value: number) => void; disabled?: boolean }) {
  return <div className="catan-target"><div><strong>Siegpunkte</strong><p>Standard 12 · Original 10</p></div><div className="catan-stepper">
    <Button type="button" variant="outline" aria-label="Siegpunkte verringern" disabled={disabled || value <= MIN_TARGET_POINTS} onClick={() => onChange(value - 1)}>−</Button>
    <output aria-label="Siegpunktziel" aria-live="polite">{value}</output>
    <Button type="button" variant="outline" aria-label="Siegpunkte erhöhen" disabled={disabled || value >= MAX_TARGET_POINTS} onClick={() => onChange(value + 1)}>+</Button>
  </div></div>;
}
export function CatanRules() {
  return <details className="catan-rules"><summary><BookOpen aria-hidden="true" />Spielregeln &amp; Baukosten</summary><div>
    <p>Online für 2–8 Personen, an einem Gerät für 2–4. Das Siegpunktziel wählt ihr vor dem Start (8–15, Standard 12, Originalregel 10).</p>
    <p><strong>Kartenabstimmung:</strong> Vor jeder Partie stimmen alle über die Karte ab. Nach allen Stimmen gilt die Mehrheit. Bei Gleichstand entscheidet die Spielleitung. Bei Ablehnung wird eine neue Karte derselben Größe erzeugt und erneut abgestimmt. Lokal ist die zuerst eingetragene Person die Spielleitung.</p>
    <ol>
      <li><strong>Gründen:</strong> Reihum je eine Siedlung und Straße setzen, anschließend rückwärts die zweite. Nur die zweite Siedlung bringt Startrohstoffe.</li>
      <li><strong>Würfeln:</strong> Passende Landschaften geben allen angrenzenden Siedlungen einen, Städten zwei Rohstoffe. Der Räuber blockiert sein Feld.</li>
      <li><strong>Bei einer 7:</strong> Wer mehr als sieben Rohstoffkarten hat, gibt die Hälfte ab (abgerundet). Danach Räuber versetzen und eine Karte stehlen.</li>
      <li><strong>Handeln und bauen:</strong> In beliebiger Reihenfolge. Die Person am Zug ist an jedem Angebot unter Mitspielenden beteiligt. Ihr könnt Rohstoffe tauschen, verschenken oder anfragen. Bei der Bank gilt 4:1, mit Häfen 3:1 beziehungsweise 2:1. Zwischen Siedlungen bleibt eine Kreuzung frei.</li>
      <li><strong>Karten und Punkte:</strong> Höchstens eine Entwicklungskarte pro Zug, frühestens im nächsten Zug; auch vor dem Würfeln. Siegpunktkarten zählen verdeckt sofort. Ab fünf zusammenhängenden Straßen bzw. drei Rittern gibt es je zwei Sonderpunkte. Gleichstände behalten die bisherigen Besitzer.</li>
    </ol>
    <p>Du gewinnst, sobald du im eigenen Zug das Ziel erreichst. Vorräte und Bank sind begrenzt.</p>
    <div className="catan-rule-costs">{Object.entries(COSTS).map(([kind, cost]) => <div key={kind}><strong>{BUILDING_NAMES[kind]}</strong><Cost cost={cost} /></div>)}</div>
    <div className="catan-rule-legend">{RESOURCES.map((r) => <span key={r}><ResourceIcon resource={r} />{RESOURCE_INFO[r].label}</span>)}<span><b>R</b> Räuber</span></div>
    <a href="https://www.catan.com/sites/default/files/2021-06/catan_base_rules_2020_200707.pdf" target="_blank" rel="noreferrer">Offizielle Regeln &amp; Almanach (PDF)</a>
  </div></details>;
}
const BUILDING_NAMES: Record<string, string> = { road: "Straße", settlement: "Siedlung", city: "Stadt", development: "Entwicklungskarte" };
const BuildIcon = { road: Route, settlement: Flag, city: Castle, development: FileBadge };
const BUILDING_ACTIONS: Record<BuildKind, string> = {
  road: "Straße platzieren", settlement: "Siedlung platzieren", city: "Stadt ausbauen", development: "Entwicklungskarte kaufen",
};
const BUILDING_DESCRIPTIONS: Record<BuildKind, string> = {
  road: "Verbindet Siedlungen und erweitert dein Netz.",
  settlement: "Bringt dir Siegpunkte und neue Rohstoffe.",
  city: "Ersetzt eine Siedlung. Doppelte Rohstofferträge!",
  development: "Zieh eine Entwicklungskarte.",
};
function Cost({ cost, available }: { cost: Partial<Resources>; available?: Resources }) {
  return <span className="catan-cost">{RESOURCES.filter((r) => cost[r]).map((r) => {
    const missing = available !== undefined && available[r] < cost[r]!;
    return <span key={r} data-catan-cost={r} title={RESOURCE_INFO[r].label}><ResourceIcon resource={r} /><b className={missing ? "is-missing" : undefined}>{cost[r]}</b><span className="sr-only"> {RESOURCE_INFO[r].label}{missing ? ` benötigt, ${available[r]} vorhanden` : ""}</span></span>;
  })}</span>;
}
export type CatanTab = "insel" | FullscreenMenu;
export const CATAN_TABS: { id: CatanTab; label: string; fullLabel?: string; Icon: ComponentType }[] = [
  { id: "insel", label: "Insel", Icon: NavigationMap },
  { id: "karten", label: "Entw.", fullLabel: "Entwicklungskarten", Icon: FileBadge },
  { id: "bauen", label: "Bauen", Icon: NavigationHammer },
  { id: "handel", label: "Handel", Icon: ArrowRightLeft },
  { id: "uebersicht", label: "Übersicht", Icon: NavigationPlayers },
];
const SPECTATOR_TABS = CATAN_TABS.filter(({ id }) => id === "insel" || id === "uebersicht");
const CARD_TAPS_TO_OPEN = 5;

function CheatPanel({ game, busy, send, onClose }: { game: CatanView; busy: boolean; send: Send; onClose: () => void }) {
  const [resources, setResources] = useState(emptyResources());
  const hand = game.me!.resources;
  const limit = cheatCardLimit(hand);
  const count = resourceCount(resources);
  const risk = cheatPenaltyCount(hand, count || 1);
  const warning = !risk ? "Bei leerer Hand entfällt die Strafe."
    : risk === 1 ? "Erwischt? Du gibst deine einzige Karte ab."
    : !count ? "Erwischt? Du gibst doppelt so viele Karten ab."
    : `Erwischt? Du gibst ${risk} eigene Karten ab.`;
  const available = cheatResourceLimits(game);
  const confirm = async () => {
    if (await send({ type: "cheat", resources })) onClose();
  };
  return <Screen title="Mogeln" headingIcon={<VenetianMask />} onClose={onClose}
    subtitle={`Die anderen haben ${CHEAT_WINDOW_MS / 1000} Sekunden, um dich zu erwischen.`}
    actions={<>
      <p className="catan-mogeln-warning" role="status">{warning}</p>
      <Button className="catan-primary" disabled={busy || !count || count > limit || !canAfford(available, resources)} onClick={confirm}>Mogeln</Button>
    </>}>
    <p className="catan-mogeln-rules">Eine Karte geht immer. Sonst gilt die Hälfte deiner Hand, maximal {MAX_CHEAT_CARDS} Karten.</p>
    <ResourceAmounts label="Aus der Bank" value={resources} maximum={available} limit={limit} onChange={setResources} disabled={busy} />
  </Screen>;
}

export function suggestedTab(game: CatanView): CatanTab {
  if (game.phase === "finished") return "uebersicht";
  if (!game.me) return "insel";
  if (requiredDiscard(game)) return "karten";
  if (game.trade && (game.trade.fromId === game.me.id || isTradeRecipient(game.trade, game.me.id))) return "handel";
  // Rolling never replaces the island with a screen of unavailable buildings.
  return "insel";
}
export function navigationTask(game: CatanView): { key: string; tab: CatanTab } | null {
  if (game.phase === "map_vote") return { key: `map:${game.mapVote!.id}:${Object.keys(game.mapVote!.votes).length === game.players.length ? "tie" : "vote"}`, tab: "insel" };
  if (game.phase === "finished") return { key: "finished", tab: "uebersicht" };
  if (!game.me) return null;
  const own = game.players[game.currentPlayer].id === game.me.id;
  if (requiredDiscard(game)) return { key: game.cheatPenalty ? `penalty:${game.cheatPenalty.attemptId}` : `discard:${game.turn}`, tab: "karten" };
  if (game.trade && isTradeRecipient(game.trade, game.me.id)) return { key: `offer:${game.trade.id}`, tab: "handel" };
  if (own && (game.phase.startsWith("setup") || ["robber", "steal", "free_roads"].includes(game.phase))) return { key: `${game.turn}:${game.phase}:${game.setupIndex}`, tab: "insel" };
  return null;
}

export function resolveNavigation(game: CatanView, state: { task: string | null; tab: CatanTab }) {
  const task = navigationTask(game);
  if ((state.tab === "cheat" && game.players[game.currentPlayer].id !== game.me?.id) || (state.task?.startsWith("penalty:") && !game.cheatPenalty)) {
    return { task: task?.key ?? null, tab: suggestedTab(game) };
  }
  if (task?.key === state.task || (!task && state.task === null)) return state;
  return { task: task?.key ?? null, tab: task?.tab ?? state.tab };
}

function BuildChoices({ game, busy, selected, onBuild, onTrade }: {
  game: CatanView; busy: boolean; selected: BuildKind | null;
  onBuild: (kind: BuildKind) => void; onTrade: (shortcut: TradeShortcut) => void;
}) {
  const buildId = useId();
  const restriction = buildPhaseUnavailable(game);
  const me = game.me!;
  const pieces = game.players.find(player => player.id === me.id)!.pieces;
  return <>
    {restriction && <p className="catan-inline-hint" role="status">{restriction}</p>}
    <div className="catan-build-list">{(Object.keys(COSTS) as BuildKind[]).map((kind) => {
      const Icon = BuildIcon[kind];
      const { reason, shortage } = buildAvailability(game, kind);
      const shortageId = shortage ? `${buildId}-missing-${kind}` : undefined;
      return <div key={kind} className="catan-build-option" data-available={!reason}>
        <button type="button" className="catan-build-choice" aria-pressed={selected === kind} aria-disabled={busy || Boolean(reason)} aria-describedby={shortageId} onClick={() => { if (!busy && !reason) onBuild(kind); }}>
          <Icon aria-hidden="true" /><span>
            <span className="catan-build-title">
              <strong>{BUILDING_NAMES[kind]}{kind === "development" ? " kaufen" : ""}</strong>
              {kind !== "development" && <small>{remainingPieces(pieces, kind)} übrig</small>}
            </span>
            <Cost cost={COSTS[kind]} available={me.resources} />
            {reason && !restriction && !shortage && <small className="is-unavailable">{reason}</small>}
            {kind === "development" && <small>{game.deckCount} im Stapel</small>}
          </span>{selected === kind && <Check aria-hidden="true" />}
        </button>
        {shortage && <span id={shortageId} hidden>Du brauchst zusätzlich {shortage.summary}.</span>}
        {shortage && !game.trade && <div className="catan-build-missing">
          <Button variant="outline" type="button" disabled={busy} title="Fehlende Rohstoffe anfragen"
            aria-label={`${shortage.summary} für ${BUILDING_NAMES[kind]} anfragen`}
            onClick={() => onTrade({ action: "request", wanted: shortage.wanted })}>
            <ArrowRightLeft aria-hidden="true" />
          </Button>
        </div>}
      </div>;
    })}</div>
  </>;
}

type PlayerViewProps = {
  game: CatanView; send?: Send; busy: boolean; local: boolean; offline?: boolean; onHide?: () => void; onRematch?: () => void; lobbyHref?: string;
  online?: CatanOnlineState; reactions?: CatanReactions; onAbortVote?: (vote: boolean) => Promise<boolean>;
  spectatorSetting?: ReactNode;
  afterNotificationSequence?: number; onActivityRead?: (sequence: number) => void;
  animationBaseline?: number; defaultMapTheme?: CatanMapTheme; defaultTimeOfDay?: CatanTimeOfDay; serverOffsetMs?: number;
};

// Fullscreen belongs to the match. Always unmount the private view during a handoff.
export function CatanGameUI(props: PlayerViewProps | { handoff: ReactNode }) {
  const fullscreen = useIslandFullscreen();
  if ("handoff" in props) return props.handoff;
  return <PlayerView key={props.game.me?.id} {...props} fullscreen={fullscreen} />;
}

function PlayerView({ game, send: sendAction, busy: externalBusy, local, offline = false, online, reactions, onAbortVote, onHide, onRematch, lobbyHref, spectatorSetting, afterNotificationSequence, onActivityRead, animationBaseline = 0, defaultMapTheme = DEFAULT_CATAN_MAP_THEME, defaultTimeOfDay = DEFAULT_CATAN_TIME_OF_DAY, serverOffsetMs, fullscreen }: PlayerViewProps & { fullscreen: ReturnType<typeof useIslandFullscreen> }) {
  const playRef = useRef<HTMLDivElement>(null);
  const fullscreenToggleRef = useRef<HTMLButtonElement>(null);
  const scoreboardToggleRef = useRef<HTMLButtonElement>(null);
  const scoreboardRef = useRef<HTMLElement>(null);
  const scoreboardId = useId();
  const [scoreboardOpen, setScoreboardOpen] = useState(false);
  const focusPlacement = useRef(false);
  const pending = useRef(false);
  const [inFlight, setInFlight] = useState(false);
  const attempt = game.pendingCheat;
  const submitting = externalBusy || inFlight;
  const busy = submitting || Boolean(attempt || game.cheatPenalty);
  const [build, setBuild] = useState<{ mode: BoardMode; context: string } | null>(null);
  const [buildChoice, setBuildChoice] = useState<{ context: string; kind: BuildKind } | null>(null);
  const [selection, setSelection] = useState<{ mode: BoardMode; id: number; context: string } | null>(null);
  const [victimChoice, setVictimChoice] = useState<{ id: string; context: string } | null>(null);
  const [choice, setChoice] = useState(() => ({ task: navigationTask(game)?.key ?? null, tab: suggestedTab(game) }));
  const [resource, setResource] = useState<Resource>("wood");
  const [shortcut, setShortcut] = useState<TradeShortcut | null>(null);
  const menuId = useId();
  const [seaTarget, setSeaTarget] = useState<HTMLDivElement | null>(null);
  const [controlsTarget, setControlsTarget] = useState<HTMLDivElement | null>(null);
  const [overviewChoice, setOverviewChoice] = useState<{ finished: boolean; page: OverviewPage }>({ finished: game.phase === "finished", page: "menu" });
  const overviewPage = overviewChoice.finished === (game.phase === "finished") ? overviewChoice.page : "menu";
  const setOverviewPage = (page: OverviewPage) => setOverviewChoice({ finished: game.phase === "finished", page });
  const voting = game.phase === "map_vote";
  const me = game.me; const active = game.players[game.currentPlayer]; const own = !voting && active.id === me?.id;
  const handInteractive = own && game.phase !== "finished" && !busy && !offline && Boolean(sendAction);
  const cheatStep = useRef(0);
  useLayoutEffect(() => { cheatStep.current = 0; }, [game.id, game.turn, game.setupIndex, handInteractive]);
  const tabs = me ? CATAN_TABS : SPECTATOR_TABS;
  const discardCount = requiredDiscard(game);
  const needsDiscard = discardCount > 0;
  const payingPenalty = Boolean(game.cheatPenalty && needsDiscard);
  const buildContext = JSON.stringify([game.id, me?.id, active.id, game.turn, game.phase]);
  const victimContext = JSON.stringify([buildContext, game.robberHex]);
  const selectedVictim = own && game.phase === "steal" && victimChoice?.context === victimContext && game.victims.includes(victimChoice.id) ? victimChoice.id : null;
  if (victimChoice && selectedVictim === null) setVictimChoice(null);
  const chosenBuild = me && buildChoice?.context === buildContext && !buildUnavailable(game, buildChoice.kind) ? buildChoice.kind : null;
  if (buildChoice && chosenBuild === null) setBuildChoice(null);
  const viewControls = useIslandView(game.id);
  const endTour = useVictoryTour(game, animationBaseline, viewControls.view !== "battery");
  const navigation = resolveNavigation(game, choice);
  if (navigation !== choice) setChoice(navigation);
  const tab = endTour || navigation.tab === "cheat" || navigation.tab === "einstellungen" || navigation.tab === "rohstoff" ? "insel" : navigation.tab;
  const { expanded } = fullscreen;
  const selectTab = useCallback((next: CatanTab) => setChoice({ task: navigation.task, tab: next }), [navigation.task]);
  function startTrade(next: TradeShortcut) {
    if (busy || offline || game.trade || game.phase !== "main") return;
    setShortcut(next);
    selectTab("handel");
  }
  function tapHandField(target: EventTarget) {
    if (!handInteractive) return;
    const field = target instanceof Element ? target.closest<HTMLElement>('[data-catan-resource="cards"], [data-catan-status-player-hand]') : null;
    if (!field) { cheatStep.current = 0; return; }
    field.animate?.([{ filter: "brightness(1.55)" }, { filter: "brightness(1)" }], { duration: 180, easing: "ease-out" });
    cheatStep.current++;
    if (cheatStep.current === CARD_TAPS_TO_OPEN) {
      cheatStep.current = 0;
      selectTab("cheat");
    }
  }
  const activeMenu = endTour || navigation.tab === "insel" ? null : navigation.tab;
  if (shortcut && activeMenu !== "handel") setShortcut(null);
  if (scoreboardOpen && (activeMenu || voting)) setScoreboardOpen(false);
  const selectMenu = useCallback((next: FullscreenMenu | null) => selectTab(next ?? "insel"), [selectTab]);
  const menuTask = activeMenu === "uebersicht" && game.phase === "finished" ? `finished:${overviewPage}` : navigation.task;
  const { bindNav: menuNavRef, bindBoard: menuBoardRef, close: closeMenu, click: clickMenu } = useFullscreenMenu(activeMenu, selectMenu, expanded, menuTask);
  // A newly unlocked view can start expanded. Keep Escape usable unless a task menu needs focus.
  const wasExpanded = useRef(false);
  useLayoutEffect(() => {
    if (wasExpanded.current === expanded) return;
    wasExpanded.current = expanded;
    if (expanded && activeMenu) return;
    if (!expanded && activeMenu) closeMenu(false);
    fullscreenToggleRef.current?.focus({ preventScroll: true });
  }, [expanded, activeMenu, closeMenu]);
  const panelProps = (id: FullscreenMenu) => {
    const { label, fullLabel } = id === "cheat" ? { label: "Mogeln" }
      : id === "rohstoff" ? { label: RESOURCE_INFO[resource].label }
      : id === "einstellungen" ? { label: "Einstellungen" } : CATAN_TABS.find((item) => item.id === id)!;
    return {
      "data-state": activeMenu === id ? "active" : "inactive",
      "data-catan-menu-panel": id,
      "data-catan-fullscreen-panel": id,
      id: `${menuId}-${id}`,
      role: "dialog",
      "aria-label": id === "karten" && needsDiscard ? "Rohstoffe abgeben" : fullLabel ?? label,
      "aria-labelledby": undefined,
      tabIndex: -1,
    };
  };
  const activity = useCatanActivity(game, afterNotificationSequence, onActivityRead);
  const sounds = useCatanSounds(game, animationBaseline);
  const interactions = useCatanInteractions(local ? null : game, animationBaseline);
  const designs = useIslandDesigns(game, activeMenu === "einstellungen", is3DView(viewControls.view) ? "3d" : "2d");
  const ambient = useAmbientPreference();
  const water = useWaterPreference();
  const mapTheme = useMapThemePreference();
  const timeOfDay = useTimeOfDayPreference();
  const winterEnabled = (mapTheme.override ?? defaultMapTheme) === "winter";
  // Apply every default even if the browser blocks storage or hides a device-specific option.
  const resetSettings = () => [
    viewControls.choose(null), mapTheme.setOverride(null), timeOfDay.setOverride(null),
    ambient.setEnabled(null), water.setEnabled(null), sounds.reset(), designs.reset(),
    interactions.setHold(null), interactions.setVibration(null), interactions.setShowOtherReactions(null),
  ].every(Boolean);
  const send: Send = async (action) => {
    if (!me || !sendAction || submitting || pending.current) return false;
    if ((attempt && action.type !== "catch_cheat") || (game.cheatPenalty && action.type !== "pay_cheat_penalty")) return false;
    pending.current = true; setInFlight(true);
    try {
      const accepted = await sendAction(action);
      if (!accepted) sounds.cue("ui_error");
      else if (action.type === "cheat" && game.phase === "main") { setBuild(null); setSelection(null); }
      else if (action.type === "cancel_trade") sounds.cue("ui_cancel");
      else if (action.type === "accept_trade") {
        const offerTask = `offer:${action.offerId}`;
        setChoice((current) => {
          if (current.tab !== "handel" || (current.task !== null && current.task !== offerTask)) return current;
          return { ...current, tab: "insel" };
        });
      }
      return accepted;
    } catch (error) { sounds.cue("ui_error"); throw error; }
    finally { pending.current = false; setInFlight(false); }
  };
  const finished = game.phase === "finished";
  const onlineMatch = !local && !finished && me ? online : undefined;
  const myDeadline = !offline && me && onlineMatch?.actors.includes(me.id) ? onlineMatch.deadline : null;
  const voted = me && voting && Object.hasOwn(game.mapVote!.votes, me.id);
  const voteTied = voting && mapVoteProgress(game).tied;
  const resolvesMapTie = voteTied && me?.id === game.mapVote!.hostPlayerId;
  const statusPlayer = (finished ? game.players.find((p) => p.id === game.winner) : undefined) ?? active;
  const setup = own && game.phase.startsWith("setup");
  let mode: BoardMode = null;
  if (own && !payingPenalty) {
    if (game.phase === "setup_settlement") mode = "settlement";
    else if (game.phase === "setup_road" || game.phase === "free_roads") mode = "road";
    else if (game.phase === "robber") mode = "robber";
    else if (game.phase === "main" && build?.context === buildContext) mode = build.mode;
  }
  const choices = !me ? [] : mode === "road" ? legalRoads(game, me.id, game.phase === "setup_road" ? game.setupVertex : null) : mode === "settlement" ? legalSettlements(game, me.id, game.phase === "setup_settlement") : mode === "city" ? legalCities(game, me.id) : mode === "robber" ? game.board.hexes.filter((h) => h.id !== game.robberHex).map((h) => h.id) : [];
  const selected = selection && selection.mode === mode && selection.context === buildContext && choices.includes(selection.id) ? selection.id : null;
  if (selection && selected === null) setSelection(null);
  useLayoutEffect(() => {
    if (!focusPlacement.current || activeMenu || busy) return;
    focusPlacement.current = false;
    playRef.current?.querySelector<SVGElement>('[data-catan-build-target][tabindex="0"]')?.focus({ preventScroll: true });
  }, [activeMenu, busy, mode]);
  const selectPlace = (id: number) => { if (!busy) setSelection({ mode, id, context: buildContext }); };
  const canBuild = game.phase !== "main" || (me && mode && mode !== "robber" && canAfford(me.resources, COSTS[mode]));
  const cancelBuild = () => {
    if (busy) return;
    setBuild(null); setSelection(null);
    selectTab("bauen");
  };
  const startBuild = async (kind: BuildKind, fromKeyboard: boolean) => {
    if (busy || buildUnavailable(game, kind)) return;
    if (kind === "development") {
      if (await send({ type: "buy_development" })) { setBuildChoice(null); selectTab("insel"); }
    } else {
      focusPlacement.current = fromKeyboard;
      setBuildChoice(null);
      setBuild({ mode: kind, context: buildContext }); setSelection(null); selectTab("insel");
    }
  };
  const commit = async () => { if (busy) return; const action = selected === null ? null : boardAction(mode, selected); if (action && await send(action)) { setBuild(null); setSelection(null); selectTab("insel"); } };
  const hideHand = () => { closeMenu(false); onHide?.(); };
  const endTurn = <EndTurnButton hold={interactions.hold} disabled={busy || Boolean(activeMenu)} onEnd={async () => { if (await send({ type: "end_turn" })) { setBuild(null); setSelection(null); } }} />;
  const canEndTurn = own && game.phase === "main" && !game.trade && !mode && !payingPenalty;
  const go = (target: CatanTab, text: string) => <Button className="catan-primary" onClick={() => selectTab(target)}>{text}</Button>;
  const incomingTrade = me && isTradeRecipient(game.trade, me.id);
  const outgoingTrade = me && game.trade?.fromId === me.id;
  const statusHint = offline ? "Verbindung unterbrochen" : catanTurnStatus(game, { choosingBuild: mode !== null }).replace(/\.$/, "");
  const points = me ? victoryPoints(game, me) : statusPlayer.points;
  const victoryBanner = expanded && finished;
  const scoreLabel = victoryBanner ? `Punktetafel: ${statusPlayer.name} gewinnt mit ${statusPlayer.points} von ${game.targetPoints} Siegpunkten`
    : me ? `Punktetafel: Du hast ${points} von ${game.targetPoints} Siegpunkten` : "Punktetafel";
  let turnActions: ReactNode;
  if (voting) turnActions = me && (!voted || resolvesMapTie) ? <MapVoteActions mapId={game.mapVote!.id} resolvesTie={resolvesMapTie} send={send} busy={busy} /> : undefined;
  else if (needsDiscard) turnActions = go("karten", `${discardCount} ${discardCount === 1 ? "Karte" : "Karten"} abgeben`);
  else if (own && game.phase === "roll") turnActions = <Button className="catan-primary catan-roll-button" disabled={busy} onClick={() => void send({ type: "roll" })}><Dices />Würfeln</Button>;
  else if (incomingTrade) turnActions = go("handel", "Handelsangebot ansehen");
  else if (outgoingTrade || (own && game.phase === "main" && game.trade)) turnActions = go("handel", "Offenen Handel ansehen");

  let islandActions = canEndTurn ? endTurn : turnActions;
  if (endTour) islandActions = <Button className="catan-primary" onClick={endTour}><Trophy />Zum Ergebnis</Button>;
  else if (mode) islandActions = <>{game.phase === "main" && <Button variant="outline" data-catan-sound="cancel" disabled={busy} onClick={cancelBuild}>Abbrechen</Button>}<Button className="catan-primary" disabled={busy || selected === null || !canBuild} onClick={() => void commit()}>{mode === "robber" ? "Räuber versetzen" : expanded ? "Bauen" : "Bauen bestätigen"}</Button></>;
  else if (own && game.phase === "steal" && !payingPenalty) islandActions = <Button className="catan-primary" disabled={busy || selectedVictim === null} onClick={async () => { if (selectedVictim && await send({ type: "steal", victimId: selectedVictim })) setVictimChoice(null); }}>Karte stehlen</Button>;
  const islandTitle = !me ? "Insel" : voting ? "Eure Karte prüfen" : mode === "settlement" && game.phase === "setup_settlement" ? `${game.setupIndex < game.players.length ? "Erste" : "Zweite"} Siedlung setzen`
    : mode ? `${mode === "robber" ? "Räuber" : BUILDING_NAMES[mode]} platzieren` : own && game.phase === "steal" ? "Wen möchtest du bestehlen?" : "Eure Insel";
  const developmentCount = me?.development.length ?? 0;
  const buildCount = me ? (Object.keys(COSTS) as BuildKind[]).filter((kind) => !buildUnavailable(game, kind)).length : 0;
  const badges: Partial<Record<CatanTab, { text?: string; tone: string; description: string }>> = {
    karten: voting && !expanded ? undefined : { text: String(developmentCount), tone: "", description: `${developmentCount} ${developmentCount === 1 ? "Entwicklungskarte" : "Entwicklungskarten"}` },
    bauen: voting ? undefined : { text: String(buildCount), tone: buildCount ? "is-ready" : "", description: `${buildCount} ${buildCount === 1 ? "Bau- oder Kaufoption" : "Bau- oder Kaufoptionen"} mit deinen Rohstoffen verfügbar` },
    handel: incomingTrade ? { text: "1", tone: "is-alert", description: "Ein Handelsangebot wartet auf deine Antwort" } : outgoingTrade ? { tone: "is-dot", description: "Dein Angebot ist noch offen" } : undefined,
    uebersicht: onlineMatch?.abortVotes.length ? { tone: "is-dot", description: "Abstimmung über Spielabbruch läuft" } : undefined,
    insel: mode || (own && game.phase === "steal") ? { tone: "is-dot", description: "Die Insel wartet auf deine Auswahl" } : undefined,
  };
  useEffect(() => {
    if (!scoreboardOpen) return;
    const outside = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !scoreboardToggleRef.current?.contains(target) && !scoreboardRef.current?.contains(target)) setScoreboardOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [scoreboardOpen]);
  useEffect(() => {
    if (!scoreboardOpen && !expanded && !activeMenu) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (event.target instanceof Element && event.target.closest("[data-radix-popper-content-wrapper]")) return;
      if (scoreboardOpen) {
        event.preventDefault();
        setScoreboardOpen(false);
        scoreboardToggleRef.current?.focus({ preventScroll: true });
        sounds.cue("ui_cancel");
        return;
      }
      if (!(event.target instanceof Node) || !playRef.current?.contains(event.target)) return;
      event.preventDefault();
      if (activeMenu) { event.stopPropagation(); closeMenu(true); }
      else fullscreen.close();
      sounds.cue("ui_cancel");
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [scoreboardOpen, expanded, activeMenu, closeMenu, fullscreen, sounds]);
  return <div ref={playRef} role="region" aria-label="Catan-Spiel" data-catan-spectator={!me || undefined} data-catan-sequence={game.sequence} data-catan-theme={winterEnabled ? "winter" : undefined} className={`catan-play${voting ? " is-map-vote" : ""}${expanded ? " is-board-expanded" : ""}${activeMenu ? " is-menu-open" : ""}`} onPointerUpCapture={(event) => {
    if (event.button === 0) tapHandField(event.target);
  }} onClickCapture={(event) => {
    endTour?.();
    // Touch browsers can suppress click after pointerup. Only count keyboard and legacy clicks here.
    if (event.detail === 0 || !window.PointerEvent) tapHandField(event.target);
    const control = event.target instanceof Element ? event.target.closest("button, [role='button']") : null;
    if (control?.getAttribute("data-catan-sound") === "cancel" && !control.hasAttribute("disabled") && control.getAttribute("aria-disabled") !== "true") sounds.cue("ui_cancel");
  }}>
    <div className={`catan-status-bar${own ? " is-yours" : ""}`}>
      <div className="catan-status" data-catan-victory={victoryBanner || undefined} style={{ "--player-color": PLAYER_COLORS[statusPlayer.color] } as React.CSSProperties}>
        {victoryBanner && <VictoryTrim />}
        <div className="catan-status-main" aria-live="polite" aria-atomic="true" onPointerDown={(event) => {
          // Keep the synthetic mouse event after a mobile tap from blurring the dialog.
          if (handInteractive && event.pointerType === "touch" && event.target instanceof Element && event.target.closest("[data-catan-status-player-hand]")) event.preventDefault();
        }}>
          {victoryBanner ? <ScoreLaurel /> : voting ? <i className="catan-player-dot" aria-hidden="true" /> : <PlayerPhoto playerId={statusPlayer.id} />}
          <span className="catan-status-copy">
            {voting ? <strong>Kartenabstimmung</strong> : victoryBanner ? <strong className="catan-victory-title">
              <span className="catan-victory-winner">
                <span aria-hidden="true">Sieg! </span>
                <span className="catan-status-player-name" title={statusPlayer.name}>{statusPlayer.name}</span>
              </span>
              <span aria-hidden="true"> gewinnt</span>
            </strong> : <span className="catan-status-identity">
              <strong className="catan-status-player-name" title={statusPlayer.name}>{statusPlayer.name}</strong>
              <CatanStatusPlayerStats game={game} player={statusPlayer} points={statusPlayer.id === me?.id ? points : statusPlayer.points} />
            </span>}
            {!voting && !finished && <span className="sr-only">{own ? "Du bist am Zug." : "Ist am Zug."}</span>}
            {attempt && me && sendAction && (local || me.id !== attempt.playerId) && !offline ? <button
              type="button" className="catan-status-hint catan-catch-cheat" title="Mogelversuch aufdecken"
              disabled={externalBusy || inFlight} onClick={() => void send({ type: "catch_cheat", attemptId: attempt.id })}
            >{statusHint}</button> : <span className={`catan-status-hint${offline ? " catan-status-offline" : ""}`} title={statusHint}>
              {myDeadline !== null && <TurnTimer deadline={myDeadline} serverOffsetMs={serverOffsetMs} />}
              {offline ? <><WifiOff aria-hidden="true" /><span>{statusHint}</span></> : statusHint}
            </span>}
          </span>
        </div>
        {!voting && <div className="catan-status-metrics">
          {(!victoryBanner || game.dice) && <div className="catan-status-roll">
            {game.dice ? <CatanDice dice={game.dice} /> : me && <span className="catan-status-roll-label">Würfeln</span>}
          </div>}
          <button ref={scoreboardToggleRef} type="button" className="catan-status-points" aria-label={scoreLabel} aria-expanded={scoreboardOpen} aria-controls={scoreboardOpen ? scoreboardId : undefined} onClick={() => {
            if (activeMenu) closeMenu(false);
            setScoreboardOpen(!scoreboardOpen);
          }}>
            {victoryBanner ? <>
              <ScoreCup /><span>{statusPlayer.points}<small> / {game.targetPoints}</small></span>
              <span className="catan-victory-progress" aria-hidden="true" />
            </> : <><Trophy aria-hidden="true" />{me && <span>{points}<small> / {game.targetPoints}</small></span>}</>}
          </button>
          {victoryBanner && <ScoreLaurel />}
        </div>}
        {victoryBanner && <VictoryTrim />}
      </div>
      {voting && !local && <ul className="catan-map-player-colors" aria-label="Spielerfarben">
        {game.players.map((player) => <li key={player.id} style={{ "--player-color": PLAYER_COLORS[player.color] } as React.CSSProperties}>
          <PlayerPhoto playerId={player.id} />
          <span><strong>{player.name}</strong><span className="catan-player-color-name"> · {PLAYER_COLOR_NAMES[player.color]}</span></span>
        </li>)}
      </ul>}
    </div>
    <div className="catan-world">
    <div ref={setSeaTarget} className="catan-world-sea" data-catan-frozen={winterEnabled || undefined} aria-hidden="true" />
    {me && (!voting || expanded) && <CatanResourceHand game={game} animationBaseline={animationBaseline} interactive={handInteractive}
      resourceMenuId={`${menuId}-rohstoff`} selectedResource={resource} menuOpen={activeMenu === "rohstoff"}
      onResource={!busy && !offline && (game.phase === "main" || game.phase === "roll") ? (next) => {
        setResource(next);
        if (next === resource && activeMenu === "rohstoff") closeMenu(true);
        else selectTab("rohstoff");
      } : undefined} />}
    {!voting && !finished && <CatanEventNotice game={game} animationBaseline={animationBaseline} />}
    {!voting && !payingPenalty && <CheatNotice key={game.id} game={game} />}

    <div ref={menuBoardRef} className="catan-menu-stage">
    {scoreboardOpen && <CatanScoreboard ref={scoreboardRef} id={scoreboardId} game={game} ownPoints={points} />}
    <div data-state="active" className="catan-tab-panel catan-tab-insel">
      <section className="catan-screen catan-island-screen" inert={activeMenu !== null}>
        <div className="catan-island-canvas">
          <CatanBoard key={game.mapVote?.id ?? "accepted"} game={game} mode={mode} choices={choices} selected={selected} onSelect={selectPlace} disabled={busy} onInspect={sounds.preview} menuOpen={activeMenu !== null} islandVisible animationBaseline={animationBaseline} ambientEnabled={ambient.enabled} waterEnabled={water.enabled} winterEnabled={winterEnabled} timeOfDay={timeOfDay.override ?? defaultTimeOfDay} serverOffsetMs={serverOffsetMs} seaTarget={seaTarget} controlsTarget={controlsTarget} fullscreen={expanded}
            mapPings={me && !finished ? { local, reactions, showOthers: interactions.showOtherReactions ?? true, hidden: scoreboardOpen } : undefined}
            endTour={endTour} newDesigns={designs.unseen.length} buildingStyle={designs.building} buildingStyle3d={designs.building3d}
            shipStyle={designs.ship} weatherEnabled={designs.weather}
            viewControls={{ ...viewControls, settingsId: `${menuId}-einstellungen`, settingsOpen: activeMenu === "einstellungen",
              openSettings: () => { viewControls.checkSupport(); selectTab("einstellungen"); } }}
          />
        </div>
        <section className={`catan-island-dock${own && game.phase === "steal" ? " is-steal" : ""}`} aria-label={islandTitle} data-menu-hidden={activeMenu ? "true" : undefined} aria-hidden={activeMenu ? true : undefined} inert={activeMenu !== null}>
          {!voting && <div className="catan-island-context">
            {mode && mode !== "robber" && !setup && <div className="catan-placement-controls">
              <header className="catan-placement-heading"><div><h2>{islandTitle}</h2><p role="status">{selected === null ? "Wähle einen markierten Bauplatz auf der Karte." : "Auswahl bereit · Bestätige deinen Zug."}</p></div></header>
            </div>}
            {own && game.phase === "steal" && !payingPenalty && <div className="catan-steal-panel">
              <header className="catan-placement-heading"><div><h2>Wen möchtest du bestehlen?</h2><p>Wähle eine Person. Du stiehlst eine zufällige Rohstoffkarte.</p></div></header>
              <div className="catan-victim-choices" role="group" aria-label="Person zum Bestehlen auswählen">{game.victims.map((id) => {
                const player = game.players.find((entry) => entry.id === id)!;
                return <button type="button" className="catan-victim-choice" key={id} style={{ "--player-color": PLAYER_COLORS[player.color] } as React.CSSProperties} aria-label={`${player.name} zum Bestehlen auswählen`} aria-pressed={selectedVictim === id} disabled={busy} onClick={() => setVictimChoice({ id, context: victimContext })}>
                  <span className="catan-victim-avatar" aria-hidden="true"><PlayerPhoto playerId={player.id} fallback={Array.from(player.name)[0]} /></span><span className="catan-victim-copy"><strong>{player.name}</strong><small>{player.resourceCount} {player.resourceCount === 1 ? "Rohstoffkarte" : "Rohstoffkarten"}</small></span><Check className="catan-choice-check" aria-hidden="true" />
                </button>;
              })}</div>
            </div>}
            {me && game.phase === "discard" && !needsDiscard && <p className="catan-inline-hint">Andere geben Rohstoffe ab. Danach geht es weiter.</p>}
            {!canBuild && mode && mode !== "robber" && <p className="catan-inline-hint" role="status">{buildUnavailable(game, mode)}</p>}
          </div>}
          <div className="catan-island-toolbar">
            <div ref={setControlsTarget} className="catan-island-map-controls" />
            <footer className={`catan-screen-actions${mode ? " catan-placement-actions" : ""}`}>{islandActions}</footer>
            <div className="catan-tool-group">
              {me && !finished && <ReactionMenu key={game.id} game={game} me={me} local={local} reactions={reactions}
                showOthers={interactions.showOtherReactions ?? true} hidden={activeMenu !== null || scoreboardOpen} />}
              <div className="catan-island-tools">
                <Button ref={fullscreenToggleRef} type="button" variant="ghost" size="icon" className="catan-fullscreen-toggle" aria-label={expanded ? "Vollbild der Insel schließen" : "Insel im Vollbild öffnen"} title={expanded ? "Zurück zur Spielansicht (Esc)" : "Insel maximieren"} onClick={() => {
                  setScoreboardOpen(false);
                  fullscreen.toggle();
                }}>
                  {expanded ? <Minimize2 /> : <Maximize2 />}
                </Button>
                <Button variant="ghost" size="icon" className="catan-sound-toggle" aria-label={sounds.enabled ? "Soundeffekte ausschalten" : "Soundeffekte einschalten"} aria-pressed={sounds.enabled} title="Soundeffekte für Rohstoffe, Würfeln, Bauen, Handel und Spielaktionen" onClick={() => void sounds.toggle()}>{sounds.enabled ? <Volume2 /> : <VolumeX />}</Button>
              </div>
            </div>
          </div>
        </section>
      </section>
    </div>
    {me && <><div className="catan-tab-panel is-game-menu" {...panelProps("karten")}><CardsPanel onClose={() => closeMenu(true)} game={game} send={send} busy={payingPenalty ? submitting : busy} /></div>
    {activeMenu === "rohstoff" && <div className="catan-tab-panel is-game-menu" {...panelProps("rohstoff")}>
      <ResourceActions game={game} resource={resource} busy={busy || offline} onClose={() => closeMenu(true)} onTrade={startTrade} onOffer={() => selectTab("handel")} />
    </div>}
    <div className="catan-tab-panel is-game-menu" {...panelProps("bauen")}><Screen onClose={() => closeMenu(true)} title="Bauen" subtitle={chosenBuild ? BUILDING_DESCRIPTIONS[chosenBuild] : undefined} headingIcon={<Hammer />} actions={<Button className="catan-primary" disabled={busy || chosenBuild === null} onClick={(event) => { if (chosenBuild) void startBuild(chosenBuild, event.detail === 0); }}><Hammer />{chosenBuild ? BUILDING_ACTIONS[chosenBuild] : "Bauoption wählen"}</Button>}>
      <BuildChoices game={game} busy={busy || offline} selected={chosenBuild} onBuild={(kind) => setBuildChoice({ context: buildContext, kind })} onTrade={startTrade} />
    </Screen></div>
    <div className="catan-tab-panel is-game-menu" {...panelProps("handel")}><TradePanel onClose={() => closeMenu(true)} game={game} send={send} busy={busy} menuOpen={activeMenu === "handel"} shortcut={shortcut} /></div>
    {activeMenu === "cheat" && <div className="catan-tab-panel is-game-menu" {...panelProps("cheat")}>
      <CheatPanel game={game} send={send} busy={busy || offline} onClose={() => closeMenu(true)} />
    </div>}</>}
    <div className="catan-tab-panel is-game-menu" {...panelProps("uebersicht")}>
      <OverviewPanel onClose={() => closeMenu(true)} game={game} page={overviewPage} setPage={setOverviewPage}
        activity={activity.all} unreadActivity={activity.unread} unread={activity.unread.length} onRead={activity.read}
        local={local} onHide={onHide ? hideHand : undefined} onRematch={onRematch} lobbyHref={lobbyHref} busy={submitting}
        online={onlineMatch} offline={offline} serverOffsetMs={serverOffsetMs} onAbortVote={onAbortVote} />
    </div>
    <div className="catan-tab-panel is-game-menu" {...panelProps("einstellungen")}>
      <SettingsPanel designs={designs} spectatorSetting={spectatorSetting} interactions={me ? interactions : undefined} open={activeMenu === "einstellungen"} onClose={() => closeMenu(true)} onReset={resetSettings} controls={viewControls} ambient={ambient} water={water}
        mapTheme={mapTheme} defaultMapTheme={defaultMapTheme} timeOfDay={timeOfDay} defaultTimeOfDay={defaultTimeOfDay} />
    </div>
    </div>
    </div>
    {onlineMatch && <span role="status" className="sr-only">{onlineMatch.abortVotes.length > 0 && "Abstimmung über Spielabbruch läuft. Öffne die Übersicht zum Abstimmen."}</span>}
    <nav ref={menuNavRef} className="catan-nav" aria-label={expanded ? "Vollbild-Spielmenü" : "Spielmenü"}>
      <div className="catan-nav-list">
        <span className="catan-nav-highlight" aria-hidden="true" style={{ "--catan-nav-index": tabs.findIndex(({ id }) => id === tab) } as React.CSSProperties} />
        {tabs.map(({ id, label, fullLabel, Icon }) => {
          const badge = badges[id]; const unavailable = voting && ["karten", "bauen", "handel"].includes(id);
          const actionLabel = id === "insel" ? "Insel anzeigen" : id === "karten" && needsDiscard ? "Rohstoffe abgeben" : `${fullLabel ?? label} öffnen`;
          return <Button key={id} type="button" variant="ghost" disabled={unavailable} className="catan-nav-tab"
            data-state={tab === id ? "active" : "inactive"} data-catan-menu-trigger={id} data-catan-fullscreen-trigger={expanded && id !== "insel" ? id : undefined}
            aria-label={`${actionLabel}${badge ? `, ${badge.description}` : ""}`} aria-haspopup={id === "insel" ? undefined : "dialog"}
            aria-expanded={id === "insel" ? undefined : activeMenu === id} aria-pressed={id === "insel" ? tab === "insel" : undefined}
            aria-controls={id === "insel" ? undefined : `${menuId}-${id}`} onClick={() => id === "insel" ? closeMenu() : clickMenu(id)}>
            <span className="catan-nav-icon">
              <Icon />
              {badge && <span className={`catan-nav-badge ${badge.tone}`} aria-hidden="true" title={id === "karten" || id === "bauen" ? badge.description : undefined}>{badge.text}</span>}
            </span>
            <span className="catan-nav-label">{label}</span>
            {badge && <span className="sr-only">, {badge.description}</span>}
          </Button>;
        })}
      </div>
    </nav>
  </div>;
}
