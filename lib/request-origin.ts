// The Ubuntu reverse proxy terminates TLS and overwrites Host and X-Forwarded-Proto.
export function requestOrigin(request: Request) {
  const url = new URL(request.url);
  if (url.protocol === "http:" && request.headers.get("x-forwarded-proto") === "https") {
    const host = request.headers.get("host") ?? url.host;
    if (!/^[\w.[\]:-]+$/.test(host)) return null;
    try { return new URL(`https://${host}`).origin; } catch { return null; }
  }
  return url.origin;
}
