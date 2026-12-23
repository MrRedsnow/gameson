import type { CSSProperties, Ref } from "react";
import { Route, Shield, Trophy, WalletCards } from "lucide-react";
import { PLAYER_COLORS, type CatanView, type PublicCatanPlayer } from "@/lib/catan";
import { ScoreCrown, ScoreCup, ScoreLaurel } from "./score-art";
import { PlayerPhoto } from "./player-photos";

const PLAYER_AWARDS = [
  { key: "longestRoad", label: "Längste Straße", Icon: Route },
  { key: "largestArmy", label: "Größte Rittermacht", Icon: Shield },
] as const;

function PlayerAwards({ game, playerId, status = false }: { game: CatanView; playerId: string; status?: boolean }) {
  return PLAYER_AWARDS.filter(({ key }) => game[key] === playerId).map(({ key, label, Icon }) => (
    <span key={key} className={status ? "catan-status-player-stat catan-player-award" : "catan-player-award"}
      role="img" aria-label={label} title={label}
      data-catan-status-player-award={status ? key : undefined} data-catan-scoreboard-award={status ? undefined : key}>
      <Icon aria-hidden="true" />
    </span>
  ));
}

export function CatanStatusPlayerStats({ game, player, points }: { game: CatanView; player: PublicCatanPlayer; points: number }) {
  return <span className="catan-status-player-stats" data-catan-status-player-stats={player.id}>
    <span className="catan-status-player-stat" data-catan-status-player-hand="" role="img" aria-label={`${player.resourceCount} Rohstoffkarten`} title="Rohstoffkarten">
      <WalletCards aria-hidden="true" /><span>{player.resourceCount}</span>
    </span>
    <span className="catan-status-player-stat" data-catan-status-player-points="" role="img" aria-label={`${points} Siegpunkte`} title="Siegpunkte">
      <Trophy aria-hidden="true" /><span>{points}</span>
    </span>
    <PlayerAwards game={game} playerId={player.id} status />
  </span>;
}

export function CatanScoreboard({ game, id, ownPoints, ref }: { game: CatanView; id: string; ownPoints: number; ref: Ref<HTMLElement> }) {
  const finished = game.phase === "finished";
  const cup = finished ? <ScoreCup /> : <Trophy className="catan-score-cup" aria-hidden="true" />;
  const standings = game.players.map((player) => ({
    player,
    points: player.id === game.me?.id ? ownPoints : player.points,
    won: finished && player.id === game.winner,
  })).sort((a, b) => Number(b.won) - Number(a.won) || b.points - a.points);

  return <section ref={ref} id={id} className={finished ? "catan-scoreboard is-finished" : "catan-scoreboard"} aria-labelledby={`${id}-title`}>
    <header className="catan-scoreboard-header">
      <h2 id={`${id}-title`} className="catan-scoreboard-heading">
        {cup}Punktetafel{finished && <ScoreCrown />}
      </h2>
      <span className="catan-scoreboard-badge">{finished ? "Partie beendet" : `Ziel ${game.targetPoints} Punkte`}</span>
    </header>
    <div className="catan-scoreboard-list">
      <table className="catan-scoreboard-table">
        <thead><tr className="catan-scoreboard-columns">
          <th scope="col">Spieler</th><th scope="col" aria-label="Rohstoffkarten">Karten</th><th scope="col">Punkte</th>
        </tr></thead>
        <tbody>{standings.map(({ player, points, won }, index) => {
          const onTurn = !finished && player.id === game.players[game.currentPlayer].id;
          const medal = finished && index < 3 ? index + 1 : undefined;
          return <tr key={player.id} data-catan-scoreboard-player={player.id} className={won ? "is-winner" : undefined} style={{ "--player-color": PLAYER_COLORS[player.color] } as CSSProperties}>
            <th scope="row" className="catan-scoreboard-player">
              <span className="catan-scoreboard-identity">
                <span className="catan-scoreboard-rank" data-medal={medal}>
                  <span className="sr-only">Platz </span>{index + 1}{!medal && "."}
                </span>
                <PlayerPhoto playerId={player.id} />
                <span className="catan-scoreboard-player-name" title={player.name}>
                  {player.name}{player.id === game.me?.id && <span className="catan-scoreboard-self"> · Du</span>}
                  <PlayerAwards game={game} playerId={player.id} />
                  {onTurn && <span className="catan-scoreboard-turn">Am Zug</span>}
                </span>
              </span>
            </th>
            <td className="catan-scoreboard-hand" data-catan-scoreboard-hand="">{player.resourceCount}<i aria-hidden="true" /></td>
            <td className="catan-scoreboard-points"><span className="catan-scoreboard-score">
              {won && <ScoreLaurel />}
              <strong data-catan-scoreboard-points="">{points}{won && ` / ${game.targetPoints}`}</strong>
              {cup}
            </span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
