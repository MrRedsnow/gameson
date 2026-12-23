"use client";

import { useId, useMemo, useState, type CSSProperties, type PointerEvent } from "react";
import { PLAYER_COLORS, type CatanStatisticsView, type CatanView } from "@/lib/catan";

type ChartProps = { game: CatanView; stats: CatanStatisticsView };
type ScoreProps = ChartProps & { turn: number; onChange: (turn: number) => void };

function rolls(count: number) {
  return count === 1 ? "1 Wurf" : `${count} Würfe`;
}

export function DiceDistribution({ stats }: ChartProps) {
  const heading = useId();
  const total = stats.dice.reduce((sum, count) => sum + count, 0);
  const peak = Math.max(...stats.dice);
  return (
    <section className="catan-stat-chart catan-dice-distribution" aria-labelledby={heading}>
      <div className="catan-stat-chart-title">
        <h3 id={heading}>Würfelverteilung</h3>
        <span>{rolls(total)}</span>
      </div>
      <ol start={2} aria-label="Würfe je Augensumme">
        {stats.dice.map((count, i) => {
          const sum = i + 2;
          const share = total ? `, ${Math.round(100 * count / total)} %` : "";
          const label = `Summe ${sum}, ${rolls(count)}${share}`;
          return (
            <li key={sum} data-dice-sum={sum} data-peak={peak > 0 && count === peak} title={label}>
              <span className="sr-only">{label}</span>
              <span aria-hidden="true" className="catan-dice-bar">
                <span>{count}</span>
                <i style={{ "--bar-size": `${peak ? count / peak * 100 : 0}%` } as CSSProperties} />
              </span>
              <b aria-hidden="true">{sum}</b>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// SVG coordinates use turns and points. Hold each score until it changes.
function scorePaths(points: CatanStatisticsView["points"], end: number, ceiling: number) {
  const lines = points[0].scores.map(score => `M0 ${ceiling - score}`);
  const ties = new Map<string, { players: number[]; path: string }>();
  for (const [index, { turn, scores }] of points.entries()) {
    const groups = new Map<number, number[]>();
    scores.forEach((score, player) => {
      if (index && points[index - 1].scores[player] !== score) lines[player] += `H${turn}V${ceiling - score}`;
      if (!groups.has(score)) groups.set(score, []);
      groups.get(score)!.push(player);
    });
    // Alternate colors along shared plateaus, including fully identical histories.
    const next = points[index + 1]?.turn ?? end;
    for (const [score, players] of groups) {
      if (players.length < 2 || next === turn) continue;
      const key = players.join(",");
      const tie = ties.get(key) ?? { players, path: "" };
      tie.path += `M${turn} ${ceiling - score}H${next}`;
      ties.set(key, tie);
    }
  }
  return { lines: lines.map(path => `${path}H${end}`), ties: Array.from(ties.values()) };
}

function turnLabel(turn: number) {
  return turn ? `Zug ${turn}` : "Gründung";
}

function ScorePlot({ game, stats, turn, onChange }: ScoreProps) {
  const [selected, setSelected] = useState<number | null>(null);
  const live = game.phase !== "finished";
  const end = Math.max(1, game.turn);
  const { points } = stats;
  const ceiling = points.reduce((top, frame) => Math.max(top, ...frame.scores), game.targetPoints);
  const { lines, ties } = useMemo(() => scorePaths(points, end, ceiling), [points, end, ceiling]);
  const scores = (points.findLast(frame => frame.turn <= turn) ?? points[0]).scores;
  // Lift navy just for the dark plot background.
  const colors = game.players.map(p => p.color === 6 ? "#a3afe9" : PLAYER_COLORS[p.color]);
  const summary = game.players.map((p, i) => `${p.name} ${scores[i]}`).join(", ");

  function chooseTurn(event: PointerEvent<SVGSVGElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const value = Math.round(game.turn * (event.clientX - left) / width);
    onChange(Math.max(0, Math.min(value, game.turn)));
  }

  return (
    <>
      <div className="catan-score-plot">
        {Array.from({ length: 5 }, (_, i) => {
          const value = Math.round(i * ceiling / 4);
          return (
            <span className="catan-score-grid" key={value} aria-hidden="true" style={{ bottom: `${100 * value / ceiling}%` }}>
              <span>{value}</span>
            </span>
          );
        })}
        <svg viewBox={`0 0 ${end} ${ceiling}`} preserveAspectRatio="none" role="img"
          aria-label={`Siegpunkte von der Gründung bis Zug ${game.turn}. ${turnLabel(turn)}, ${summary}.`}
          onPointerDown={chooseTurn} onPointerMove={event => { if (event.buttons === 1) chooseTurn(event); }}>
          <g fill="none" strokeWidth="2.5" opacity={selected === null ? 1 : .22}>
            {lines.map((path, i) => (
              <path key={i} d={path} stroke={colors[i]} vectorEffect="non-scaling-stroke" />
            ))}
            {selected === null && ties.map(({ players, path }) => players.map((player, rank) => (
              <path key={player} d={path} stroke={colors[player]} vectorEffect="non-scaling-stroke"
                strokeDasharray={`6 ${6 * (players.length - 1)}`} strokeDashoffset={-6 * rank} />
            )))}
          </g>
          {selected !== null && (
            <path d={lines[selected]} stroke={colors[selected]} fill="none" strokeWidth="3.5" vectorEffect="non-scaling-stroke" />
          )}
          <path d={`M${turn} 0V${ceiling}`} stroke="#ffe1a0" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
        </svg>
        {scores.map((score, i) => (selected === null || selected === i) && (
          <span key={i} className="catan-score-dot" aria-hidden="true"
            style={{ left: `${turn / end * 100}%`, bottom: `${score / ceiling * 100}%`, backgroundColor: colors[i] }} />
        ))}
      </div>
      {!stats.history && <input type="range" min={0} max={game.turn} value={turn} disabled={!game.turn}
        aria-label="Zug auswählen" aria-valuetext={`${turnLabel(turn)}, ${summary}`}
        onChange={event => onChange(event.target.valueAsNumber)} />}
      <div className="catan-score-axis" aria-hidden="true">
        <span>Start</span><strong>{turnLabel(turn)}</strong><span>{live ? "Aktuell" : "Ende"} · {game.turn}</span>
      </div>
      <div className="catan-score-legend">
        <div className="catan-score-players" role="group" aria-label="Linie hervorheben">
          {game.players.map((player, i) => (
            <button type="button" key={player.id} aria-pressed={selected === i}
              onClick={() => setSelected(selected === i ? null : i)}>
              <i aria-hidden="true" style={{ backgroundColor: colors[i] }} />
              <span>{player.name}</span>
              <strong>{scores[i]}<span className="sr-only"> {scores[i] === 1 ? "Siegpunkt" : "Siegpunkte"}</span></strong>
            </button>
          ))}
        </div>
        <p>{ties.length > 0 && "Mehrfarbige Linien zeigen Gleichstände. "}Wähle einen Namen, um die Linie hervorzuheben.{" "}
          {live ? "Bis zum Spielende zeigt die Grafik nur öffentliche Siegpunkte." : "Verdeckte Siegpunktkarten sind eingerechnet."}
        </p>
        {!stats.history && <p>In dieser Partie lässt sich nur der Siegpunktverlauf zurückspulen. Alle anderen Werte zeigen den letzten Stand.</p>}
      </div>
    </>
  );
}

export function ScoreHistory({ game, stats, turn, onChange }: ScoreProps) {
  const heading = useId();
  return (
    <section className="catan-stat-chart catan-score-history" aria-labelledby={heading}>
      <div className="catan-stat-chart-title">
        <h3 id={heading}>Siegpunktverlauf</h3>
        <span>Ziel {game.targetPoints}</span>
      </div>
      {stats.points.length
        ? <ScorePlot key={game.id} game={game} stats={stats} turn={turn} onChange={onChange} />
        : <p>Der Verlauf beginnt nach der Gründung.</p>}
    </section>
  );
}
