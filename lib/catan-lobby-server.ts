import { catanView, settleCatanCheat, type CatanGame } from "./catan";
import type { CatanLobbyOverview, CatanLobbyPlayer, CatanLobbyState, CatanSpectatorState } from "./catan-live";
import { DEFAULT_CATAN_MAP_THEME, isCatanMapTheme, type CatanMapTheme } from "./catan-map-theme";
import { CATAN_DEFAULT_PLAYER_TIER, catanLobbyPlayerLimits, isCatanPlayerMode, type CatanPlayerMode, type CatanPlayerTier } from "./catan-player-count";
import { DEFAULT_CATAN_TIME_OF_DAY, isCatanTimeOfDay, type CatanTimeOfDay } from "./catan-time-of-day";

export type CatanSeatOwner = { accountId: string } | { guestHash: string };
// Existing lobbies may predate the leaderboard. Never project the private owner into a view.
export type CatanLobbyMember = CatanLobbyPlayer & { tokenHash: string; owner?: CatanSeatOwner };
export type CatanLobby = {
  id: string; name: string; normalized_name: string; host_player_id: string; target_points: number;
  members: string; game: string | null; discoverable: number; network_hash: string;
  spectators_allowed?: number;
  revision: number; created_at: number; updated_at: number;
  player_mode?: CatanPlayerMode;
  island_size?: CatanPlayerMode;
  map_theme?: CatanMapTheme;
  time_of_day?: CatanTimeOfDay;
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
export function catanLobbyTimeOfDay(lobby: CatanLobby): CatanTimeOfDay {
  return isCatanTimeOfDay(lobby.time_of_day) ? lobby.time_of_day : DEFAULT_CATAN_TIME_OF_DAY;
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

function lobbyMetadata(lobby: CatanLobby, playerCount: number): CatanLobbyState["lobby"] {
  const playerMode = catanLobbyMode(lobby);
  const { tier: playerTier, capacity } = catanLobbyPlayerLimits(playerMode, playerCount);
  const islandSize = catanLobbyIslandSize(lobby);
  const islandTier = catanLobbyIslandTier(islandSize, playerTier);
  return { id: lobby.id, name: lobby.name, hostPlayerId: lobby.host_player_id, targetPoints: lobby.target_points, discoverable: Boolean(lobby.discoverable), spectatorsAllowed: lobby.spectators_allowed === 1, revision: lobby.revision, playerMode, playerTier, capacity, islandSize, islandTier, mapTheme: catanLobbyMapTheme(lobby), timeOfDay: catanLobbyTimeOfDay(lobby) };
}

/** Only this viewer's hand and receipts are projected into HTTP and live responses. */
export function catanLobbyView(lobby: CatanLobby, me: CatanLobbyMember): CatanLobbyState {
  const game = catanLobbyGame(lobby);
  const members = catanLobbyMembers(lobby);
  return {
    serverNow: Date.now(),
    lobby: lobbyMetadata(lobby, members.length),
    members: members.map(({ id, name, preferredColor }) => ({ id, name, preferredColor })),
    me: { id: me.id, name: me.name },
    game: game ? catanView(game, me.id) : null,
  };
}

function publicLobbyMetadata(lobby: CatanLobby, playerCount: number): CatanSpectatorState["lobby"] {
  const { id, name, revision, capacity, mapTheme, timeOfDay } = lobbyMetadata(lobby, playerCount);
  return { id, name, revision, capacity, mapTheme, timeOfDay };
}

export function catanLobbyOverview(lobby: CatanLobby, round: CatanLobbyOverview["rounds"][number] | null): CatanLobbyOverview {
  const members = catanLobbyMembers(lobby);
  const { id, name, capacity } = lobbyMetadata(lobby, members.length);
  // An invitation alone should never expose who is waiting or playing.
  const visible = lobby.spectators_allowed === 1 && round;
  return {
    lobby: { id, name, capacity },
    members: visible ? members.map(({ id, name }) => ({ id, name })) : [],
    rounds: visible ? [{ id: visible.id, phase: visible.phase, turn: visible.turn, playerCount: visible.playerCount }] : [],
    joinable: !lobby.game && members.length < capacity,
  };
}

export function catanLobbySpectatorView(lobby: CatanLobby, roundId: string): CatanSpectatorState | null {
  if (lobby.spectators_allowed !== 1) return null;
  const game = catanLobbyGame(lobby);
  if (!game || game.id !== roundId) return null;
  return { serverNow: Date.now(), lobby: publicLobbyMetadata(lobby, game.players.length), game: catanView(game, null) };
}

export type CatanLobbyDatabase = { prepare(sql: string): { bind(...values: unknown[]): { first<T>(): Promise<T | null> } } };

export function readCatanLobby(id: string, db: CatanLobbyDatabase) {
  return db.prepare("SELECT * FROM catan_lobbies WHERE id = ?").bind(id).first<CatanLobby>();
}

/** The live alarm, reconnects and HTTP fallback all compete for the same revision. */
export async function readActiveCatanLobby(id: string, db: CatanLobbyDatabase, onSettled?: (lobby: CatanLobby) => Promise<void>) {
  const lobby = await readCatanLobby(id, db);
  if (!lobby?.game) return lobby;
  const game = catanLobbyGame(lobby)!;
  const next = settleCatanCheat(game);
  if (next === game) return lobby;
  const saved = await db.prepare("UPDATE catan_lobbies SET game = ?, revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ? RETURNING *")
    .bind(JSON.stringify(next), Date.now(), id, lobby.revision).first<CatanLobby>();
  if (!saved) return readCatanLobby(id, db);
  await onSettled?.(saved);
  return saved;
}
