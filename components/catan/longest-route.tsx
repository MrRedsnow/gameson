"use client";

import { useMemo, type CSSProperties } from "react";
import { longestRoadPath, type Board, type CatanView, type Vertex } from "@/lib/catan";

// Keep the gold off the roofs, which extend farther behind a junction than in front.
function inset(at: Vertex, towards: Vertex) {
  if (!at.building) return 3;
  const city = at.building === "city";
  if (Math.abs(towards.x - at.x) < 1 && towards.y < at.y) return city ? 38 : 32;
  return city ? 25 : 19;
}

function routeSegments(board: Board, holder: string) {
  const ids = longestRoadPath(board, holder);
  if (ids.length < 5) return [];
  // Orient the ordered trail once. A loop can revisit a vertex, so following
  // arbitrary incident edges from there could send the light down a branch.
  const first = board.edges[ids[0]], second = board.edges[ids[1]];
  let vertex = second.a === first.a || second.b === first.a ? first.b : first.a;
  let distance = 0;
  return ids.map((id) => {
    const edge = board.edges[id];
    const from = board.vertices[vertex];
    vertex = edge.a === vertex ? edge.b : edge.a;
    const to = board.vertices[vertex];
    const dx = to.x - from.x, dy = to.y - from.y;
    const length = Math.hypot(dx, dy);
    const start = inset(from, to), end = length - inset(to, from);
    const offset = distance + start;
    distance += length;
    const transform = `translate(${from.x} ${from.y}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`;
    return { id, transform, start, end, offset, distance };
  });
}

/** Two narrow edges leave the owner's paint visible in all three renderers. */
export function LongestRoute({ game, active, tilted }: {
  game: Pick<CatanView, "board" | "longestRoad">; active: boolean; tilted: boolean;
}) {
  const { board, longestRoad } = game;
  const route = useMemo(() => longestRoad ? routeSegments(board, longestRoad) : [], [board, longestRoad]);
  if (!route.length) return null;
  const distance = route[route.length - 1].distance;
  // The miniature road surface sits 2.65 units above the projected ground.
  const side = tilted ? 5.4 : 4.3;
  return <g key={route.map((part) => part.id).join("-")} className="catan-longest-route" aria-hidden="true" pointerEvents="none" fill="none" strokeLinecap="round"
    transform={tilted ? "translate(0 -2.8)" : undefined} data-active={active}
    style={{ "--route-length": `${distance}px`, "--route-time": `${distance / 65 + 1}s` } as CSSProperties}>
    {route.map(({ id, transform, start, end, offset }) => {
      const d = `M${start} ${side}H${end} M${start} ${-side}H${end}`;
      return <g key={id} transform={transform} data-catan-route-edge={id}>
        <path className="catan-route-border" d={d} />
        <path className="catan-route-gold" d={d} />
        <path className="catan-route-glint" d={d} style={{ "--route-offset": `${offset}px` } as CSSProperties} />
      </g>;
    })}
  </g>;
}
