import { memo } from "react";
import type { CatanView } from "@/lib/catan";
import type { CatanBuildingStyle } from "@/lib/catan-rewards";

function Awning() {
  return <>
    <path d="M-7 0H7L10 5V7H-10V5Z" fill="#fff1cd" stroke="#512d16" strokeWidth=".8" />
    <path d="M-6 .4H-3L-4 7H-8ZM-1.6 .4H1.6L2 7H-2ZM3 .4H6L8 7H4Z" fill="#c13e26" />
    <path d="M-10 5H10V7H-10Z" fill="#571b1138" />
  </>;
}

function ClassicSquare({ level }: { level: number }) {
  return <>
    <g transform="translate(-14 1) scale(.63)">
      <path d="M-8 4H8V15H-8Z" fill="#754027" stroke="#4e2f17"/>
      <path d="M-9 10H9V14H-9Z" fill="#d58a45"/>
      <Awning />
    </g>
    {level >= 2 && <g stroke="#6b391c" strokeWidth=".9">
      <path d="M12 5h8v6h-8ZM17 2h5v5h-5Z" fill="#cb8540" />
      <path d="m13 6 6 4m-6 0 6-4" stroke="#ffe195" />
      <circle cx="10" cy="8" r="2.6" fill="#ba4e26" />
    </g>}
    {level >= 3 && <g transform="translate(0 -14)">
      <path d="M-22 0Q-5 10 14 0" fill="none" stroke="#4e2916" strokeWidth="1" />
      <path d="M-20 1l5 2-4 5ZM-4 5l5-.4-2 6Z" fill="#ffca41" />
      <path d="M-12 4l5 1-3 5ZM4 4l5-2-1 6Z" fill="#ee5432" />
      <g className="catan-town-lights" fill="#fffacc">
        <circle cx="-14" cy="3" r="1.1"/><circle cx="-6" cy="5" r="1.1"/><circle cx="2" cy="4" r="1.1"/><circle cx="10" cy="2" r="1.1"/>
      </g>
    </g>}
  </>;
}

function Square({ level, offset, classic }: { level: number; offset: number; classic: boolean }) {
  return <g data-city-level={level}>
    {classic && <ClassicSquare level={level} />}
    {["#ea9d3e", "#36a996", "#e86340"].slice(0,level).map((fill, i) =>
      <g key={fill} transform={`translate(${i * 3 - 4} ${11 + i * 1.8})`}>
        <g className="catan-town-walker" style={{ animationDelay: -(offset % 5 + i * 2.3) + "s" }}>
          <ellipse rx="2.6" ry=".9" fill="#2f28178a" />
          <path d="M-1.6-1 0-5 1.6-1Z" fill={fill} stroke="#3b2414" strokeWidth=".75" />
          <circle cy="-5" r="1.25" fill="#ffdaa3" stroke="#532f19" strokeWidth=".7" />
        </g>
      </g>)}
  </g>;
}

export const TownLife = memo(function TownLife({ game, style, active }: {
  game: CatanView; style: CatanBuildingStyle; active: boolean;
}) {
  const levels = new Map(game.players.map(player => [player.id, Math.min(3, player.pieces.city)]));
  const houses = game.board.vertices.map(v => {
    if (v.building !== "city" || !v.owner) return null;
    return <g transform={`translate(${v.x} ${v.y})`} key={v.id}>
      <Square level={levels.get(v.owner) || 1} offset={v.id} classic={style === "classic"} />
    </g>;
  });
  return houses.some(Boolean) ? <g className="catan-town-life" data-active={active} data-design={style} pointerEvents="none" aria-hidden="true">{houses}</g> : null;
});
