import { getD1 } from "../db";
import { acceptsJson, currentAccountId } from "./account-server";
import type { CatanSavedSeat } from "./catan-live";
import { publishCatanLobby } from "./catan-live-server";
import { catanLobbyMembers, catanLobbyView, catanTokenDigest, type CatanLobby } from "./catan-lobby-server";

export const CATAN_LOBBY_RETENTION_MS = 7 * 86400000;

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Private lobbies are resumable too. Only the account linked at join time owns a seat.
const OPEN_SEATS = `
  FROM catan_lobbies l, json_each(l.members) m
  WHERE l.updated_at >= ? AND json_extract(m.value, '$.owner.accountId') = ?
    AND (l.game IS NULL OR (json_valid(l.game) AND json_extract(l.game, '$.phase') <> 'finished'
      AND json_extract(l.game, '$.winner') IS NULL))`;

export async function listCatanSeats(request: Request): Promise<Response> {
  const accountId = await currentAccountId(request);
  if (!accountId) return reply({ seats: [] });
  const { results } = await getD1().prepare(`
    SELECT l.id AS lobbyId, l.name, json_extract(m.value, '$.name') AS playerName, l.game IS NOT NULL AS playing
    ${OPEN_SEATS} ORDER BY l.updated_at DESC, l.id`)
    .bind(Date.now() - CATAN_LOBBY_RETENTION_MS, accountId)
    .all<Omit<CatanSavedSeat, "playing"> & { playing: number }>();
  return reply({ seats: results.map(seat => ({ ...seat, playing: Boolean(seat.playing) })) });
}

export async function resumeCatanSeat(request: Request, lobbyId: string): Promise<Response> {
  if (!acceptsJson(request)) return reply({ error: "Ungültige Anfrage." }, 403);
  const accountId = await currentAccountId(request);
  if (!accountId) return reply({ error: "Melde dich an, um deinen Platz wieder einzunehmen." }, 401);
  const id = lobbyId.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(id)) return reply({ error: "Der Lobbycode ist ungültig." }, 400);
  const db = getD1();
  const seat = await db.prepare(`SELECT l.revision, m.key AS position, json_extract(m.value, '$.id') AS playerId
    ${OPEN_SEATS} AND l.id = ?`)
    .bind(Date.now() - CATAN_LOBBY_RETENTION_MS, accountId, id)
    .first<{ revision: number; position: number; playerId: string }>();
  if (!seat) return reply({ error: "Für dein Konto ist hier kein offener Platz mehr vorhanden." }, 404);

  // Restore presence with the credential so the substitute cannot move between the two changes.
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
  const path = `$[${seat.position}]`;
  const tokenHash = await catanTokenDigest(token);
  const now = Date.now();
  const lobby = await db.prepare(`
    UPDATE catan_lobbies SET members = json_set(members, ?, ?), presence = json_patch(presence, ?),
      revision = revision + 1, updated_at = ?
    WHERE id = ? AND revision = ? AND json_extract(members, ?) = ? RETURNING *`)
    .bind(`${path}.tokenHash`, tokenHash, JSON.stringify({ [seat.playerId]: now }), now, id, seat.revision, `${path}.owner.accountId`, accountId)
    .first<CatanLobby>();
  if (!lobby) return reply({ error: "Die Lobby wurde gerade geändert. Bitte versuche es erneut." }, 409);

  const member = catanLobbyMembers(lobby)[seat.position];
  await publishCatanLobby(lobby);
  return reply({ session: { lobbyId: id, token }, state: catanLobbyView(lobby, member) });
}
