import type { CatanLobby, CatanLobbyDatabase, CatanLobbyMember } from "./catan-lobby-server";

export const CATAN_ONLINE_MS = 45_000;
export { CATAN_ABSENT_MS } from "./catan-live";

export function lastSeen(lobby: CatanLobby): Record<string, number> {
  return JSON.parse(lobby.presence ?? "{}");
}

/** A heartbeat must never invalidate a move, overwrite another seat or restore a revoked token. */
export async function touchCatanPresence(lobby: CatanLobby, member: CatanLobbyMember, db: CatanLobbyDatabase) {
  const now = Date.now();
  if (now - lobby.updated_at < 60_000 && now - (lastSeen(lobby)[member.id] ?? 0) < 10_000) return;
  const row = await db.prepare(`UPDATE catan_lobbies
    SET presence = json_patch(presence, ?), updated_at = max(updated_at, ?)
    WHERE id = ? AND revision = ?
    RETURNING presence`).bind(JSON.stringify({ [member.id]: now }), now, lobby.id, lobby.revision).first<{ presence: string }>();
  if (row) lobby.presence = row.presence;
}
