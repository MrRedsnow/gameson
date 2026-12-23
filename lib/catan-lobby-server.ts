import { advanceCatanRound, catanOnlineState } from "./catan-online-server";
import { touchCatanPresence } from "./catan-presence-server";
import { catanView, type CatanGame } from "./catan";
import type { CatanLobbyOverview, CatanLobbyPlayer, CatanLobbyState, CatanSpectatorState } from "./catan-live";
import { DEFAULT_CATAN_MAP_THEME, isCatanMapTheme, type CatanMapTheme } from "./catan-map-theme";
import { CATAN_DEFAULT_PLAYER_TIER, catanLobbyPlayerLimits, isCatanPlayerMode, type CatanPlayerMode, type CatanPlayerTier } from "./catan-player-count";
import { DEFAULT_CATAN_TIME_OF_DAY, isCatanTimeOfDay, type CatanTimeOfDay } from "./catan-time-of-day";

export type CatanSeatOwner = { accountId: string } | { guestHash: string };
// Existing lobbies may predate the leaderboard. Never project the private owner into a view.
export type CatanLobbyMember = CatanLobbyPlayer & { tokenHash: string; owner?: CatanSeatOwner };
export type CatanLobby = {
  id: string; name: string; normalized_name: string; host_player_id: string; target_points: number;
  members: string; game: string | null; discoverable: number;
  spectators_allowed?: number;
  online?: string; presence?: string;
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
  const serverNow = Date.now();
  return {
    serverNow,
    online: catanOnlineState(lobby, members.map(m => m.id), game, serverNow),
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

export type CatanLobbyDatabase = Pick<D1Database, "prepare" | "batch">;

export function readCatanLobby(id: string, db: CatanLobbyDatabase) {
  return db.prepare("SELECT * FROM catan_lobbies WHERE id = ?").bind(id).first<CatanLobby>();
}

export type CatanWin = { gameId: string; owner: CatanSeatOwner };
export function catanWin(lobby: CatanLobby, game: CatanGame): CatanWin | undefined {
  if (game.phase !== "finished" || !game.winner) return;
  const owner = catanLobbyMembers(lobby).find(seat => seat.id === game.winner)?.owner;
  if (owner) return { gameId: game.id, owner };
}

/** A bot also checks presence, so a reconnect between decision and commit wins. */
export async function saveCatanLobby(db: CatanLobbyDatabase, lobby: CatanLobby, options: {
  win?: CatanWin; joiningAccount?: string; checkPresence?: boolean; presencePatch?: Record<string, number | null>;
} = {}) {
  const { win, joiningAccount, checkPresence } = options;
  const now = Date.now();
  const guard = "id = ? AND revision = ?" + (checkPresence ? " AND presence = ?" : "")
    + (joiningAccount ? " AND EXISTS (SELECT 1 FROM accounts WHERE id = ?)" : "");
  const expected = [lobby.id, lobby.revision, ...(checkPresence ? [lobby.presence ?? "{}"] : []), ...(joiningAccount ? [joiningAccount] : [])];
  const update = db.prepare(`UPDATE catan_lobbies SET host_player_id = ?, target_points = ?, members = ?, game = ?,
    discoverable = ?, spectators_allowed = ?, player_mode = ?, island_size = ?, map_theme = ?, time_of_day = ?,
    online = ?, presence = json_patch(presence, ?), revision = revision + 1, updated_at = ? WHERE ${guard} RETURNING presence`)
    .bind(lobby.host_player_id, lobby.target_points, lobby.members, lobby.game, lobby.discoverable, lobby.spectators_allowed ?? 0,
      catanLobbyMode(lobby), catanLobbyIslandSize(lobby), catanLobbyMapTheme(lobby), catanLobbyTimeOfDay(lobby),
      lobby.online ?? "{}", JSON.stringify(options.presencePatch ?? {}), now, ...expected);
  if (!win) {
    const saved = await update.first<{ presence: string }>();
    if (saved) lobby.presence = saved.presence;
    return Boolean(saved);
  }

  // A stale move must never be credited, even when two workers finish simultaneously.
  const { owner, gameId } = win;
  const [, saved] = await db.batch([
    db.prepare(`INSERT INTO catan_wins (game_id, account_id, guest_hash, won_at)
      SELECT ?, ?, ?, ? FROM catan_lobbies WHERE ${guard} ON CONFLICT(game_id) DO NOTHING`)
      .bind(gameId, "accountId" in owner ? owner.accountId : null, "guestHash" in owner ? owner.guestHash : null, now, ...expected),
    update,
  ]);
  return saved.results?.length === 1;
}

/** The live alarm, reconnects and HTTP fallback all compete for the same revision. */
export async function readActiveCatanLobby(id: string, db: CatanLobbyDatabase, onSettled?: (lobby: CatanLobby) => Promise<void>, token?: string) {
  const lobby = await readCatanLobby(id, db);
  if (!lobby) return null;
  if (token) {
    const member = await authenticateCatanToken(token, lobby);
    if (member) await touchCatanPresence(lobby, member, db);
  }
  const game = catanLobbyGame(lobby);
  if (!game) return lobby;
  const next = advanceCatanRound(lobby, game);
  if (next === game) return lobby;
  lobby.game = JSON.stringify(next);
  const saved = await saveCatanLobby(db, lobby, { win: catanWin(lobby, next), checkPresence: !game.pendingCheat });
  if (!saved) return readCatanLobby(id, db);
  lobby.revision++;
  await onSettled?.(lobby);
  return lobby;
}
