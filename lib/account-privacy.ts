import { getD1 } from "../db";
import { currentGuestHash, guestWinCutoff } from "./account-server";
import { publishCatanLobby } from "./catan-live-server";
import type { CatanLobby } from "./catan-lobby-server";

export async function exportAccount(request: Request, id: string) {
  const guestHash = await currentGuestHash(request);
  const db = getD1();
  // Explicit field lists exclude credentials, login identifiers, lobby codes,
  // other players' data and the provider's temporary photo URL.
  const [accounts, sessions, photos, wins, guestWins, skips, seats] = await db.batch([
    db.prepare(`SELECT id, name, avatar, published_at AS leaderboardPublishedAt,
      avatar_published_at AS avatarPublishedAt, shared_at AS catanPhotoSharedAt
      FROM accounts LEFT JOIN account_public_profiles ON account_public_profiles.account_id = accounts.id
      LEFT JOIN account_catan_photos ON account_catan_photos.account_id = accounts.id WHERE accounts.id = ?`).bind(id),
    db.prepare("SELECT expires_at AS expiresAt FROM account_sessions WHERE account_id = ? ORDER BY expires_at").bind(id),
    db.prepare("SELECT provider, expires_at AS expiresAt FROM initial_photos WHERE account_id = ?").bind(id),
    db.prepare("SELECT game_id AS gameId, won_at AS wonAt FROM catan_wins WHERE account_id = ? ORDER BY won_at").bind(id),
    db.prepare(`SELECT game_id AS gameId, won_at AS wonAt FROM catan_wins
      WHERE guest_hash = ? AND account_id IS NULL AND won_at > ? ORDER BY won_at`).bind(guestHash, guestWinCutoff()),
    db.prepare(`SELECT MAX(0, wins - (SELECT COUNT(*) FROM catan_wins
      WHERE guest_hash = s.guest_hash AND won_at <= ?)) AS wins, guest_hash IS ? AS thisBrowser
      FROM catan_guest_skips s WHERE account_id = ?`).bind(guestWinCutoff(), guestHash, id),
    db.prepare(`SELECT json_extract(m.value, '$.name') AS roundName, json_extract(m.value, '$.id') AS seatId,
      l.updated_at AS updatedAt FROM catan_lobbies l, json_each(l.members) m
      WHERE json_extract(m.value, '$.owner.accountId') = ?`).bind(id),
  ]);
  if (!accounts.results[0]) return null;
  return {
    exportedAt: Date.now(), timeUnit: "Unix milliseconds",
    profile: accounts.results[0], sessions: sessions.results, photoImport: photos.results[0] ?? null,
    catanWins: wins.results, pendingGuestWinsOnThisBrowser: guestWins.results,
    skippedGuestWins: skips.results, catanSeats: seats.results,
  };
}

export async function deleteAccount(id: string) {
  const db = getD1();
  // Keep the seat and independent round name, but sever its association with
  // the profile. A concurrent move against the old revision must reload it.
  const unlink = db.prepare(`UPDATE catan_lobbies SET revision = revision + 1,
    members = (SELECT json_group_array(json(CASE WHEN json_extract(value, '$.owner.accountId') = ?
      THEN json_remove(value, '$.owner') ELSE value END)) FROM json_each(catan_lobbies.members))
    WHERE EXISTS (SELECT 1 FROM json_each(catan_lobbies.members) WHERE json_extract(value, '$.owner.accountId') = ?)
    RETURNING *`).bind(id, id);

  // D1 executes the batch atomically, including removal of every session.
  const [changed] = await db.batch([
    unlink,
    db.prepare("DELETE FROM account_public_profiles WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM account_catan_photos WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM initial_photos WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM catan_guest_skips WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM catan_wins WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM account_sessions WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
  ]);
  await Promise.all((changed.results as CatanLobby[]).map(lobby => publishCatanLobby(lobby)));
}
