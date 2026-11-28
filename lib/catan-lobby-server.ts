import { catanView, type CatanGame } from "./catan";
import type { CatanLobbyPlayer, CatanLobbyState } from "./catan-live";
import { DEFAULT_CATAN_MAP_THEME, isCatanMapTheme, type CatanMapTheme } from "./catan-map-theme";
import { CATAN_DEFAULT_PLAYER_TIER, catanLobbyPlayerLimits, isCatanPlayerMode, type CatanPlayerMode, type CatanPlayerTier } from "./catan-player-count";

export type CatanLobbyMember = CatanLobbyPlayer & { tokenHash: string };
export type CatanLobby = {
  id: string; name: string; normalized_name: string; host_player_id: string; target_points: number;
  members: string; game: string | null; discoverable: number; network_hash: string;
  revision: number; created_at: number; updated_at: number;
  player_mode?: CatanPlayerMode;
  island_size?: CatanPlayerMode;
  map_theme?: CatanMapTheme;
};

export async function catanTokenDigest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function catanLobbyMembers(lobby: CatanLobby): CatanLobbyMember[] { return JSON.parse(lobby.members); }
export function catanLobbyGame(lobby: CatanLobby): CatanGame | null { return lobby.game ? JSON.parse(lobby.game) : null; }
export function catanLobbyMode(lobby: CatanLobby): CatanPlayerMode {
  return isCatanPlayerMode(lobby.player_mode) ? lobby.player_mode : CATAN_DEFAULT_PLAYER_TIER;
}
export function catanLobbyIslandSize(lobby: CatanLobby): CatanPlayerMode {
  return isCatanPlayerMode(lobby.island_size) ? lobby.island_size : "auto";
}
export function catanLobbyIslandTier(islandSize: CatanPlayerMode, playerTier: CatanPlayerTier): CatanPlayerTier {
  return islandSize === "auto" ? playerTier : islandSize;
}
export function catanLobbyMapTheme(lobby: CatanLobby): CatanMapTheme {
  return isCatanMapTheme(lobby.map_theme) ? lobby.map_theme : DEFAULT_CATAN_MAP_THEME;
}

export async function authenticateCatanToken(secret: string, lobby: CatanLobby) {
  if (!/^[a-f0-9]{64}$/.test(secret)) return undefined;
  const hash = await catanTokenDigest(secret);
  return catanLobbyMembers(lobby).find((member) => member.tokenHash === hash);
}

export async function authenticateCatanRequest(request: Request, lobby: CatanLobby) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? authenticateCatanToken(header.slice(7), lobby) : undefined;
}

/** Only this viewer's hand and receipts are projected into HTTP and live responses. */
export function catanLobbyView(lobby: CatanLobby, me: CatanLobbyMember): CatanLobbyState {
  const game = catanLobbyGame(lobby);
  const members = catanLobbyMembers(lobby);
  const playerMode = catanLobbyMode(lobby);
  const { tier: playerTier, capacity } = catanLobbyPlayerLimits(playerMode, members.length);
  const islandSize = catanLobbyIslandSize(lobby);
  const islandTier = catanLobbyIslandTier(islandSize, playerTier);
  return {
    lobby: { id: lobby.id, name: lobby.name, hostPlayerId: lobby.host_player_id, targetPoints: lobby.target_points, discoverable: Boolean(lobby.discoverable), revision: lobby.revision, playerMode, playerTier, capacity, islandSize, islandTier, mapTheme: catanLobbyMapTheme(lobby) },
    members: members.map(({ id, name, preferredColor }) => ({ id, name, preferredColor })),
    me: { id: me.id, name: me.name },
    game: game ? catanView(game, me.id) : null,
  };
}

export type CatanLobbyDatabase = { prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null> } } };

export function readCatanLobby(id: string, db: CatanLobbyDatabase) {
  return db.prepare("SELECT * FROM catan_lobbies WHERE id = ?").bind(id).first<CatanLobby>();
}
