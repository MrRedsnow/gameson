// Only fetch the provider's own avatar paths. Never forward a user-supplied URL.
export function providerPhoto(provider: string, value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  if (provider === "google" && /^https:\/\/lh3\.googleusercontent\.com\/a-?\/[\w=-]+$/.test(value)) return value;
  if (provider === "steam") {
    if (/^https:\/\/avatars\.(?:(?:akamai|fastly|cloudflare)\.)?steamstatic\.com\/[a-f\d]{40}_full\.jpg$/.test(value)) return value;
    if (/^https:\/\/steamcdn-a\.akamaihd\.net\/steamcommunity\/public\/images\/avatars\/([a-f\d]{2})\/\1[a-f\d]{38}_full\.jpg$/.test(value)) return value;
  }
  return null;
}

const maxBytes = 2 * 1024 * 1024;
export async function fetchPhoto(url: string) {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(4500) });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (response.status !== 200 || !response.body || !type || !["image/jpeg", "image/png", "image/webp"].includes(type)
    || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  if (!total) return null;
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Blob([bytes], { type });
}
