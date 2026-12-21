import { env } from "cloudflare:workers";
import { base64url, createRemoteJWKSet, jwtVerify } from "jose";
import { ensureSchema, getD1 } from "../db";
import { requestOrigin } from "./request-origin";
import { providerPhoto } from "./provider-photo";
import type { Provider } from "./account";
import { signIn } from "./account-server";

type LoginSettings = {
  GAMESON_ORIGIN?: string;
  STEAM_WEB_API_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  APPLE_CLIENT_ID?: string;
  APPLE_CLIENT_SECRET?: string;
};

const CALLBACK = "/api/auth/callback";
const LOGIN_SECONDS = 600;
const CATAN_RETURN = /^\/catan(?:\?(?:(?:menu|create|join)=1|lobby=[A-Z0-9]{6}(?:&(?:join|overview)=1)?))?$/;
const STEAM_ENDPOINT = "https://steamcommunity.com/openid/login";
const OPENID = "http://specs.openid.net/auth/2.0";
const OIDC = {
  google: {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    keys: createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")),
  },
  apple: {
    authorize: "https://appleid.apple.com/auth/authorize",
    token: "https://appleid.apple.com/auth/token",
    issuer: "https://appleid.apple.com",
    keys: createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys")),
  },
};

function credentials(provider: "google" | "apple") {
  const settings = env as LoginSettings;
  const client_id = (provider === "google" ? settings.GOOGLE_CLIENT_ID : settings.APPLE_CLIENT_ID)?.trim();
  const client_secret = (provider === "google" ? settings.GOOGLE_CLIENT_SECRET : settings.APPLE_CLIENT_SECRET)?.trim();
  return client_id && client_secret ? { client_id, client_secret } : null;
}

function isLoopback(url: URL) {
  return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
}

function publicOrigin(request: Request) {
  const origin = requestOrigin(request);
  if (!origin) return null;
  const url = new URL(origin);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url))) return null;
  const configured = (env as LoginSettings).GAMESON_ORIGIN?.trim().replace(/\/$/, "");
  if (configured && configured !== url.origin) return null;
  return url.origin;
}

export function availableProviders(request: Request): Provider[] {
  const origin = publicOrigin(request);
  if (!origin) return [];
  const url = new URL(origin);
  const providers: Provider[] = ["steam"];
  if (credentials("google")) providers.push("google");
  if (credentials("apple") && !isLoopback(url) && /^[a-z\d.-]+\.[a-z][a-z\d-]+$/i.test(url.hostname)) providers.push("apple");
  return providers;
}

function redirect(location: string, ...cookies: string[]) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 303, headers });
}

function loginResult(target: string, status: "success" | "error") {
  return `${target || "/"}${target.includes("?") ? "&" : "?"}login=${status}`;
}

function cookieName(origin: string) {
  return origin.startsWith("https:") ? "__Host-gameson_login" : "gameson_login";
}

function loginCookie(origin: string, value: string) {
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return `${cookieName(origin)}=${value}; Max-Age=${value ? LOGIN_SECONDS : 0}; Path=/; HttpOnly; SameSite=Lax${secure}`;
}

const randomValue = () => base64url.encode(crypto.getRandomValues(new Uint8Array(32)));
async function digest(value: string) {
  return base64url.encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))));
}
const codeVerifier = (secret: string) => digest(`pkce|${secret}`);
const stateKey = (origin: string, state: string, cookie: string) => digest(`${origin}|${state}|${cookie}`);

async function canStartLogin(request: Request) {
  const ip = request.headers.get("x-real-ip") ?? request.headers.get("cf-connecting-ip") ?? "local";
  const key = await digest(`login|${ip}|${Math.floor(Date.now() / 60000)}`);
  const limit = await getD1().prepare("INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count")
    .bind(key, Date.now() + 120000).first<{ count: number }>();
  return limit && limit.count <= 30;
}

async function authorizationUrl(provider: Provider, origin: string, state: string, secret: string) {
  if (provider === "steam") {
    const endpoint = new URL(STEAM_ENDPOINT);
    endpoint.search = new URLSearchParams({
      "openid.ns": OPENID, "openid.mode": "checkid_setup", "openid.realm": `${origin}/`,
      "openid.return_to": `${origin}${CALLBACK}?state=${state}`,
      "openid.identity": `${OPENID}/identifier_select`, "openid.claimed_id": `${OPENID}/identifier_select`,
    }).toString();
    return endpoint;
  }
  const client = credentials(provider);
  if (!client) throw new Error("Missing credentials");
  const endpoint = new URL(OIDC[provider].authorize);
  const params = new URLSearchParams({
    client_id: client.client_id, redirect_uri: origin + CALLBACK, state,
    nonce: await digest(`nonce|${secret}`), response_type: "code",
  });
  if (provider === "google") {
    params.set("scope", "openid profile");
    params.set("code_challenge", await digest(await codeVerifier(secret)));
    params.set("code_challenge_method", "S256");
  } else {
    // No name or email scopes. A top-level GET preserves SameSite=Lax cookies on return.
    params.set("response_mode", "query");
  }
  endpoint.search = params.toString();
  return endpoint;
}

export async function beginSocialLogin(request: Request) {
  const params = new URL(request.url).searchParams;
  const targets = params.getAll("returnTo");
  const target = targets.length === 1 && CATAN_RETURN.test(targets[0]) ? targets[0] : "";
  const error = loginResult(target, "error");
  try {
    const origin = publicOrigin(request);
    const provider = params.get("provider") as Provider;
    if (!origin || !availableProviders(request).includes(provider) || request.headers.get("sec-fetch-site") === "cross-site") {
      return redirect(error);
    }
    await ensureSchema();
    if (!await canStartLogin(request)) return redirect(error);
    const state = randomValue();
    const secret = randomValue();
    const url = await authorizationUrl(provider, origin, state, secret);
    // Keep the optional lobby path out of provider URLs and bind it to this login.
    const cookie = secret + target;
    const key = await stateKey(origin, state, cookie);
    const db = getD1();
    const now = Date.now();
    await db.batch([
      db.prepare("DELETE FROM social_login_states WHERE expires_at <= ?").bind(now),
      db.prepare("INSERT INTO social_login_states (state_hash, provider, expires_at) VALUES (?, ?, ?)").bind(key, provider, now + LOGIN_SECONDS * 1000),
    ]);
    return redirect(url.href, loginCookie(origin, cookie));
  } catch {
    return redirect(error);
  }
}

async function postForm(url: string, body: URLSearchParams) {
  const response = await fetch(url, {
    method: "POST", redirect: "manual", body, signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  if (!response.ok) throw new Error("Provider unavailable");
  return response;
}

// Steam recommends GetPlayerSummaries. Its older public XML feed also works
// without a Web API key. Both are optional and only queried for a new profile.
async function steamPhoto(id: string) {
  try {
    const key = (env as LoginSettings).STEAM_WEB_API_KEY?.trim();
    const endpoint = key
      ? `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?steamids=${id}`
      : `https://steamcommunity.com/profiles/${id}/?xml=1`;
    const response = await fetch(endpoint, {
      headers: key ? { "x-webapi-key": key } : undefined,
      redirect: "manual", signal: AbortSignal.timeout(2500),
    });
    const maxBytes = 128 * 1024;
    if (response.status !== 200 || !response.body || Number(response.headers.get("content-length")) > maxBytes) {
      await response.body?.cancel();
      return null;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    if (key) {
      const player = JSON.parse(text)?.response?.players?.[0];
      return player?.steamid === id ? providerPhoto("steam", player.avatarfull) : null;
    }
    // Ignore markup inside display names and other user-controlled CDATA.
    // Read only two simple fields, without resolving XML entities or loading a DTD.
    const xml = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, value: string) => value.replace(/</g, "&lt;"));
    if (!xml.includes(`<steamID64>${id}</steamID64>`)) return null;
    return providerPhoto("steam", /<avatarFull>([^<]+)<\/avatarFull>/.exec(xml)?.[1].trim());
  } catch {
    return null;
  }
}

async function verifySteam(params: URLSearchParams, returnUrl: string) {
  const fields = new URLSearchParams();
  for (const [name, value] of params) {
    if (name.startsWith("openid.")) fields.append(name, value);
  }
  const claimed = fields.get("openid.claimed_id") ?? "";
  const id = /^https:\/\/steamcommunity\.com\/openid\/id\/([1-9]\d{16})$/.exec(claimed)?.[1];
  const signed = fields.get("openid.signed")?.split(",");
  const required = ["op_endpoint", "claimed_id", "identity", "return_to", "response_nonce", "assoc_handle"];
  const nonce = fields.get("openid.response_nonce") ?? "";
  const time = Date.parse(nonce.slice(0, 20));
  if (!id || fields.get("openid.identity") !== claimed || fields.get("openid.ns") !== OPENID
    || fields.get("openid.mode") !== "id_res" || fields.get("openid.op_endpoint") !== STEAM_ENDPOINT
    || fields.get("openid.return_to") !== returnUrl || !fields.get("openid.sig")
    || !required.every((name) => signed?.includes(name) && fields.get(`openid.${name}`))
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ/.test(nonce) || !Number.isFinite(time)
    || time > Date.now() + 60000 || time < Date.now() - LOGIN_SECONDS * 1000) return null;

  // The signed return_to includes the one-time state. Only Valve can confirm this assertion.
  fields.set("openid.mode", "check_authentication");
  const response = await postForm(STEAM_ENDPOINT, fields);
  if (!(await response.text()).split(/\r?\n/).includes("is_valid:true")) return null;
  return { subject: id, getPhoto: () => steamPhoto(id) };
}

async function verifyOidc(provider: "google" | "apple", code: string, origin: string, secret: string) {
  const client = credentials(provider);
  if (!client || !code) return null;
  const body = new URLSearchParams({ ...client, code, grant_type: "authorization_code", redirect_uri: origin + CALLBACK });
  if (provider === "google") body.set("code_verifier", await codeVerifier(secret));
  const config = OIDC[provider];
  const response = await postForm(config.token, body);
  const { id_token } = await response.json() as { id_token?: string };
  if (!id_token) return null;
  const { payload } = await jwtVerify(id_token, config.keys, {
    algorithms: ["RS256"], issuer: config.issuer, audience: client.client_id,
    requiredClaims: ["sub", "exp", "iat", "nonce"], maxTokenAge: "10m", clockTolerance: 5,
  });
  if (payload.nonce !== await digest(`nonce|${secret}`)) return null;
  if ((payload.azp !== undefined || Array.isArray(payload.aud)) && payload.azp !== client.client_id) return null;
  if (typeof payload.sub !== "string" || !/^[!-~]{1,255}$/.test(payload.sub)) return null;
  const picture = provider === "google" ? providerPhoto("google", payload.picture) : null;
  return { subject: payload.sub, getPhoto: picture ? async () => picture : undefined };
}

export async function finishSocialLogin(request: Request) {
  const origin = publicOrigin(request);
  if (!origin) return redirect("/?login=error");
  const params = new URL(request.url).searchParams;
  const state = params.get("state") ?? "";
  const prefix = cookieName(origin) + "=";
  const cookie = request.headers.get("cookie")?.split(/;\s*/).find((entry) => entry.startsWith(prefix))?.slice(prefix.length) ?? "";
  const secret = cookie.slice(0, 43);
  const target = cookie.slice(43);
  if (![secret, state].every((part) => /^[\w-]{43}$/.test(part)) || (target && !CATAN_RETURN.test(target))) {
    return redirect("/?login=error");
  }
  const clear = loginCookie(origin, "");
  let error = "/?login=error";
  try {
    await ensureSchema();
    const key = await stateKey(origin, state, cookie);
    // DELETE ... RETURNING consumes state atomically even for concurrent callbacks.
    const attempt = await getD1().prepare("DELETE FROM social_login_states WHERE state_hash = ? AND expires_at > ? RETURNING provider")
      .bind(key, Date.now()).first<{ provider: Provider }>();
    if (!attempt) return redirect("/?login=error");
    error = loginResult(target, "error");
    const { provider } = attempt;
    const names = [...params.keys()];
    if (!availableProviders(request).includes(provider) || params.has("error")
      || new Set(names).size !== names.length || [...params.values()].some((value) => /[\r\n]/.test(value))) {
      return redirect(error, clear);
    }
    const identity = provider === "steam"
      ? await verifySteam(params, `${origin}${CALLBACK}?state=${state}`)
      : await verifyOidc(provider, params.get("code") ?? "", origin, secret);
    if (identity) {
      const session = await signIn(request, provider, identity.subject, identity.getPhoto);
      return redirect(loginResult(target, "success"), clear, session);
    }
  } catch {
    // Provider errors can contain authorization codes. Keep them out of URLs and logs.
  }
  return redirect(error, clear);
}
