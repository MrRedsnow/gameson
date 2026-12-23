import type { CatanView } from "./catan";

export type CatanShipStyle = "classic" | "merchant" | "royal";
export type CatanBuildingStyle = "classic" | "market" | "palace";
export type Reward = Exclude<CatanShipStyle | CatanBuildingStyle, "classic">;
export type IslandDesigns = {
  building: CatanBuildingStyle;
  ship: CatanShipStyle;
  weather: boolean;
  earned: Reward[];
  unseen: boolean;
};

export const defaultDesigns: IslandDesigns = { building: "classic", ship: "classic", weather: true, earned: [], unseen: false };
const rewards: Reward[] = ["market", "palace", "merchant", "royal"];

export function readDesigns(raw: string | null): IslandDesigns {
  if (!raw) return defaultDesigns;
  try {
    const data = JSON.parse(raw);
    const earned = rewards.filter(key => Array.isArray(data?.earned) && data.earned.includes(key));
    return {
      building: (data?.building === "market" || data?.building === "palace") && earned.includes(data.building) ? data.building : "classic",
      ship: (data?.ship === "merchant" || data?.ship === "royal") && earned.includes(data.ship) ? data.ship : "classic",
      weather: data?.weather !== false,
      earned,
      unseen: earned.length > 0 && data.unseen === true,
    };
  } catch { return defaultDesigns; }
}

export function earnedDesigns(game: CatanView): Reward[] {
  const id = game.me?.id;
  if (!id) return [];
  const cities = game.players.find(player => player.id === id)?.pieces.city ?? 0;
  const earned: Reward[] = [];
  if (cities >= 1) earned.push("market");
  if (cities >= 3) earned.push("palace");
  if (game.board.harbors.some(({ edge }) => {
    const { a, b } = game.board.edges[edge];
    return game.board.vertices[a].owner === id || game.board.vertices[b].owner === id;
  })) earned.push("merchant");
  if (game.phase === "finished" && game.winner === id) earned.push("royal");
  return earned;
}
