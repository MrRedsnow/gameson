"use client";

import { useId, type CSSProperties, type Ref } from "react";
import { ArrowLeft, ChartColumn, ChevronRight, Route, Shield, Users, VenetianMask, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GameBackLink } from "@/components/game-entry";
import { PLAYER_COLORS, type CatanView, type PublicCatanPlayer } from "@/lib/catan";
import { CATAN_MENU_PATH } from "@/lib/catan-ux";
import { Screen } from "./play-primitives";
import { PlayerPhoto } from "./player-photos";

function VictoryCup() {
  const gold = useId();
  return <svg className="catan-victory-cup" viewBox="0 0 160 72" aria-hidden="true">
    <defs>
      <linearGradient id={gold}>
        <stop stopColor="#bf7c2d" /><stop offset=".23" stopColor="#ffe8a0" /><stop offset=".48" stopColor="#e9ac45" />
        <stop offset=".78" stopColor="#fff1b1" /><stop offset="1" stopColor="#d79239" />
      </linearGradient>
    </defs>
    {[false, true].map((mirror) => <g key={String(mirror)} transform={mirror ? "translate(160 0) scale(-1 1)" : undefined}>
      <path d="M66 58Q33 49 32 17" fill="none" stroke="#e9be68" strokeWidth="1.5" />
      <path fill="#edc77c" d="M33 27Q25 21 32 8Q39 18 33 27M37 37Q25 36 20 24Q33 25 37 37M46 48Q31 49 26 39Q38 38 46 48M61 57Q45 62 37 53Q48 48 61 57M36 35Q33 25 43 20Q44 28 36 35M45 46Q37 35 46 31Q50 37 45 46M57 55Q46 48 52 41Q59 46 57 55" />
      <path d="M62 15H51Q51 33 70 35" fill="none" stroke="#f9ce70" strokeWidth="4" strokeLinejoin="round" />
      <path d="M13 10l1.5 5.5L20 17l-5.5 1.5L13 24l-1.5-5.5L6 17l5.5-1.5Z" fill="#fff0b0" />
    </g>)}
    <path d="M59 10H101Q100 36 86 41Q81 52 92 55V59H68V55Q79 52 74 41Q60 36 59 10Z" fill={`url(#${gold})`} />
    <path d="M59 10H101M67 60H93" stroke="#ffe59a" strokeWidth="4" strokeLinecap="round" />
    <path d="M80 17l8 5v9l-8 5-8-5v-9Z" fill="#794416" opacity=".8" />
    <path d="M80 20l1.8 4.7 5 .3-4 3.2 1.3 4.8-4.1-2.7-4.1 2.7 1.3-4.8-4-3.2 5-.3Z" fill="#ffe696" />
  </svg>;
}

function Highlights({ players }: { players: PublicCatanPlayer[] }) {
  const tracked = players.every((player) => player.robberMoves !== undefined && player.timesRobbed !== undefined);
  const robberStats = [
    { key: "robberMoves", label: "Räuber am häufigsten versetzt", Icon: VenetianMask },
    { key: "timesRobbed", label: "Am häufigsten bestohlen", Icon: WalletCards },
  ] as const;
  const stats = [
    ...(tracked ? robberStats : [{ key: "knights", label: "Meiste Ritter ausgespielt", Icon: Shield }] as const),
    { key: "roadLength", label: "Längste Straße", Icon: Route },
  ] as const;
  return <dl className="catan-victory-stats" aria-label="Statistiken der Partie">
    {stats.map(({ key, label, Icon }) => {
      const count = Math.max(...players.map((player) => player[key] ?? 0));
      const leaders = count ? players.filter((player) => player[key] === count) : [];
      return <div key={key}>
        <dt><Icon aria-hidden="true" />{label}</dt>
        <dd>
          <strong>{leaders.length ? leaders.map((player) => <span key={player.id}>
            <PlayerPhoto playerId={player.id} style={{ "--player-color": PLAYER_COLORS[player.color] } as CSSProperties} />
            {player.name}
          </span>) : "Niemand"}</strong>
          <span className="catan-victory-count">{leaders.length > 1 && <small>je </small>}{count}{key === "roadLength" ? <span className="sr-only"> Straßenabschnitte</span> : "×"}</span>
        </dd>
      </div>;
    })}
  </dl>;
}

export function VictoryScreen({ game, winner, onClose, onScores, scoresRef, onStatistics, statisticsRef, busy, onRematch, lobbyHref }: {
  game: CatanView; winner: PublicCatanPlayer; onClose?: () => void; onScores: () => void;
  onStatistics: () => void; statisticsRef: Ref<HTMLButtonElement>;
  scoresRef: Ref<HTMLButtonElement>; busy: boolean; onRematch?: () => void; lobbyHref?: string;
}) {
  return <Screen className="catan-victory-screen" title={`${winner.name} gewinnt!`} headingIcon={<VictoryCup />}
    subtitle={`${winner.points} Siegpunkte · ${game.turn} ${game.turn === 1 ? "Zug" : "Züge"}`} onClose={onClose}
    actions={onRematch && <Button className="catan-primary" disabled={busy} onClick={onRematch}>Neue Partie vorbereiten</Button>}>
    {game.statistics && <button className="catan-victory-scores catan-victory-report" type="button" ref={statisticsRef} onClick={onStatistics}>
      <ChartColumn aria-hidden="true" />Statistiken &amp; Auszeichnungen<ChevronRight aria-hidden="true" />
    </button>}
    <Highlights players={game.players} />
    <button className="catan-victory-scores" type="button" ref={scoresRef} onClick={onScores}>
      <Users aria-hidden="true" />Punktestand &amp; Spielverlauf<ChevronRight aria-hidden="true" />
    </button>
    <div className="catan-overview-exit">
      {lobbyHref ? <a className="game-back-link" href={lobbyHref}><ArrowLeft aria-hidden="true" />Zur Lobbyübersicht</a> : <GameBackLink href={CATAN_MENU_PATH} />}
    </div>
  </Screen>;
}
