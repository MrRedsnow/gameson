"use client";

import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, Bell, BookOpen, CheckCheck, ChevronRight, LockKeyhole, Route, ScrollText, Shield, Users, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GameBackLink } from "@/components/game-entry";
import { CATAN_MAP_THEMES, CATAN_MAP_THEME_LABELS, DEFAULT_CATAN_MAP_THEME, isCatanMapTheme, type CatanMapTheme } from "@/lib/catan-map-theme";
import { CATAN_TIMES_OF_DAY, CATAN_TIME_OF_DAY_HELP, CATAN_TIME_OF_DAY_LABELS, DEFAULT_CATAN_TIME_OF_DAY, isCatanTimeOfDay, type CatanTimeOfDay } from "@/lib/catan-time-of-day";
import { CATAN_MENU_PATH } from "@/lib/catan-ux";
import { COSTS, PLAYER_COLORS, PLAYER_COLOR_NAMES, RESOURCES, RESOURCE_INFO, resourceCount, victoryPoints, type CatanView } from "@/lib/catan";
import { activitySummary, type CatanActivity } from "@/lib/catan-notifications";
import { ResourceIcon } from "./board";
import { BagText, Screen } from "./play-primitives";
import { VictoryScreen } from "./victory-screen";

const RULES = [
  { title: "Karte gemeinsam auswählen", text: "Landschaften, Zahlen und Hafenplätze werden passend zur Größenstufe frei zufällig verteilt. Auch größere Rohstoffgruppen und benachbarte 6 und 8 sind möglich. Vor jeder neuen Partie akzeptiert oder lehnt jede Person die Karte ab. Erst nach allen Stimmen gilt die Mehrheit. Bei Gleichstand entscheidet die Spielleitung. Bei Ablehnung wird eine neue Karte derselben Größe ausgelost. Lokal übernimmt die zuerst eingetragene Person die Spielleitung. Abgegebene Stimmen sind verbindlich." },
  { title: "Ziel des Spiels", text: "Erreiche das gewählte Siegpunktziel im eigenen Zug. Eine Siedlung zählt 1, eine Stadt 2 Punkte. Verdeckte Siegpunktkarten zählen mit. Die längste Handelsstraße und die größte Rittermacht bringen jeweils 2 Sonderpunkte." },
  { title: "Die ersten Siedlungen", text: "Alle setzen zuerst eine Siedlung und eine angrenzende Straße. Danach geht es in umgekehrter Reihenfolge zurück. Zwischen zwei Siedlungen bleibt immer eine Kreuzung frei. Nur deine zweite Siedlung bringt sofort einen Rohstoff aus jedem angrenzenden Rohstofffeld." },
  { title: "Würfeln und Ernten", text: "Die Summe der beiden Würfel bestimmt die Felder, die Ertrag liefern. Eine angrenzende Siedlung erhält 1, eine Stadt 2 Rohstoffe. Auch außerhalb deines Zuges bekommst du Ertrag. Das Räuberfeld liefert nichts. Ist die Bank knapp, kann Ertrag ausfallen." },
  { title: "Eine 7 und der Räuber", text: "Mit mehr als 7 Rohstoffkarten gibst du die Hälfte ab, abgerundet. Entwicklungskarten zählen nicht mit. Danach versetzt die Person am Zug den Räuber auf ein anderes Feld und stiehlt einer angrenzenden Person eine zufällige Rohstoffkarte." },
  { title: "Bauen", text: "Neue Siedlungen müssen an dein Straßennetz anschließen. Eine Stadt ersetzt eine eigene Siedlung. Du hast 15 Straßen, 5 Siedlungen und 4 Städte." },
  { title: "Handeln", text: "Nach dem Würfeln darfst du in beliebiger Reihenfolge handeln und bauen. Die Person am Zug ist an jedem Angebot unter Mitspielenden beteiligt. Ihr könnt Rohstoffe tauschen, verschenken oder anfragen. Die Bank tauscht im eigenen Zug 4 gleiche Rohstoffe gegen 1 anderen. Mit einem eigenen Hafen gilt 3:1, beim passenden Rohstoffhafen 2:1." },
  { title: "Entwicklungskarten", text: "Du darfst höchstens eine Entwicklungskarte pro Zug spielen, frühestens im nächsten Zug – auch vor dem Würfeln. Siegpunktkarten zählen sofort und werden nicht ausgespielt. Die Wirkung jeder Karte steht unter „Entw.“ im Spielmenü." },
  { title: "Sonderpunkte", text: "Die längste zusammenhängende Handelsstraße bringt ab 5 Straßen 2 Punkte. Eigene Abzweigungen zählen nicht doppelt; gegnerische Siedlungen unterbrechen den Weg. Die größte Rittermacht bringt ab 3 ausgespielten Rittern 2 Punkte. Bei Gleichstand behält die bisherige Person die Sonderkarte." },
  { title: "Gute Bauplätze erkennen", text: "Unter den Ertragszahlen fallen 6 und 8 am häufigsten: jeweils bei 5 von 36 Würfelkombinationen. 5 und 9 kommen auf 4, 4 und 10 auf 3, 3 und 11 auf 2, 2 und 12 auf 1. Verschiedene Rohstoffe und Zahlen machen dich unabhängiger von einzelnen Würfen." },
];
const BUILDING_NAMES: Record<keyof typeof COSTS, string> = { road: "Straße", settlement: "Siedlung", city: "Stadt", development: "Entwicklungskarte" };
export type OverviewPage = "menu" | "scores" | "log" | "rules" | "activity";
type OverviewDestination = Exclude<OverviewPage, "menu">;

const OVERVIEW_LINKS = [
  { id: "log", title: "Spielverlauf", description: "Neueste Aktionen zuerst", Icon: ScrollText },
  { id: "activity", title: "Deine Meldungen", description: "Persönliche Erträge und Verluste", Icon: Bell },
  { id: "rules", title: "Spielregeln & Baukosten", description: "Vom Aufbau bis zu den Sonderpunkten", Icon: BookOpen },
] as const;

export function OverviewPanel({ game, page, setPage, activity, unreadActivity, unread, onRead, local, onHide, onRematch, lobbyHref, busy, turnActions, ambientEnabled = true, onAmbientChange, waterEnabled = true, onWaterChange, mapThemeOverride = null, defaultMapTheme = DEFAULT_CATAN_MAP_THEME, onMapThemeChange, timeOfDayOverride = null, defaultTimeOfDay = DEFAULT_CATAN_TIME_OF_DAY, onTimeOfDayChange, onClose }: {
  game: CatanView; page: OverviewPage; setPage: (page: OverviewPage) => void; activity: CatanActivity[]; unreadActivity?: CatanActivity[]; unread: number; onRead: () => void;
  local: boolean; onHide?: () => void; onRematch?: () => void; lobbyHref?: string; busy: boolean; turnActions?: ReactNode;
  ambientEnabled?: boolean; onAmbientChange?: (enabled: boolean) => void; waterEnabled?: boolean; onWaterChange?: (enabled: boolean) => void;
  mapThemeOverride?: CatanMapTheme | null; defaultMapTheme?: CatanMapTheme; onMapThemeChange?: (theme: CatanMapTheme | null) => void;
  timeOfDayOverride?: CatanTimeOfDay | null; defaultTimeOfDay?: CatanTimeOfDay; onTimeOfDayChange?: (time: CatanTimeOfDay | null) => void; onClose?: () => void;
}) {
  const me = game.me;
  const ambientId = useId();
  const waterId = useId();
  const mapThemeId = useId();
  const timeId = useId();
  const automaticTime = (timeOfDayOverride ?? defaultTimeOfDay) === "auto";
  const playersId = useId();
  const settingsId = useId();
  const appearanceId = useId();
  const linkId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const linkRefs = useRef<Partial<Record<OverviewDestination, HTMLButtonElement | null>>>({});
  const nextFocus = useRef<"heading" | OverviewDestination | null>(null);

  useLayoutEffect(() => {
    const target = nextFocus.current;
    nextFocus.current = null;
    if (target === "heading") {
      bodyRef.current?.scrollTo(0, 0);
      bodyRef.current?.parentElement?.scrollTo(0, 0);
      headingRef.current?.focus({ preventScroll: true });
    } else if (target) {
      linkRefs.current[target]?.focus();
    }
  }, [page]);

  const openPage = (destination: OverviewDestination) => {
    nextFocus.current = "heading";
    setPage(destination);
  };
  const finished = game.phase === "finished";
  const winner = finished && game.players.find((player) => player.id === game.winner);
  const destination = page === "menu" ? null : page;
  const back = () => {
    nextFocus.current = destination;
    setPage(winner && page !== "scores" ? "scores" : "menu");
  };
  const screenProps = { className: "catan-overview-screen", onClose, headingRef: destination ? headingRef : undefined, bodyRef };

  if (winner && page === "menu") return <VictoryScreen
    game={game} winner={winner} busy={busy} onClose={onClose} onRematch={onRematch} lobbyHref={lobbyHref}
    onScores={() => openPage("scores")} scoresRef={(button) => { linkRefs.current.scores = button; }}
  />;
  if (page === "rules") return <Screen {...screenProps} title="Spielregeln & Baukosten" headingIcon={<BookOpen />} back={back} actions={turnActions}>
    <div className="catan-rule-list">
      <details className="catan-rule-section" open><summary>Baukosten</summary><div className="catan-rule-costs">{(Object.keys(COSTS) as (keyof typeof COSTS)[]).map((kind) => <div key={kind}><strong>{BUILDING_NAMES[kind]}</strong><span className="catan-cost">{RESOURCES.filter((resource) => COSTS[kind][resource]).map((resource) => <span key={resource} title={RESOURCE_INFO[resource].label}><ResourceIcon resource={resource} />{COSTS[kind][resource]}<span className="sr-only"> {RESOURCE_INFO[resource].label}</span></span>)}</span></div>)}</div></details>
      {RULES.map((rule) => <details className="catan-rule-section" key={rule.title}><summary>{rule.title}</summary><div><p>{rule.text}</p>{rule.title === "Ziel des Spiels" && <p>Euer Ziel: {game.targetPoints} Punkte.</p>}</div></details>)}
    </div>
  </Screen>;
  if (page === "log") return <Screen {...screenProps} title="Spielverlauf" headingIcon={<ScrollText />} back={back} actions={turnActions}>
    {game.log.length > 0 ? <ol className="catan-overview-log" aria-label="Neueste Aktionen zuerst">
      {[...game.log].reverse().map((entry) => <li className="catan-log-entry" key={entry.id}>{entry.text}</li>)}
    </ol> : <p className="catan-inline-hint">Noch keine Einträge im Spielverlauf.</p>}
  </Screen>;
  if (page === "activity") {
    const entries = [...activity].reverse(); const unreadIds = new Set((unreadActivity ?? entries.slice(0, unread)).map((entry) => entry.id));
    const markAllRead = () => {
      headingRef.current?.focus({ preventScroll: true });
      onRead();
    };
    return <Screen {...screenProps} title="Deine Meldungen" headingIcon={<Bell />} back={back} actions={turnActions} headingAction={unread > 0 ? <Button variant="outline" size="icon" aria-label="Alle Meldungen als gelesen markieren" title="Alle als gelesen markieren" onClick={markAllRead}><CheckCheck /></Button> : undefined}>
      {entries.length ? <div className="catan-activity-list">{entries.map((entry) => <details className={`catan-activity-item${unreadIds.has(entry.id) ? " is-unread" : ""}`} key={entry.id}>
        <summary><span><strong>{entry.title}</strong><small>{activitySummary(entry)}</small></span>{unreadIds.has(entry.id) && <span className="catan-activity-unread">Neu</span>}</summary>
        <div><p>{entry.message}</p>{resourceCount(entry.losses) > 0 && <p className="is-loss"><strong>Abgegeben:</strong> <BagText bag={entry.losses} /></p>}{resourceCount(entry.gains) > 0 && <p className="is-gain"><strong>Erhalten:</strong> <BagText bag={entry.gains} /></p>}</div>
      </details>)}</div> : <p>Noch keine Meldungen.</p>}
    </Screen>;
  }
  const turnPlayerId = !finished && game.phase !== "map_vote" ? game.players[game.currentPlayer]?.id : undefined;
  const hideLabel = game.phase === "map_vote" ? "Gerät weitergeben" : "Handkarten verdecken";
  return <Screen {...screenProps} title={finished ? "Endstand" : "Übersicht"} headingIcon={<Users />} back={winner ? back : undefined} actions={turnActions}>
    <section className="catan-overview-section" aria-labelledby={playersId}>
    <div className="catan-overview-players-heading"><h3 id={playersId}>Spieler</h3><span>{game.targetPoints} Siegpunkte zum Sieg</span></div>
    <div className="catan-score-list">{game.players.map((p) => <details className="catan-player-card" key={p.id} data-current-turn={p.id === turnPlayerId ? "true" : undefined} style={{ "--player-color": PLAYER_COLORS[p.color] } as CSSProperties}>
      <summary><i className="catan-player-dot" aria-hidden="true" /><strong>{p.name}{p.id === me?.id ? " (du)" : ""}<span className={local ? "sr-only" : "catan-player-color-name"}> · {PLAYER_COLOR_NAMES[p.color]}</span>{p.id === turnPlayerId && <span className="catan-overview-current-turn">{p.id === me?.id ? "Du bist dran" : "Am Zug"}</span>}</strong><b className="catan-player-points">{p.id === me?.id ? victoryPoints(game, me) : p.points} / {game.targetPoints}</b>
        <span className="catan-player-stats">
          <span className="catan-player-stat" data-catan-stat="resources" title="Rohstoffkarten"><WalletCards aria-hidden="true" /><span data-catan-stat-value>{p.resourceCount}</span><span className="sr-only"> Rohstoffkarten</span></span>
          <span className="catan-player-stat" data-catan-stat="knights" title="Ausgespielte Ritter"><Shield aria-hidden="true" /><span data-catan-stat-value>{p.knights}</span><span className="sr-only"> ausgespielte Ritter</span></span>
          <span className="catan-player-stat" data-catan-stat="road" title="Längste Straße"><Route aria-hidden="true" /><span data-catan-stat-value>{p.roadLength}</span><span className="sr-only"> Straßen in der längsten Straße</span></span>
        </span>
      </summary>
      <div><p>{p.developmentCount} Entwicklungskarten</p>
        {finished && p.robberMoves !== undefined && p.timesRobbed !== undefined && <p>Räuber versetzt: {p.robberMoves}× · Bestohlen: {p.timesRobbed}×</p>}
        {(game.longestRoad === p.id || game.largestArmy === p.id) && <p>{game.longestRoad === p.id ? "Längste Straße: +2 Punkte. " : ""}{game.largestArmy === p.id ? "Größte Rittermacht: +2 Punkte." : ""}</p>}
        <p>Vorrat: {15 - p.pieces.road} Straßen · {5 - p.pieces.settlement} Siedlungen · {4 - p.pieces.city} Städte</p></div>
    </details>)}</div>
    </section>
    <section className="catan-overview-section catan-overview-settings" aria-labelledby={settingsId}>
    <h3 id={settingsId}>Verlauf und Einstellungen</h3>
    <div className="catan-overview-links">{OVERVIEW_LINKS.filter(({ id }) => me || id !== "activity").map(({ id, title, description, Icon }) => <button
      type="button" className="catan-overview-link" key={id} ref={(element) => { linkRefs.current[id] = element; }}
      aria-labelledby={`${linkId}-${id}`} aria-describedby={`${linkId}-${id}-description`} onClick={() => openPage(id)}
    >
      <Icon aria-hidden="true" />
      <span className="catan-overview-link-copy">
        <strong id={`${linkId}-${id}`}>{title}</strong>
        <small id={`${linkId}-${id}-description`}>{description}{id === "activity" && unread > 0 && <b> · {unread} neu</b>}</small>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>)}</div>
    {(onAmbientChange || onWaterChange || onMapThemeChange || onTimeOfDayChange) && <div className="catan-animation-preferences" role="group" aria-labelledby={appearanceId}>
      <h4 id={appearanceId}>Darstellung</h4>
      <p className="catan-inline-hint">Deine Auswahl bleibt auf diesem Gerät gespeichert. {onTimeOfDayChange ? "Tageszeit und Animationen" : "Animationen"} gelten nur für 3D.</p>
      {(onMapThemeChange || onTimeOfDayChange) && <div className="catan-appearance-pickers">
        {onMapThemeChange && <label htmlFor={mapThemeId} className="catan-ambient-preference catan-map-theme-preference">
          <span><strong id={`${mapThemeId}-label`}>Kartendesign</strong><small id={`${mapThemeId}-description`}>Vorgabe ist {CATAN_MAP_THEME_LABELS[defaultMapTheme]}</small></span>
          <select id={mapThemeId} aria-labelledby={`${mapThemeId}-label`} aria-describedby={`${mapThemeId}-description`} value={mapThemeOverride ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onMapThemeChange(isCatanMapTheme(value) ? value : null);
          }}>
            <option value="">Vorgabe übernehmen</option>
            {CATAN_MAP_THEMES.map((theme) => <option key={theme} value={theme}>{CATAN_MAP_THEME_LABELS[theme]}</option>)}
          </select>
        </label>}
        {onTimeOfDayChange && <label htmlFor={timeId} className="catan-ambient-preference catan-time-of-day-preference">
          <span><strong id={`${timeId}-label`}>Tageszeit in 3D</strong><small id={`${timeId}-description`}>Vorgabe ist „{CATAN_TIME_OF_DAY_LABELS[defaultTimeOfDay]}“</small></span>
          <select id={timeId} aria-labelledby={`${timeId}-label`} aria-describedby={automaticTime ? `${timeId}-description ${timeId}-help` : `${timeId}-description`} value={timeOfDayOverride ?? ""} onChange={(event) => {
            const value = event.currentTarget.value;
            onTimeOfDayChange(isCatanTimeOfDay(value) ? value : null);
          }}>
            <option value="">Vorgabe übernehmen</option>
            {CATAN_TIMES_OF_DAY.map((time) => <option key={time} value={time}>{CATAN_TIME_OF_DAY_LABELS[time]}</option>)}
          </select>
        </label>}
      </div>}
      {onTimeOfDayChange && automaticTime && <p id={`${timeId}-help`} className="catan-inline-hint">{CATAN_TIME_OF_DAY_HELP}</p>}
      {onAmbientChange && <label htmlFor={ambientId} className="catan-ambient-preference"><span><strong>Lebendige Insel</strong><small>Tiere, Boote und kleine Bewegungen</small></span><input id={ambientId} type="checkbox" aria-label="Lebendige Insel" checked={ambientEnabled} onChange={(event) => onAmbientChange(event.target.checked)} /></label>}
      {onWaterChange && <label htmlFor={waterId} className="catan-ambient-preference"><span><strong>Bewegtes Wasser</strong><small>Wellen und Wasserbewegung</small></span><input id={waterId} type="checkbox" aria-label="Bewegtes Wasser" checked={waterEnabled} onChange={(event) => onWaterChange(event.target.checked)} /></label>}
    </div>}
    <div className="catan-overview-exit">{local && onHide && !finished && <Button type="button" variant="outline" className="catan-hide-button" data-catan-sound="cancel" aria-label={hideLabel} onClick={onHide}><LockKeyhole />{hideLabel}</Button>}{lobbyHref ? <a className="game-back-link" href={lobbyHref}><ArrowLeft aria-hidden="true" />Zur Lobbyübersicht</a> : <GameBackLink href={CATAN_MENU_PATH} />}</div>
    </section>
  </Screen>;
}
