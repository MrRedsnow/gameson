"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { Anchor, ChartColumn, ChevronDown, ChevronLeft, ChevronRight, Handshake, Medal, PackageOpen, TrendingUp, Wheat } from "lucide-react";
import {
  PLAYER_COLORS, RESOURCE_INFO, RESOURCES, catanStatisticsAtTurn, resourceCount,
  type CatanStatisticsView, type CatanView, type PublicCatanPlayer,
} from "@/lib/catan";
import { ResourceIcon } from "./resource-icon";
import { DiceDistribution, ScoreHistory } from "./statistics-charts";
import { PlayerPhoto } from "./player-photos";

type Props = { game: CatanView; stats: CatanStatisticsView };

function PlayerName({ player }: { player: PublicCatanPlayer }) {
  return <span className="catan-stat-name">
    <PlayerPhoto playerId={player.id} style={{ "--player-color": PLAYER_COLORS[player.color] } as CSSProperties} />
    {player.name}
  </span>;
}

function averageTime(ms: number, turns: number) {
  if (!turns) return "–";
  const seconds = Math.round(ms / turns / 1000);
  if (ms > 0 && seconds === 0) return "<1 s";
  if (seconds < 60) return seconds + " s";
  const part = (n: number) => String(n).padStart(2, "0");
  if (seconds < 3600) return Math.floor(seconds / 60) + ":" + part(seconds % 60) + " min";
  return Math.floor(seconds / 3600) + ":" + part(Math.floor(seconds / 60) % 60) + ":" + part(seconds % 60) + " h";
}

function ResourcesReport({ game, stats }: Props) {
  const [selected, setSelected] = useState("");
  const players = selected ? stats.players.filter(player => player.id === selected) : stats.players;
  const hiddenLosses = players.some(player => player.lost === null);
  const measures = ["produced", "lost", "blocked"] as const;
  const labels = { produced: "Ertrag", lost: "Verlust", blocked: "Blockiert" };
  return <section className="catan-report">
    <header>
      <h3>Rohstoffe</h3>
      <span className="catan-lobby-select-control">
        <select aria-label="Rohstoffbilanz für" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">Alle zusammen</option>
          {game.players.map(player => <option key={player.id} value={player.id}>{player.name}</option>)}
        </select>
        <ChevronDown aria-hidden="true" />
      </span>
    </header>
    <table className="catan-stat-table catan-stat-resources">
      <caption className="sr-only">Rohstoffbilanz für {game.players.find(p => p.id === selected)?.name ?? "alle zusammen"}</caption>
      <thead><tr><th scope="col">Rohstoff</th>{measures.map(key => <th key={key} scope="col">{labels[key]}</th>)}</tr></thead>
      <tbody>{RESOURCES.map(resource => <tr key={resource}>
        <th scope="row"><span><ResourceIcon resource={resource} />{RESOURCE_INFO[resource].label}</span></th>
        {measures.map(key => <td key={key} data-label={labels[key]}>
          {key === "lost" && hiddenLosses ? "–" : players.reduce((sum, player) => sum + (player[key]?.[resource] ?? 0), 0)}
        </td>)}
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">Gesamt</th>{measures.map(key => <td key={key} data-label={labels[key]}>
        {players.reduce((sum, player) => {
          const cards = player[key];
          return sum + (cards ? resourceCount(cards) : player.lostTotal ?? 0);
        }, 0)}
      </td>)}</tr></tfoot>
    </table>
    {hiddenLosses && <p>„–“ bedeutet, dass die Verluste anderer bis zum Spielende nur als Summe sichtbar sind.</p>}
    <p>Der Ertrag umfasst alle beim Würfeln erhaltenen Karten. Verluste entstehen durch Abwerfen, Diebstahl, Monopol und Mogelstrafen.</p>
    <p>„Blockiert“ zeigt den möglichen Ertrag am Räuberfeld vor Prüfung des Bankbestands. Eine Siedlung zählt einfach, eine Stadt doppelt.</p>
  </section>;
}

function TradeReport({ game, stats }: Props) {
  const sum = (key: "playerTrades" | "bankTrades" | "turnMs" | "turns") =>
    stats.players.reduce((total, player) => total + player[key], 0);
  const trades = sum("playerTrades") / 2;
  const bank = sum("bankTrades");
  return <section className="catan-report">
    <header><h3>Handel &amp; Zugdauer</h3></header>
    <table className="catan-stat-table catan-stat-trades">
      <caption className="sr-only">Abgeschlossene Tauschgeschäfte und durchschnittliche Zugdauer</caption>
      <thead><tr><th scope="col">Person</th><th scope="col">Direkt</th><th scope="col">Bank</th><th scope="col">Ø Zug</th></tr></thead>
      <tbody>{stats.players.map((row, i) => <tr key={row.id}>
        <th scope="row"><PlayerName player={game.players[i]} /><small>{row.turns} {row.turns === 1 ? "Zug" : "Züge"}</small></th>
        <td data-label="Direkt">{row.playerTrades}</td>
        <td data-label="Bank">{row.bankTrades}</td>
        <td data-label="Ø Zug">{averageTime(row.turnMs, row.turns)}</td>
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">Alle</th>
        <td data-label="Direkt">{trades}</td><td data-label="Bank">{bank}</td>
        <td data-label="Ø Zug">{averageTime(sum("turnMs"), sum("turns"))}</td>
      </tr></tfoot>
    </table>
    <p>{trades + bank === 1 ? "Ein erfolgreicher Tausch." : (trades + bank) + " erfolgreiche Tauschgeschäfte."} Direkthandel zählt für beide Beteiligten und insgesamt einmal. Bankgeschäfte schließen Häfen ein. Geschenke zählen nicht als Handel.</p>
    <p>Für die Zugdauer zählen nur abgeschlossene Züge, einschließlich Übergaben, Wartezeiten und Pausen. „–“ bedeutet, dass noch kein Zug abgeschlossen wurde.</p>
  </section>;
}

function Awards({ game, stats, provisional }: Props & { provisional: boolean }) {
  const gains = stats.players.map((_, i) => stats.points.reduce((best, point, index) =>
    index ? Math.max(best, point.scores[i] - stats.points[index - 1].scores[i]) : best, 0));
  const awards = [
    { title: "Größte Ernte", Icon: Wheat, scores: stats.players.map(p => resourceCount(p.produced)), unit: ["Rohstoffkarte", "Rohstoffkarten"] },
    { title: "Meiste direkte Tauschgeschäfte", Icon: Handshake, scores: stats.players.map(p => p.playerTrades), unit: ["Abschluss", "Abschlüsse"] },
    { title: "Meiste Geschäfte mit Bank und Häfen", Icon: Anchor, scores: stats.players.map(p => p.bankTrades), unit: ["Abschluss", "Abschlüsse"] },
    { title: "Größter Punktezuwachs in einem Zug", Icon: TrendingUp, scores: gains, unit: ["Siegpunkt", "Siegpunkte"] },
  ];
  return <section className="catan-honors">
    <h3>{provisional ? "Vorläufige Auszeichnungen" : "Auszeichnungen"}</h3>
    {awards.map(({ title, Icon, scores, unit }) => {
      const best = Math.max(...scores);
      if (!best) return null;
      const leaders = game.players.filter((_, i) => scores[i] === best);
      return <article key={title}>
        <span className="catan-honor-icon"><Icon aria-hidden="true" /></span>
        <div><h4>{title}</h4>
          <strong>{leaders.map(player => <PlayerName key={player.id} player={player} />)}</strong>
          <p>{leaders.length > 1 && "Je "}{best} {unit[best === 1 ? 0 : 1]}</p>
        </div>
      </article>;
    })}
    {awards.every(award => award.scores.every(value => !value)) && <p>{provisional ? "Noch keine Auszeichnungen." : "In dieser Partie gab es keine Auszeichnungen."}</p>}
    {game.phase !== "finished" && <p>Bis zum Spielende zählen nur öffentliche Siegpunkte.</p>}
  </section>;
}

const sections = [
  { id: "history", title: "Verlauf", Icon: ChartColumn },
  { id: "balance", title: "Bilanz", Icon: PackageOpen },
  { id: "awards", title: "Ehrungen", Icon: Medal },
] as const;

function StatisticsTimeline({ game, turn, onChange }: { game: CatanView; turn: number; onChange: (turn: number) => void }) {
  const live = game.phase !== "finished";
  const latest = turn === game.turn;
  const label = turn ? `Zug ${turn} von ${game.turn}` : "Gründung";
  return <div className="catan-stat-timeline" role="group" aria-label="Stand der Auswertung">
    <strong>{label}</strong>
    <div className="catan-stat-seek">
      <button type="button" aria-label="Vorheriger Zug" disabled={!turn} onClick={() => onChange(turn - 1)}>
        <ChevronLeft aria-hidden="true" />
      </button>
      <input type="range" min={0} max={game.turn} value={turn} disabled={!game.turn}
        aria-label="Zug auswählen" aria-valuetext={label} onChange={event => onChange(event.target.valueAsNumber)} />
      <button type="button" aria-label="Nächster Zug" disabled={latest} onClick={() => onChange(turn + 1)}>
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
    <button className="catan-stat-latest" type="button" data-live={live} disabled={latest} onClick={() => onChange(game.turn)}>
      {live ? "Live" : "Zum Ende"}
    </button>
  </div>;
}

export function GameStatistics({ game, stats }: Props) {
  const [section, setSection] = useState<typeof sections[number]["id"]>("history");
  // A null cursor follows live turns. Scrubbing back pins the chosen turn across sections.
  const [cursor, setCursor] = useState<number | null>(null);
  const turn = Math.min(cursor ?? game.turn, game.turn);
  const chooseTurn = (next: number) => setCursor(next >= game.turn ? null : next);
  const rewind = Boolean(stats.history) && turn < game.turn;
  const snapshot = useMemo(() => rewind ? catanStatisticsAtTurn(stats, turn) : stats, [rewind, stats, turn]);
  return <div className="catan-statistics">
    <div className="catan-stat-sections" role="group" aria-label="Bereich der Auswertung">
      {sections.map(({ id, title, Icon }) => <button key={id} type="button" aria-pressed={section === id} onClick={() => setSection(id)}>
        <Icon aria-hidden="true" />{title}
      </button>)}
    </div>
    {stats.history && <StatisticsTimeline game={game} turn={turn} onChange={chooseTurn} />}
    {section === "history" && <>
      <DiceDistribution game={game} stats={snapshot} />
      <ScoreHistory game={game} stats={stats} turn={turn} onChange={chooseTurn} />
    </>}
    {section === "balance" && <div className="catan-stat-balance"><ResourcesReport game={game} stats={snapshot} /><TradeReport game={game} stats={snapshot} /></div>}
    {section === "awards" && <Awards game={game} stats={snapshot} provisional={game.phase !== "finished" || rewind} />}
  </div>;
}
