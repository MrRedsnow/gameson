import { ensureSchema, getD1 } from "../../../../db";
import { acceptsJson, currentAccountId } from "../../../../lib/account-server";
import { fetchPhoto, providerPhoto } from "../../../../lib/provider-photo";

export const runtime = "edge";
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

// Keep provider URLs private and never send a player's cookies to the image host.
export async function POST(request: Request) {
  if (!acceptsJson(request)) return new Response(null, { status: 403, headers });
  try {
    await ensureSchema();
    const id = await currentAccountId(request);
    if (!id || id !== request.headers.get("X-Gameson-Account")) return new Response(null, { status: 403, headers });
    const pending = await getD1().prepare("SELECT provider, url FROM initial_photos WHERE account_id = ? AND expires_at > ?")
      .bind(id, Date.now()).first<{ provider: string; url: string }>();
    const url = pending && providerPhoto(pending.provider, pending.url);
    const photo = url && await fetchPhoto(url);
    if (photo) return new Response(photo, { headers });
  } catch { /* The player can still upload a photo if the provider is offline. */ }
  return new Response(null, { status: 404, headers });
}
