import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import test, { after, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const root = new URL("../", import.meta.url);
const sql = new DatabaseSync(":memory:");
sql.exec(await readFile(new URL("drizzle/0016_catan_accounts.sql", root), "utf8"));
sql.exec("CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL)");
const env = {};
const logins = [];
const initialPhotos = [];
let newAccount;
const calls = [];
const originalFetch = globalThis.fetch;
const session = "account=example; Path=/; HttpOnly; Secure; SameSite=Lax";
const db = {
  prepare(query) {
    const statement = sql.prepare(query);
    return { bind: (...args) => ({ first: () => statement.get(...args), run: () => statement.run(...args) }) };
  },
  batch(statements) { return statements.map((stmt) => stmt.run()); },
};

// Exercise the real routes, migration, SQL and token validation. Replace only Worker
// bindings, external HTTP responses and the final handoff to account management.
globalThis.testSocial = { db, env, signIn: async (_request, provider, subject, getPhoto) => {
  logins.push({ provider, subject });
  if (newAccount) {
    initialPhotos.push(await getPhoto?.() ?? null);
    newAccount = false;
  }
  return session;
} };
const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(root), contents: `
    export { GET as begin } from "./app/api/auth/route";
    export { GET as finish } from "./app/api/auth/callback/route";
    export { availableProviders } from "./lib/social-auth";
  ` },
  bundle: true, write: false, platform: "node", format: "esm", minify: true,
  plugins: [{ name: "test-social", setup(builder) {
    builder.onResolve({ filter: /^(cloudflare:workers|\.\.\/db|\.\/account-server)$/ }, ({ path }) => ({ path, namespace: "mock" }));
    builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: `
      export const { env, signIn } = globalThis.testSocial;
      export const getD1 = () => globalThis.testSocial.db;
      export const ensureSchema = async () => {};
    ` }));
  } }],
});
const source = Buffer.from(outputFiles[0].contents).toString("base64");
const { begin, finish, availableProviders } = await import(`data:text/javascript;base64,${source}`);
const origin = "https://gameson.test";
const callback = `${origin}/api/auth/callback`;
const steam = "https://steamcommunity.com/openid/login";
const steamId = "76561198012345678";
const steamAvatar = `https://avatars.fastly.steamstatic.com/${"ab".repeat(20)}_full.jpg`;
const fakeCredentials = { GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret", APPLE_CLIENT_ID: "apple-id", APPLE_CLIENT_SECRET: "apple-secret" };
const { publicKey, privateKey } = await generateKeyPair("RS256");
const jwk = { ...await exportJWK(publicKey), kid: "test", alg: "RS256" };
let providerReply;
beforeEach(() => {
  sql.exec("DELETE FROM social_login_states; DELETE FROM rate_limits");
  calls.length = logins.length = initialPhotos.length = 0;
  newAccount = false;
  for (const key of Object.keys(env)) delete env[key];
  providerReply = () => { throw new Error("Unexpected request"); };
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), ...init });
    return providerReply(String(url), init);
  };
});
after(() => {
  sql.close();
  globalThis.fetch = originalFetch;
  delete globalThis.testSocial;
});

async function start(provider, { base = origin, headers = {}, returnTo } = {}) {
  const query = new URLSearchParams({ provider });
  if (returnTo !== undefined) query.set("returnTo", returnTo);
  const response = await begin(new Request(`${base}/api/auth?${query}`, { headers }));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const url = new URL(response.headers.get("location"));
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  return { url, params: url.searchParams, cookie: cookie.split(";")[0], fullCookie: cookie };
}
const send = (url, cookie) => finish(new Request(url, { headers: { cookie } }));
function rejected(response, location = "/?login=error") {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), location);
  assert.ok(!response.headers.getSetCookie().includes(session));
}
function accepted(response, location = "/?login=success") {
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), location);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.ok(response.headers.getSetCookie().includes(session));
  assert.match(response.headers.getSetCookie().join(" "), /Max-Age=0/);
}
function steamReturn({ params }) {
  const target = new URL(params.get("openid.return_to"));
  const fields = {
    ns: params.get("openid.ns"), mode: "id_res", op_endpoint: steam,
    return_to: target.href, assoc_handle: "fixture", sig: "fixture",
    signed: "op_endpoint,claimed_id,identity,return_to,response_nonce,assoc_handle",
    response_nonce: new Date().toISOString().slice(0, 19) + "Zfixture",
    claimed_id: `https://steamcommunity.com/openid/id/${steamId}`,
    identity: `https://steamcommunity.com/openid/id/${steamId}`,
  };
  for (const [key, value] of Object.entries(fields)) target.searchParams.set(`openid.${key}`, value);
  return target;
}

test("Nur verfügbare Anbieter und sichere Rücksprungziele, auch hinter nginx", async () => {
  assert.deepEqual(availableProviders(new Request(origin)), ["steam"]);
  env.GOOGLE_CLIENT_ID = "incomplete";
  rejected(await begin(new Request(`${origin}/api/auth?provider=google`)));
  rejected(await begin(new Request(`${origin}/api/auth?provider=unknown`)));
  rejected(await begin(new Request(`${origin}/api/auth?provider=steam`, { headers: { "sec-fetch-site": "cross-site" } })));
  Object.assign(env, fakeCredentials);
  assert.deepEqual(availableProviders(new Request(origin)), ["steam", "google", "apple"]);
  assert.deepEqual(availableProviders(new Request("http://gameson.test")), []);
  assert.deepEqual(availableProviders(new Request("http://localhost:3000")), ["steam", "google"]);
  assert.deepEqual(availableProviders(new Request("https://127.0.0.1")), ["steam", "google"]);
  const local = await start("steam", { base: "http://localhost:3000" });
  assert.match(local.params.get("openid.return_to"), /^http:\/\/localhost:3000\/api\/auth\/callback\?/);
  assert.doesNotMatch(local.fullCookie, /Secure/);
  env.GAMESON_ORIGIN = origin;
  assert.deepEqual(availableProviders(new Request("https://other.test")), []);
  const nginx = await start("steam", { base: "http://127.0.0.1:3000", headers: { host: "gameson.test", "x-forwarded-proto": "https" } });
  assert.equal(nginx.params.get("openid.realm"), origin + "/");
  assert.match(nginx.fullCookie, /^__Host-gameson_login=.*Secure/);
});

test("Catan kehrt zur Auswahl, Erstellung, Einladung oder belegten Lobby zurück, ohne den Code an Steam zu senden", async () => {
  providerReply = () => new Response("is_valid:true\n");
  for (const returnTo of [
    "/catan", "/catan?menu=1", "/catan?create=1", "/catan?join=1",
    "/catan?lobby=ABC123", "/catan?lobby=ABC123&join=1", "/catan?lobby=ABC123&overview=1",
  ]) {
    const login = await start("steam", { returnTo });
    assert.doesNotMatch(login.url.href, /catan|ABC123|returnTo/);
    const url = steamReturn(login);
    url.searchParams.set("returnTo", "https://other.test/");
    const expected = new URL(returnTo, origin);
    expected.searchParams.set("login", "success");
    accepted(await send(url, login.cookie), expected.pathname + expected.search);
    assert.doesNotMatch(calls.at(-1).body.toString(), /catan|ABC123|returnTo/);
  }
});

test("Unzulässige oder mehrdeutige Rücksprungziele führen zur Spieleübersicht", async () => {
  providerReply = () => new Response("is_valid:true\n");
  for (const returnTo of [
    "/", "//other.test", "https://other.test/catan", `${origin}/catan`, "/api/auth", "/catan/",
    "/catan#login", "/catan?lobby=abc123", "/catan?lobby=ABC12", "/catan?lobby=ABC1234",
    "/catan?lobby=ABC123&join=1&overview=1", "/catan?join=1&lobby=ABC123", "/catan?menu=2",
    "/catan?login=success", "/catan\r\nSet-Cookie: x=1", "%2Fcatan%3Fmenu%3D1",
  ]) {
    const login = await start("steam", { returnTo });
    accepted(await send(steamReturn(login), login.cookie));
  }
  rejected(await begin(new Request(`${origin}/api/auth?provider=unknown&returnTo=/catan&returnTo=/catan%3Fmenu%3D1`)));
});

test("Der Rücksprung gehört zum Anmeldeversuch und kann nicht per Cookie ersetzt werden", async () => {
  const target = "/catan?lobby=ABC123";
  const login = await start("steam", { returnTo: target });
  const url = steamReturn(login);
  for (const replacement of ["", "/catan?lobby=ABC124", "//other.test"]) {
    rejected(await send(url, login.cookie.replace(target, replacement)));
  }
  assert.equal(calls.length, 0);
  providerReply = () => new Response("is_valid:true\n");
  accepted(await send(url, login.cookie), target + "&login=success");
  rejected(await send(url, login.cookie));
});

test("Abbruch und Fehler führen mit login=error zum bestätigten Catan-Ziel zurück", async () => {
  rejected(await begin(new Request(`${origin}/api/auth?provider=unknown&returnTo=%2Fcatan`)), "/catan?login=error");
  const login = await start("steam", { returnTo: "/catan?lobby=ABC123" });
  const url = steamReturn(login);
  url.searchParams.set("openid.mode", "cancel");
  rejected(await send(url, login.cookie), "/catan?lobby=ABC123&login=error");
  Object.assign(env, fakeCredentials);
  for (const provider of ["google", "apple"]) {
    const attempt = await start(provider, { returnTo: "/catan?lobby=ABC123&join=1" });
    assert.doesNotMatch(attempt.url.href, /catan|ABC123|returnTo/);
    const callbackUrl = `${callback}?state=${attempt.params.get("state")}&error=access_denied`;
    rejected(await send(callbackUrl, attempt.cookie), "/catan?lobby=ABC123&join=1&login=error");
  }
  assert.equal(calls.length, 0);
  const offline = await start("steam", { returnTo: "/catan?create=1" });
  providerReply = () => { throw new Error("offline"); };
  rejected(await send(steamReturn(offline), offline.cookie), "/catan?create=1&login=error");
  assert.equal(logins.length, 0);
});

test("Steam-ID erst nach Bestätigung von Valve, je Browser und Versuch höchstens einmal", async () => {
  const first = await start("steam");
  const other = await start("steam");
  assert.equal(first.url.origin + first.url.pathname, steam);
  assert.equal(first.params.get("openid.mode"), "checkid_setup");
  const url = steamReturn(first);
  rejected(await send(url, ""));
  rejected(await send(url, other.cookie));
  rejected(await send(url.href.replace(origin, "https://other.test"), first.cookie));
  assert.equal(calls.length, 0);
  providerReply = () => new Response("ns:http://specs.openid.net/auth/2.0\nis_valid:true\n");
  const results = await Promise.all([send(url, first.cookie), send(url, first.cookie)]);
  accepted(results.find((r) => r.headers.get("location").endsWith("success")));
  rejected(results.find((r) => r.headers.get("location").endsWith("error")));
  assert.deepEqual(logins, [{ provider: "steam", subject: steamId }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, steam);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].redirect, "manual");
  assert.equal(calls[0].body.get("openid.mode"), "check_authentication");
  assert.equal(calls[0].body.has("state"), false);
});

test("Steam lehnt manipulierte, veraltete, abgebrochene und unbestätigte Antworten ab", async () => {
  newAccount = true;
  for (const [field, value] of [
    ["mode", "cancel"], ["return_to", callback], ["signed", "op_endpoint,return_to"],
    ["identity", "https://steamcommunity.com/openid/id/76561198000000000"],
    ["response_nonce", "2020-01-01T00:00:00Zold"], ["op_endpoint", "https://other.test"],
  ]) {
    const login = await start("steam");
    const url = steamReturn(login);
    url.searchParams.set(`openid.${field}`, value);
    rejected(await send(url, login.cookie));
  }
  const duplicate = await start("steam");
  const url = steamReturn(duplicate);
  url.searchParams.append("openid.mode", "id_res");
  rejected(await send(url, duplicate.cookie));
  const expired = await start("steam");
  sql.exec("UPDATE social_login_states SET expires_at = 0");
  rejected(await send(steamReturn(expired), expired.cookie));
  assert.equal(calls.length, 0);
  const denied = await start("steam");
  providerReply = () => new Response("is_valid:false\n");
  rejected(await send(steamReturn(denied), denied.cookie));
  rejected(await send(steamReturn(denied), denied.cookie));
  assert.equal(calls.length, 1);
  assert.equal(logins.length, 0);
  assert.equal(initialPhotos.length, 0);
});

async function steamSignIn() {
  const login = await start("steam");
  accepted(await send(steamReturn(login), login.cookie));
}

test("Steam lädt beim ersten Login ohne Schlüssel nur das passende öffentliche Profilfoto", async () => {
  newAccount = true;
  const xml = `<profile><steamID64>${steamId}</steamID64>
    <steamID><![CDATA[<avatarFull>https://other.test/avatar.jpg</avatarFull>]]></steamID>
    <avatarFull><![CDATA[${steamAvatar}]]></avatarFull></profile>`;
  providerReply = (url) => url === steam ? new Response("is_valid:true") : new Response(xml);
  await steamSignIn();
  await steamSignIn();
  assert.deepEqual(initialPhotos, [steamAvatar]);
  assert.deepEqual(calls.map(({ url }) => url), [steam, `https://steamcommunity.com/profiles/${steamId}/?xml=1`, steam]);
  assert.equal(calls[1].redirect, "manual");
  assert.equal(calls[1].headers, undefined);
  assert.ok(calls[1].signal instanceof AbortSignal);
});

test("Steam Web API erhält den optionalen Schlüssel nur im Header und nur beim ersten Login", async () => {
  newAccount = true;
  env.STEAM_WEB_API_KEY = "fixture-secret";
  providerReply = (url) => url === steam ? new Response("is_valid:true")
    : Response.json({ response: { players: [{ steamid: steamId, avatarfull: steamAvatar }] } });
  await steamSignIn();
  await steamSignIn();
  assert.deepEqual(initialPhotos, [steamAvatar]);
  assert.deepEqual(calls.map(({ url }) => url), [steam, `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?steamids=${steamId}`, steam]);
  assert.equal(calls[1].headers["x-webapi-key"], env.STEAM_WEB_API_KEY);
  assert.equal(calls[1].redirect, "manual");
});

test("Fehlende, zu große, fremde oder nicht erreichbare Steam-Fotos blockieren die Anmeldung nicht", async () => {
  for (const [key, reply] of [
    ["", () => new Response("<profile/>")],
    ["", () => new Response(`<steamID64>76561198000000000</steamID64><avatarFull>${steamAvatar}</avatarFull>`)],
    ["", () => new Response(`<steamID64>${steamId}</steamID64><avatarFull>https://other.test/a.jpg</avatarFull>`)],
    ["", () => new Response("x".repeat(131073) + `<steamID64>${steamId}</steamID64><avatarFull>${steamAvatar}</avatarFull>`)],
    ["", () => Response.redirect("https://other.test/")],
    ["", () => { throw new DOMException("timeout", "TimeoutError"); }],
    ["key", () => Response.json({ response: { players: [{ steamid: "other", avatarfull: steamAvatar }] } })],
    ["key", () => Response.json({ response: { players: [{ steamid: steamId, avatarfull: "https://other.test/a.jpg" }] } })],
    ["key", () => new Response("invalid JSON")],
    ["key", () => new Response("", { status: 403 })],
  ]) {
    newAccount = true;
    env.STEAM_WEB_API_KEY = key;
    providerReply = (url) => url === steam ? new Response("is_valid:true") : reply();
    await steamSignIn();
    assert.equal(initialPhotos.at(-1), null);
    assert.equal(calls.length, initialPhotos.length * 2);
  }
});

async function oidc(provider, overrides = {}, key = privateKey) {
  Object.assign(env, fakeCredentials);
  const login = await start(provider);
  const issuer = provider === "google" ? "https://accounts.google.com" : "https://appleid.apple.com";
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    sub: "stable.id", aud: `${provider}-id`, nonce: login.params.get("nonce"), iss: issuer, iat: now, exp: now + 300,
    ...overrides,
  };
  const id_token = await new SignJWT(payload).setProtectedHeader({ alg: "RS256", kid: jwk.kid }).sign(key);
  providerReply = (_url, init) => init.method === "GET" ? Response.json({ keys: [jwk] }) : Response.json({ id_token });
  const url = new URL(callback);
  url.searchParams.set("state", login.params.get("state"));
  url.searchParams.set("code", "one-time-code");
  return { ...login, response: await send(url, login.cookie) };
}

for (const provider of ["google", "apple"]) {
  test(`${provider} prüft den signierten ID-Token und verwendet nur sub`, async () => {
    const { response, params, url } = await oidc(provider);
    accepted(response);
    assert.deepEqual(logins, [{ provider, subject: "stable.id" }]);
    assert.equal(params.get("redirect_uri"), callback);
    assert.equal(params.get("response_type"), "code");
    assert.equal(params.has("client_secret"), false);
    const [post, keys] = calls;
    assert.equal(post.method, "POST");
    assert.equal(post.body.get("client_secret"), `${provider}-secret`);
    assert.equal(post.body.get("code"), "one-time-code");
    if (provider === "google") {
      assert.equal(url.origin, "https://accounts.google.com");
      assert.equal(post.url, "https://oauth2.googleapis.com/token");
      assert.equal(keys.url, "https://www.googleapis.com/oauth2/v3/certs");
      assert.equal(params.get("scope"), "openid profile");
      assert.equal(params.get("code_challenge_method"), "S256");
      assert.equal(params.get("code_challenge"), createHash("sha256").update(post.body.get("code_verifier")).digest("base64url"));
    } else {
      assert.equal(url.origin, "https://appleid.apple.com");
      assert.equal(post.url, "https://appleid.apple.com/auth/token");
      assert.equal(keys.url, "https://appleid.apple.com/auth/keys");
      assert.equal(params.has("scope"), false);
      assert.equal(params.get("response_mode"), "query");
    }
  });
}

test("Falsche Nonce, Zielgruppe, Signatur oder Identität erlauben keine Anmeldung", async () => {
  for (const claims of [{ nonce: "other" }, { iss: "https://other.test" }, { aud: "other" }, { exp: 1 }, { sub: "" }, { azp: "other" }]) {
    rejected((await oidc("google", claims)).response);
  }
  const wrongKey = await generateKeyPair("RS256");
  rejected((await oidc("apple", {}, wrongKey.privateKey)).response);
  assert.equal(logins.length, 0);
});

test("Nur das geprüfte Google-Token kann ein Google-Profilfoto liefern", async () => {
  const picture = "https://lh3.googleusercontent.com/a-/fixture=s96-c";
  newAccount = true;
  rejected((await oidc("google", { picture, nonce: "invalid" })).response);
  assert.equal(initialPhotos.length, 0);
  accepted((await oidc("google", { picture })).response);
  for (const value of [undefined, "https://other.test/a/test", "http://lh3.googleusercontent.com/a/test", steamAvatar]) {
    newAccount = true;
    accepted((await oidc("google", { picture: value })).response);
  }
  newAccount = true;
  accepted((await oidc("apple", { picture })).response);
  assert.deepEqual(initialPhotos, [picture, null, null, null, null, null]);
  assert.ok(calls.every(({ url }) => !url.includes("googleusercontent.com")));
});
