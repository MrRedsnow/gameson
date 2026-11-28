import { CATAN_PLAYER_TIERS, type CatanPlayerTier } from "./catan";

export { CATAN_DEFAULT_PLAYER_TIER, CATAN_PLAYER_TIERS, type CatanPlayerTier } from "./catan";

export type CatanPlayerMode = "auto" | CatanPlayerTier;
export const CATAN_PLAYER_MODES = ["auto", "3-4", "5-6", "7-8"] as const satisfies readonly CatanPlayerMode[];
export const CATAN_MAX_PLAYERS = CATAN_PLAYER_TIERS["7-8"].max;

export function isCatanPlayerMode(value: unknown): value is CatanPlayerMode {
  return value === "auto" || (typeof value === "string" && Object.hasOwn(CATAN_PLAYER_TIERS, value));
}

export function catanPlayerTierForCount(count: number): CatanPlayerTier {
  if (count <= CATAN_PLAYER_TIERS["3-4"].max) return "3-4";
  if (count <= CATAN_PLAYER_TIERS["5-6"].max) return "5-6";
  return "7-8";
}

export function catanLobbyPlayerLimits(mode: CatanPlayerMode, count: number) {
  const tier = mode === "auto" ? catanPlayerTierForCount(count) : mode;
  const { min, max } = CATAN_PLAYER_TIERS[tier];
  return { tier, minPlayers: min, maxPlayers: max, capacity: mode === "auto" ? CATAN_MAX_PLAYERS : max };
}
