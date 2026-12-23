import type { D1PreparedStatement } from "@cloudflare/workers-types";
import { ensureSchema, getD1 } from "../../../db";
import { DELETE_CONFIRMATION } from "../../../lib/account";
import { acceptsJson, accountDetails, accountSession, clearSessionCookie, resolveGuestWins, signOut } from "../../../lib/account-server";
import { deleteAccount, exportAccount } from "../../../lib/account-privacy";
import { availableProviders } from "../../../lib/social-auth";

export const runtime = "edge";
const noCache = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers: noCache });

async function accountResponse(request: Request, session: Awaited<ReturnType<typeof accountSession>>, clearCookie?: string) {
  const details = await accountDetails(request, session?.id ?? null);
  const headers = new Headers(noCache);
  if (clearCookie) headers.set("Set-Cookie", clearCookie);
  return Response.json({ ...details, recentLogin: session?.recentLogin, providers: availableProviders(request) }, { headers });
}

export async function GET(request: Request) {
  try {
    await ensureSchema();
    return await accountResponse(request, await accountSession(request));
  } catch {
    return fail("Das Profil ist gerade nicht erreichbar.", 503);
  }
}

// Only accept the small JPEG thumbnail produced by the profile editor. Check
// the frame dimensions before including any uploaded data in the public list.
function isAvatar(value: unknown) {
  if (value === null) return true;
  const prefix = "data:image/jpeg;base64,";
  if (typeof value !== "string" || value.length > 75000 || !value.startsWith(prefix)) return false;
  const encoded = value.slice(prefix.length);
  if (!/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4) return false;
  const bytes = atob(encoded);
  const u16 = (i: number) => bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1);
  if (u16(0) !== 0xffd8 || u16(bytes.length - 2) !== 0xffd9) return false;
  for (let i = 2; i + 9 < bytes.length;) {
    const marker = u16(i);
    const length = u16(i + 2);
    if (marker < 0xff00 || length < 2 || i + 2 + length >= bytes.length || marker === 0xffda) return false;
    if (marker === 0xffc0 || marker === 0xffc2) return length >= 11 && u16(i + 5) === 160 && u16(i + 7) === 160;
    i += 2 + length;
  }
  return false;
}

export async function POST(request: Request) {
  if (!acceptsJson(request)) return fail("Ungültige Anfrage.", 403);
  let body: Record<string, unknown>;
  try {
    if (Number(request.headers.get("content-length")) > 80000) return fail("Die Anfrage ist zu groß.", 413);
    const raw = await request.text();
    if (raw.length > 80000) return fail("Die Anfrage ist zu groß.", 413);
    body = JSON.parse(raw);
    if (!body || typeof body !== "object") return fail("Ungültige Anfrage.");
  } catch { return fail("Ungültige Anfrage."); }
  try {
    await ensureSchema();
    const session = await accountSession(request);
    if (!session) return fail("Bitte melde dich erneut an.", 401);
    const { id } = session;
    // The browser session may have switched in a different tab since the dialog opened.
    if (body.accountId !== id) return fail("Das Konto hat gewechselt. Bitte lade die Seite neu.", 409);
    if (body.action === "logout") return await accountResponse(request, null, await signOut(request));
    if (body.action === "export") {
      const data = await exportAccount(request, id);
      if (!data) return fail("Bitte melde dich erneut an.", 401);
      return Response.json(data, { headers: { ...noCache, "Content-Disposition": 'attachment; filename="gameson-konto.json"' } });
    }
    if (body.action === "delete") {
      if (!session.recentLogin) return fail("Bitte melde dich vor dem Löschen erneut an.", 403);
      if (body.confirmation !== DELETE_CONFIRMATION) return fail("Bestätige die Löschung mit LÖSCHEN.");
      await deleteAccount(id);
      return await accountResponse(request, null, clearSessionCookie(request));
    }
    if (body.action === "profile") {
      const name = typeof body.name === "string" ? body.name.normalize("NFKC").trim().replace(/\s+/gu, " ") : "";
      if (!name || name.length > 24 || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
        return fail("Gib einen Profilnamen mit 1 bis 24 Zeichen ein.");
      }
      if (body.avatar !== undefined && !isAvatar(body.avatar)) return fail("Wähle ein gültiges Profilfoto.");
      const { shareCatanPhoto } = body;
      if ((shareCatanPhoto !== undefined && typeof shareCatanPhoto !== "boolean") || (shareCatanPhoto && !body.avatar)) {
        return fail("Überprüfe die Fotofreigabe für Catan.");
      }
      const db = getD1();
      const statements: D1PreparedStatement[] = [];
      // Check the previous image inside the same batch, before replacing it.
      // Toggling one permission for the identical photo preserves the other.
      const changedPhoto = "NOT EXISTS (SELECT 1 FROM accounts WHERE id = account_id AND avatar = ?)";
      if (shareCatanPhoto === false) {
        statements.push(db.prepare("DELETE FROM account_catan_photos WHERE account_id = ?").bind(id));
      } else if (body.avatar !== undefined) {
        statements.push(db.prepare(`DELETE FROM account_catan_photos WHERE account_id = ? AND ${changedPhoto}`).bind(id, body.avatar));
      }
      if (body.avatar === undefined) {
        statements.push(db.prepare("UPDATE accounts SET name = ? WHERE id = ?").bind(name, id));
      } else {
        if (body.visibility === undefined) {
          // A plain upload from a legacy client always revokes leaderboard approval.
          const clear = "UPDATE account_public_profiles SET avatar_published_at = NULL WHERE account_id = ?";
          statements.push(shareCatanPhoto === undefined
            ? db.prepare(clear).bind(id)
            : db.prepare(`${clear} AND ${changedPhoto}`).bind(id, body.avatar));
        }
        statements.push(db.prepare("UPDATE accounts SET name = ?, avatar = ? WHERE id = ?").bind(name, body.avatar, id),
          db.prepare("DELETE FROM initial_photos WHERE account_id = ?").bind(id));
      }
      if (shareCatanPhoto) {
        statements.push(db.prepare("INSERT INTO account_catan_photos (account_id, shared_at) VALUES (?, ?) ON CONFLICT(account_id) DO NOTHING")
          .bind(id, Date.now()));
      }
      if (body.visibility !== undefined) {
        const visibility = body.visibility;
        if (!visibility || typeof visibility !== "object" || !("avatar" in visibility) || typeof visibility.avatar !== "boolean") {
          return fail("Überprüfe die Freigabe für die Rangliste.");
        }
        const publish = "leaderboard" in visibility ? visibility.leaderboard : undefined;
        if ((publish !== undefined && typeof publish !== "boolean") || (visibility.avatar && (publish === false || !body.avatar))) {
          return fail("Überprüfe die Freigabe für die Rangliste.");
        }
        const now = Date.now();
        const photoDate = visibility.avatar ? now : null;
        if (publish === true) {
          statements.push(db.prepare(`INSERT INTO account_public_profiles (account_id, published_at, avatar_published_at)
              VALUES (?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET avatar_published_at = excluded.avatar_published_at`)
              .bind(id, now, photoDate));
        } else if (publish === false) {
          statements.push(db.prepare("DELETE FROM account_public_profiles WHERE account_id = ?").bind(id));
        } else {
          // A photo change in another tab must never re-list an unlisted player.
          statements.push(db.prepare("UPDATE account_public_profiles SET avatar_published_at = ? WHERE account_id = ?").bind(photoDate, id));
        }
      }
      await db.batch(statements);
    } else if (body.action === "claim" || body.action === "skip") {
      await resolveGuestWins(request, id, body.action === "claim");
    } else return fail("Unbekannte Aktion.");
    return await accountResponse(request, session);
  } catch {
    return fail("Die Änderung konnte nicht gespeichert werden. Versuche es erneut.", 503);
  }
}
