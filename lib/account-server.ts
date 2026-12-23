import { ensureSchema, getD1 } from "../db";
import { requestOrigin } from "./request-origin";
import { providerPhoto } from "./provider-photo";
import type { Profile } from "./account";

const DAY = 86400;
const SESSION_SECONDS = 90 * DAY;
const GUEST_DAYS = 365;
export const guestWinCutoff = () => Date.now() - GUEST_DAYS * DAY * 1000;
const SESSION = "gameson-session";
const GUEST = "gameson-guest";

function secure(request: Request) {
  return requestOrigin(request)?.startsWith("https:");
}

function cookieName(request: Request, key: string) {
  return secure(request) ? `__Host-${key}` : key;
}

function cookie(request: Request, key: string, value: string, seconds: number) {
  return `${cookieName(request, key)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure(request) ? "; Secure" : ""}`;
}

function readToken(request: Request, key: string) {
  const prefix = cookieName(request, key) + "=";
  const token = request.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix))?.slice(prefix.length);
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

function randomToken() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function digest(value: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}

// Only the server-side provider callback supplies the verified subject.
export async function signIn(request: Request, provider: string, subject: string, getPhoto?: () => Promise<string | null>) {
  await ensureSchema();
  const identity = await digest(JSON.stringify([provider, subject]));
  const db = getD1();
  const token = randomToken();
  const id = crypto.randomUUID();
  const previous = readToken(request, SESSION);
  const [, created] = await db.batch([
    db.prepare("DELETE FROM account_sessions WHERE expires_at <= ? OR token_hash = ?")
      .bind(Date.now(), previous ? await digest(previous) : null),
    db.prepare("INSERT INTO accounts (id, identity_hash, name) VALUES (?, ?, ?) ON CONFLICT(identity_hash) DO NOTHING RETURNING id")
      .bind(id, identity, `Spieler ${id.slice(0, 6)}`),
    db.prepare("INSERT INTO account_sessions (token_hash, account_id, expires_at) SELECT ?, id, ? FROM accounts WHERE identity_hash = ?")
      .bind(await digest(token), Date.now() + SESSION_SECONDS * 1000, identity),
    db.prepare("DELETE FROM initial_photos WHERE expires_at <= ?").bind(Date.now()),
  ]);
  // Only the transaction that creates the account gets to propose a picture.
  // A later login must respect a player's decision to remove their photo.
  if (created.results.length && getPhoto) {
    try {
      const url = providerPhoto(provider, await getPhoto());
      if (url) await db.prepare("INSERT INTO initial_photos (account_id, provider, url, expires_at) VALUES (?, ?, ?, ?)")
        .bind(id, provider, url, Date.now() + 600000).run();
    } catch { /* Missing or unavailable avatars never block a valid sign-in. */ }
  }
  return cookie(request, SESSION, token, SESSION_SECONDS);
}

export async function signOut(request: Request) {
  const token = readToken(request, SESSION);
  if (token) await getD1().prepare("DELETE FROM account_sessions WHERE token_hash = ?").bind(await digest(token)).run();
  return clearSessionCookie(request);
}

export function clearSessionCookie(request: Request) {
  return cookie(request, SESSION, "", 0);
}

export async function accountSession(request: Request) {
  const token = readToken(request, SESSION);
  if (!token) return null;
  const session = await getD1().prepare("SELECT account_id, expires_at FROM account_sessions WHERE token_hash = ? AND expires_at > ?")
    .bind(await digest(token), Date.now()).first<{ account_id: string; expires_at: number }>();
  if (!session) return null;
  // Sessions have a fixed lifetime and are never extended on use.
  const age = Date.now() - (session.expires_at - SESSION_SECONDS * 1000);
  return { id: session.account_id, recentLogin: age >= 0 && age < 10 * 60000 };
}

export async function currentAccountId(request: Request) {
  return (await accountSession(request))?.id ?? null;
}

export async function currentGuestHash(request: Request) {
  const token = readToken(request, GUEST);
  return token ? digest("guest:" + token) : null;
}

// Frozen when joining the lobby. Round names, reconnections and the account
// of whoever sends the last move cannot affect ownership of the winning seat.
export async function catanSeatOwner(request: Request) {
  const accountId = await currentAccountId(request);
  if (accountId) return { owner: { accountId }, setCookie: null };
  const existing = readToken(request, GUEST);
  const token = existing ?? randomToken();
  return {
    owner: { guestHash: await digest("guest:" + token) },
    setCookie: existing ? null : cookie(request, GUEST, token, GUEST_DAYS * DAY),
  };
}

export async function accountDetails(request: Request, accountId: string | null) {
  if (!accountId) return { profile: null, guestWins: 0 };
  const db = getD1();
  const rowWithPhoto = await db.prepare(`
    SELECT id, name, avatar, published_at, avatar_published_at,
      EXISTS (SELECT 1 FROM account_catan_photos WHERE account_id = accounts.id) AS shareCatanPhoto,
      (SELECT COUNT(*) FROM catan_wins WHERE account_id = accounts.id) AS wins, EXISTS(
      SELECT 1 FROM initial_photos WHERE account_id = accounts.id AND expires_at > ?
    ) AS pending FROM accounts LEFT JOIN account_public_profiles ON account_id = accounts.id WHERE id = ?
  `).bind(Date.now(), accountId).first<Profile & {
    pending: number; wins: number; published_at: number | null; avatar_published_at: number | null; shareCatanPhoto: number;
  }>();
  if (!rowWithPhoto) return { profile: null, guestWins: 0 };
  const { pending, wins, published_at, avatar_published_at, shareCatanPhoto, ...profile } = rowWithPhoto;
  const details = {
    profile, wins, initialPhoto: Boolean(pending && !profile.avatar),
    visibility: { leaderboard: published_at !== null, avatar: avatar_published_at !== null },
    ...(shareCatanPhoto && profile.avatar ? { shareCatanPhoto: true } : {}),
  };
  const guestHash = await currentGuestHash(request);
  if (!guestHash) return { ...details, guestWins: 0 };
  const row = await db.prepare(`
    SELECT SUM(won_at > ?) AS wins FROM catan_wins WHERE guest_hash = ?
    HAVING COUNT(*) > COALESCE((SELECT wins FROM catan_guest_skips WHERE guest_hash = ? AND account_id = ?), 0)
  `).bind(guestWinCutoff(), guestHash, guestHash, accountId).first<{ wins: number }>();
  return { ...details, guestWins: row?.wins ?? 0 };
}

export async function resolveGuestWins(request: Request, accountId: string, claim: boolean) {
  const guestHash = await currentGuestHash(request);
  if (!guestHash) return;
  const db = getD1();
  if (claim) {
    // Removing the guest reference makes a second claim (even from another account) a no-op.
    await db.batch([
      db.prepare("UPDATE catan_wins SET account_id = ?, guest_hash = NULL WHERE guest_hash = ? AND account_id IS NULL AND won_at > ?")
        .bind(accountId, guestHash, guestWinCutoff()),
      db.prepare("DELETE FROM catan_guest_skips WHERE guest_hash = ?").bind(guestHash),
    ]);
  } else {
    // The skip is a position in the full list. Maintenance subtracts the
    // expired prefix from this count when it deletes the underlying wins.
    await db.prepare(`INSERT INTO catan_guest_skips (guest_hash, account_id, wins)
      SELECT ?, ?, COUNT(*) FROM catan_wins WHERE guest_hash = ? HAVING SUM(won_at > ?) > 0
      ON CONFLICT(guest_hash, account_id) DO UPDATE SET wins = excluded.wins`).bind(guestHash, accountId, guestHash, guestWinCutoff()).run();
  }
}

export function acceptsJson(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = request.headers.get("origin");
  if (origin && origin !== requestOrigin(request)) return false;
  return request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/json";
}
