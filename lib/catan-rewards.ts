import type { CatanView } from "./catan";

export const buildingStyles = ["classic", "market", "palace"] as const;
export const shipStyles = ["classic", "merchant", "royal"] as const;
export type CatanBuildingStyle = typeof buildingStyles[number];
export type CatanShipStyle = typeof shipStyles[number];
export type DesignView = "2d" | "3d";
type ShipReward = Exclude<CatanShipStyle, "classic">;
export type Reward = Exclude<CatanShipStyle | CatanBuildingStyle, "classic">;
export type DesignChoices = {
  building: CatanBuildingStyle;
  building3d: CatanBuildingStyle;
  ship: CatanShipStyle;
  weather: boolean;
};

export const defaultDesigns: DesignChoices = { building: "classic", building3d: "classic", ship: "classic", weather: true };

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

type RoundChoice = Pick<DesignChoices, "building" | "building3d"> & {
  scope: string;
  seen: Reward[];
};

function parse(raw: string | null) {
  try { return raw ? JSON.parse(raw) : null; } catch { return null; }
}

// Ship rewards carry over, including the fleet earned on the last move.
// The old browser-wide building unlocks never grant access in a new game.
export function readDesigns(raw: string | null) {
  const data = parse(raw);
  const earned = shipStyles.filter((id): id is ShipReward =>
    id !== "classic" && Array.isArray(data?.earned) && data.earned.includes(id));
  const unseen = earned.filter(id => data.unseen === true || (Array.isArray(data.unseen) && data.unseen.includes(id)));
  const ship: CatanShipStyle = earned.find(id => id === data?.ship) ?? "classic";
  const rounds: RoundChoice[] = Array.isArray(data?.rounds)
    ? data.rounds.filter((entry: RoundChoice) => typeof entry?.scope === "string" && Array.isArray(entry.seen)) : [];
  return { ship, weather: data?.weather !== false, earned, unseen, rounds };
}

export function roundDesigns(game: CatanView, device: ReturnType<typeof readDesigns>, view: DesignView) {
  const scope = JSON.stringify([game.id, game.me?.id]);
  const round = device.rounds.find(entry => entry.scope === scope);
  const rewards = earnedDesigns(game);
  const buildings = rewards.filter(id => id === "market" || id === "palace");
  const newShips = rewards.filter(id => id === "merchant" || id === "royal").filter(id => !device.earned.includes(id));
  // Ships can be earned in any view, but only 3D displays them and their badges.
  const earned: Reward[] = [...buildings];
  const unseen: Reward[] = buildings.filter(id => !round?.seen.includes(id));
  if (view === "3d") {
    earned.push(...device.earned, ...newShips);
    unseen.push(...device.unseen, ...newShips);
  }
  const available = (style?: CatanBuildingStyle): CatanBuildingStyle => buildings.find(id => id === style) ?? "classic";
  return {
    building: available(round?.building), building3d: available(round?.building3d),
    weather: device.weather, ship: device.ship,
    scope, buildings, newShips, earned, unseen,
  };
}

// A bounded history keeps local handoffs and resumed games independent,
// without accumulating an entry per game in the browser indefinitely.
export function saveDesigns(game: CatanView, raw: string | null, settingsView: DesignView | null, choice?: Partial<DesignChoices>) {
  const device = readDesigns(raw);
  const current = roundDesigns(game, device, settingsView ?? "2d");
  if (!choice && !current.newShips.length && !(settingsView && current.unseen.length)) return raw;
  const { building, building3d, ship, weather, scope, buildings, newShips } = { ...current, ...choice };
  const earned = [...device.earned, ...newShips];
  const unseen = settingsView === "3d" ? [] : [...device.unseen, ...newShips];
  let rounds = device.rounds;
  if (settingsView && buildings.length) {
    const entry = { scope, building, building3d, seen: buildings };
    rounds = [entry, ...rounds.filter(item => item.scope !== scope)].slice(0, 32);
  }
  if (!rounds.length && !earned.length && ship === "classic" && weather) return null;
  return JSON.stringify({ ship, weather, earned, unseen, rounds });
}
