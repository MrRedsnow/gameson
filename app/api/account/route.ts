import { ensureSchema, getD1 } from "../../../db";
import { acceptsJson, accountDetails, currentAccountId, resolveGuestWins, signOut } from "../../../lib/account-server";
import { availableProviders } from "../../../lib/social-auth";

export const runtime = "edge";
const noCache = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers: noCache });

async function accountResponse(request: Request, id: string | null, clearCookie?: string) {
  const details = await accountDetails(request, id);
  const headers = new Headers(noCache);
  if (clearCookie) headers.set("Set-Cookie", clearCookie);
  return Response.json({ ...details, providers: availableProviders(request) }, { headers });
}

export async function GET(request: Request) {
  try {
    await ensureSchema();
    return await accountResponse(request, await currentAccountId(request));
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
    const id = await currentAccountId(request);
    if (!id) return fail("Bitte melde dich erneut an.", 401);
    // The browser session may have switched in a different tab since the dialog opened.
    if (body.accountId !== id) return fail("Das Konto hat gewechselt. Bitte lade die Seite neu.", 409);
    if (body.action === "logout") return await accountResponse(request, null, await signOut(request));
    if (body.action === "profile") {
      const name = typeof body.name === "string" ? body.name.normalize("NFKC").trim().replace(/\s+/gu, " ") : "";
      if (!name || name.length > 24 || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name)) {
        return fail("Gib einen Profilnamen mit 1 bis 24 Zeichen ein.");
      }
      if (!isAvatar(body.avatar)) return fail("Wähle ein gültiges Profilfoto.");
      await getD1().prepare("UPDATE accounts SET name = ?, avatar = ? WHERE id = ?").bind(name, body.avatar, id).run();
    } else if (body.action === "claim" || body.action === "skip") {
      await resolveGuestWins(request, id, body.action === "claim");
    } else return fail("Unbekannte Aktion.");
    return await accountResponse(request, id);
  } catch {
    return fail("Die Änderung konnte nicht gespeichert werden. Versuche es erneut.", 503);
  }
}
