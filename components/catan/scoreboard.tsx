import type { CSSProperties, Ref } from "react";
import { Route, Shield, Trophy, WalletCards } from "lucide-react";
import { PLAYER_COLORS, type CatanView, type PublicCatanPlayer } from "@/lib/catan";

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
  return <section ref={ref} id={id} className="catan-scoreboard" aria-labelledby={`${id}-title`}>
    <h2 id={`${id}-title`} className="catan-scoreboard-heading">Punktetafel</h2>
    <div className="catan-scoreboard-list">
      <table className="catan-scoreboard-table">
        <thead><tr className="catan-scoreboard-columns">
          <th scope="col">Spieler</th><th scope="col" aria-label="Rohstoffkarten">Karten</th><th scope="col">Punkte</th>
        </tr></thead>
        <tbody>{game.players.map((player, index) => {
          const own = player.id === game.me?.id;
          const onTurn = game.phase !== "finished" && index === game.currentPlayer;
          return <tr key={player.id} data-catan-scoreboard-player={player.id} style={{ "--player-color": PLAYER_COLORS[player.color] } as CSSProperties}>
            <th scope="row" className="catan-scoreboard-player">
              <span className="catan-scoreboard-identity">
                <i className="catan-player-dot" aria-hidden="true" />
                <span className="catan-scoreboard-player-name" title={player.name}>{player.name}{own && " · Du"}</span>
              </span>
              {onTurn && <span className="catan-scoreboard-turn">Am Zug</span>}
            </th>
            <td className="catan-scoreboard-hand" data-catan-scoreboard-hand="">{player.resourceCount}</td>
            <td className="catan-scoreboard-points"><span className="catan-scoreboard-score">
              <PlayerAwards game={game} playerId={player.id} />
              <strong data-catan-scoreboard-points="">{own ? ownPoints : player.points}</strong>
            </span></td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}
