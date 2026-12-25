import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { COSTS, createCatanGame, legalCities, legalRoads, legalSettlements } from "../lib/catan.ts";
import { submitCatanMapVote } from "../lib/catan-map-vote-client.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(root, `.wrangler/test-artifacts/catan-api-${process.pid}.cjs`);
const db = new DatabaseSync(":memory:");
db.exec(await readFile(resolve(root, "drizzle/0007_catan.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0008_catan_nearby.sql"), "utf8"));
const legacySession = { lobbyId: "LEGACY", token: "a".repeat(64) };
const legacyHost = { id: "legacy-host", name: "Alex", tokenHash: createHash("sha256").update(legacySession.token).digest("hex") };
db.prepare("INSERT INTO catan_lobbies (id, name, normalized_name, host_player_id, target_points, members, revision, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
  .run(legacySession.lobbyId, "Alte Lobby", "alte lobby", legacyHost.id, 12, JSON.stringify([legacyHost]), 1, Date.now(), Date.now());
db.exec(await readFile(resolve(root, "drizzle/0012_catan_player_mode.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0013_catan_island_size.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0014_catan_map_theme.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0015_catan_time_of_day.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0016_catan_accounts.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0017_initial_photos.sql"), "utf8"));
const oldSeats = [legacyHost, { id: "another-seat", name: "Chris", tokenHash: "unavailable" }];
const oldGame = createCatanGame(oldSeats);
delete oldGame.statistics;
db.prepare("INSERT INTO catan_lobbies (id, name, normalized_name, host_player_id, members, game, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
  .run("OLD123", "Alte Partie", "alte partie", legacyHost.id, JSON.stringify(oldSeats), JSON.stringify(oldGame), Date.now(), Date.now());
db.exec(await readFile(resolve(root, "drizzle/0018_privacy.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0019_catan_online.sql"), "utf8"));
db.exec(await readFile(resolve(root, "drizzle/0020_catan_photos.sql"), "utf8"));
db.exec("CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires_at INTEGER NOT NULL)");
// Use actual SQLite and the real HTTP handlers. Only the Workers binding is
// replaced, so CAS, constraints, projection and request validation are exercised.
globalThis.catanTestDB = {
  async batch(statements) { return Promise.all(statements.map((statement) => statement.all())); },
  prepare(sql) {
    function prepared(args = []) {
      return { bind: (...values) => prepared(values),
        async first() { return db.prepare(sql).get(...args) ?? null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { const result = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(result.changes) } }; },
      };
    }
    return prepared();
  },
};
const publications = [];
const publicationRetries = [];
const liveRooms = new Map();
let publicationFailures = 0;
globalThis.catanTestLiveBinding = {
  idFromName: (id) => id,
  get: (id) => ({ async fetch(url, options) {
    if (new URL(url).pathname === "/presence") {
      return liveRooms.get(id)?.fetch(new Request(url, options)) ?? new Response(null, { status: 404 });
    }
    if (publicationFailures > 0) { publicationFailures--; throw new Error("transport unavailable"); }
    publications.push(JSON.parse(options.body));
    return new Response(null, { status: 204 });
  } }),
};
globalThis.catanTestWaitUntil = (promise) => publicationRetries.push(promise);
await mkdir(resolve(root, ".wrangler/test-artifacts"), { recursive: true });
await build({ stdin: { resolveDir: root, contents: `
    export { GET, POST } from "./app/api/catan/route";
    export { CatanLobbyLive } from "./worker/catan-lobby-live";
    export { GET as leaderboard } from "./app/api/catan/leaderboard/route";
    export { GET as profile, POST as update } from "./app/api/account/route";
    export { POST as photo } from "./app/api/account/photo/route";
    export { signIn } from "./lib/account-server";
  ` }, outfile: out, bundle: true, platform: "node", format: "cjs", logLevel: "silent",
  plugins: [{ name: "d1-test", setup(build) {
    build.onResolve({ filter: /^(?:\.\.\/)+db$/ }, () => ({ path: "db", namespace: "test" }));
    build.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare", namespace: "test" }));
    build.onLoad({ filter: /.*/, namespace: "test" }, ({ path }) => ({ contents: path === "db" ? "export const getD1=()=>globalThis.catanTestDB; export const ensureSchema=async()=>{};" : "export const env={get CATAN_LIVE(){return globalThis.catanTestLiveBinding}}; export const waitUntil=(promise)=>globalThis.catanTestWaitUntil(promise);", loader: "js" }));
  } }],
});
const { GET, POST, profile, update, signIn, leaderboard, photo, CatanLobbyLive } = createRequire(import.meta.url)(out);
globalThis.WebSocketRequestResponsePair = class {};
after(async () => { await Promise.allSettled(publicationRetries); db.close(); delete globalThis.catanTestDB; delete globalThis.catanTestLiveBinding; delete globalThis.catanTestWaitUntil; delete globalThis.WebSocketRequestResponsePair; await rm(out, { force: true }); });

// Model a hibernation wake-up: only the socket attachment and the last
// automatic ping response survive. The Worker must verify the seat against D1.
function socketSeat({ lobbyId, token }) {
  const { members, revision } = db.prepare("SELECT members, revision FROM catan_lobbies WHERE id = ?").get(lobbyId);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const memberId = JSON.parse(members).find(member => member.tokenHash === tokenHash).id;
  return { lobbyId, memberId, tokenHash, revision };
}
function connectedPlayer(session) {
  const seat = socketSeat(session);
  const socket = { readyState: WebSocket.OPEN, deserializeAttachment: () => seat, ping: new Date() };
  liveRooms.set(seat.lobbyId, new CatanLobbyLive({
    getWebSockets: () => [socket], setWebSocketAutoResponse() {},
    getWebSocketAutoResponseTimestamp: () => socket.ping,
  }, { DB: globalThis.catanTestDB }));
  return socket;
}
let requestId = 0;
// Every request comes from its own address unless a test models one shared network.
async function post(body, session, ip = `test-${++requestId}`, cookie = "") {
  const response = await POST(new Request("https://gameson.test/api/catan", { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": ip, cookie, ...(session ? { authorization: `Bearer ${session.token}` } : {}) }, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json(), headers: response.headers };
}
async function get(session, ip = `test-${++requestId}`) { const response = await GET(new Request(`https://gameson.test/api/catan?lobby=${session.lobbyId}`, { headers: { authorization: `Bearer ${session.token}`, "cf-connecting-ip": ip } })); return { status: response.status, body: await response.json() }; }
async function nearby(ip) { const response = await GET(new Request("https://gameson.test/api/catan?nearby=1", { headers: { "cf-connecting-ip": ip } })); return { status: response.status, body: await response.json() }; }
async function watchRequest(query, session, extraHeaders = {}) {
  const headers = { "cf-connecting-ip": `test-${++requestId}`, ...(session ? { authorization: `Bearer ${session.token}` } : {}), ...extraHeaders };
  const response = await GET(new Request(`https://gameson.test/api/catan?${new URLSearchParams(query)}`, { headers }));
  return { status: response.status, body: response.status === 304 ? await response.text() : await response.json(), headers: response.headers };
}
async function create(name, points, ip) { const r = await post({ action: "create", name, playerName: "Anna", targetPoints: points }, undefined, ip); assert.equal(r.status, 200); return r.body; }
async function join(code, name, ip) { return post({ action: "join", code, playerName: name }, undefined, ip); }
async function command(session, action, extra = {}, ip) { const { body } = await get(session, ip); return post({ action, lobbyId: session.lobbyId, revision: body.lobby.revision, ...extra }, session, ip); }

function confirmed(response) {
  assert.equal(response.status, 200, response.body.error);
  return response.body;
}

async function voteTogether(players, initial, accepts, ip) {
  return Promise.all(players.map(async (person, index) => {
    let current = confirmed(await get(person.session, ip));
    const move = { type: "map_vote", mapId: initial.game.mapVote.id, accept: accepts(index) };
    let attempts = 0;
    const outcome = await submitCatanMapVote(move, initial.game.id, {
      readState: () => current,
      async submit(revision) {
        attempts++;
        const response = await post({ action: "move", lobbyId: person.session.lobbyId, revision, move }, person.session, ip);
        if (response.status !== 200) throw Object.assign(new Error(response.body.error), { status: response.status });
        current = response.body.state;
        return current;
      },
      async refresh() { current = confirmed(await get(person.session, ip)); },
      isConflict: (error) => error.status === 409,
    });
    assert.ok(outcome);
    return attempts;
  }));
}

test("Catan-Lobby: Standard 12, einstellbar, Beitritt per Name/Code, maximal vier", async () => {
  const a = await create("Viererspiel"); assert.equal(a.state.lobby.targetPoints, 12); assert.equal(a.state.members.length, 1);
  assert.equal((await command(a.session, "start")).status, 400);
  assert.equal((await command(a.session, "settings", { targetPoints: 10, playerMode: "3-4" })).body.state.lobby.targetPoints, 10);
  const b = (await join("viererspiel", "Ben")).body; assert.equal(b.state.members.length, 2);
  assert.equal((await command(b.session, "settings", { targetPoints: 15 })).status, 403);
  assert.equal((await command(b.session, "start")).status, 403);
  assert.equal((await join(a.session.lobbyId, " anna ")).status, 409);
  assert.equal((await join(a.session.lobbyId.toLowerCase(), "Clara")).status, 200);
  const last = await Promise.all([join(a.session.lobbyId, "David"), join(a.session.lobbyId, "Eva")]);
  assert.deepEqual(last.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await get(a.session)).body.members.length, 4);
  const start = await command(a.session, "start"); assert.equal(start.status, 200); assert.equal(start.body.state.game.targetPoints, 10);
  assert.equal(start.body.state.game.phase, "map_vote"); assert.equal(start.body.state.game.mapVote.hostPlayerId, a.state.me.id);
  assert.equal((await command(a.session, "settings", { targetPoints: 12 })).status, 400);
  assert.equal((await join(a.session.lobbyId, "Fred")).status, 409);
  assert.equal((await command(a.session, "reset")).status, 400);
});

test("zu zweit startet die kleine Insel automatisch und manuell, bei Gleichstand entscheidet die Spielleitung", async () => {
  for (const mode of ["auto", "3-4"]) {
    const host = await create(`Zweierpartie ${mode}`);
    if (mode !== "auto") confirmed(await command(host.session, "settings", { playerMode: mode }));
    assert.equal((await command(host.session, "start")).status, 400);
    const guest = confirmed(await join(host.session.lobbyId, "Ben"));
    const started = confirmed(await command(host.session, "start")).state;
    assert.equal(started.game.players.length, 2);
    assert.equal(started.game.board.hexes.length, 19);
    await voteTogether([host, guest], started, (index) => index === 0);
    const move = { type: "resolve_map_tie", mapId: started.game.mapVote.id, accept: true };
    assert.equal((await command(guest.session, "move", { move })).status, 400);
    const resolved = confirmed(await command(host.session, "move", { move })).state;
    assert.equal(resolved.game.phase, "setup_settlement");
    assert.equal(confirmed(await get(guest.session)).game.phase, "setup_settlement");
  }
});

test("after hibernation reactions recheck player tokens, bound bursts per seat and stop on a finished game", async () => {
  const host = await create("Reaktionen nach Pause");
  const { lobbyId } = host.session;
  const guest = confirmed(await join(lobbyId, "Ben"));
  const { game } = confirmed(await command(host.session, "start")).state;
  const seat = socketSeat(host.session);
  const peer = socketSeat(guest.session);
  const socket = attachment => {
    const messages = [];
    return { readyState: WebSocket.OPEN, deserializeAttachment: () => attachment, messages,
      send(data) { messages.push(JSON.parse(data)); } };
  };
  const origin = socket(seat), tab = socket(seat), receiver = socket(peer);
  const expired = socket({ ...seat, tokenHash: peer.tokenHash });
  let queries = 0;
  const DB = { prepare(sql) { queries++; return globalThis.catanTestDB.prepare(sql); } };
  const wake = () => new CatanLobbyLive({
    getWebSockets: () => [origin, tab, receiver, expired], setWebSocketAutoResponse() {},
  }, { DB });
  const room = wake();
  const message = JSON.stringify({ type: "reaction", gameId: game.id, reaction: "pleading" });
  await room.webSocketMessage(expired, message);
  assert.equal(receiver.messages.length, 0);
  for (let i = 0; i < 80; i++) await room.webSocketMessage(i % 2 ? origin : tab, message);
  assert.equal(queries, 1, "Only the cold wake reads the lobby.");
  assert.ok(receiver.messages.length >= 8 && receiver.messages.length < 32);
  assert.equal(expired.messages.length, 0);
  const received = receiver.messages.length;
  db.prepare("UPDATE catan_lobbies SET game = json_set(game, '$.phase', 'finished') WHERE id = ?").run(lobbyId);
  await wake().webSocketMessage(origin, message);
  assert.equal(receiver.messages.length, received);
});

test("concurrent HTTP refreshes settle an expired attempt once if the live alarm was missed", async () => {
  const host = await create("Mogeln ohne Live-Verbindung");
  const { lobbyId } = host.session;
  const participants = [host, confirmed(await join(lobbyId, "Ben")), confirmed(await join(lobbyId, "Clara"))];
  const started = confirmed(await command(host.session, "start")).state;
  await voteTogether(participants, started, () => true);
  const { game } = confirmed(await get(host.session));
  const actor = participants.find((person) => person.state.me.id === game.players[game.currentPlayer].id);
  assert.equal((await command(actor.session, "move", { move: { type: "cheat", resources: { wood: 2 } } })).status, 400);
  const move = { type: "cheat", resources: { wood: 1 } };
  const first = confirmed(await command(actor.session, "move", { move })).state.game;
  const other = participants.find((person) => person !== actor);
  const report = { type: "catch_cheat", attemptId: first.pendingCheat.id };
  const caught = confirmed(await command(other.session, "move", { move: report })).state.game;
  assert.equal(caught.cheatPenalty, undefined, "An empty hand requires no payment.");
  assert.deepEqual(caught.bank, game.bank);
  const attempt = confirmed(await command(actor.session, "move", { move })).state;
  assert.equal(attempt.game.pendingCheat.resources, undefined);
  assert.deepEqual(attempt.game.bank, game.bank);
  db.prepare("UPDATE catan_lobbies SET game = json_set(game, '$.pendingCheat.expiresAt', ?) WHERE id = ?").run(Date.now() - 1, lobbyId);

  const before = publications.length;
  const results = await Promise.all(participants.map(({ session }) => get(session)));
  for (const response of results) {
    const state = confirmed(response);
    assert.equal(state.lobby.revision, attempt.lobby.revision + 1);
    assert.equal(state.game.pendingCheat, undefined);
    assert.equal(state.game.bank.wood, game.bank.wood - 1);
    assert.equal(state.game.me.resources.wood, state.me.id === actor.state.me.id ? 1 : 0);
  }
  assert.equal(publications.length, before + 1);
  assert.equal(confirmed(await get(actor.session)).game.me.resources.wood, 1);
});

test("a new lobby uses winter and the host can set a shared map theme", async () => {
  const host = await create("Gemeinsames Kartendesign");
  assert.equal(host.state.lobby.mapTheme, "winter");
  const guest = confirmed(await join(host.session.lobbyId, "Ben"));
  const third = confirmed(await join(host.session.lobbyId, "Clara"));
  assert.equal(guest.state.lobby.mapTheme, "winter");

  assert.equal((await command(guest.session, "settings", { mapTheme: "classic" })).status, 403);
  for (const invalid of [null, true, "summer"]) {
    assert.equal((await command(host.session, "settings", { mapTheme: invalid })).status, 400);
  }
  const classic = confirmed(await command(host.session, "settings", { mapTheme: "classic" })).state;
  assert.equal(classic.lobby.revision, third.state.lobby.revision + 1);
  assert.equal(classic.lobby.mapTheme, "classic");
  assert.equal(publications.at(-1).lobby.map_theme, "classic");
  assert.equal(confirmed(await get(guest.session)).lobby.mapTheme, "classic");

  const started = confirmed(await command(host.session, "start")).state;
  assert.equal(started.lobby.mapTheme, "classic");
  const winter = confirmed(await command(host.session, "settings", { mapTheme: "winter" })).state;
  assert.equal(winter.lobby.mapTheme, "winter");
  assert.deepEqual(winter.game, started.game);
});

test("the public clock and lobby snapshots provide uncached server time without changing revisions", async () => {
  const before = Date.now();
  const clock = await watchRequest({ clock: "1" });
  const { serverNow } = confirmed(clock);
  assert.equal(clock.headers.get("cache-control"), "no-store");
  assert.ok(serverNow >= before && serverNow <= Date.now());
  assert.deepEqual(clock.body, { serverNow });

  const host = await create("Inseluhr");
  const current = confirmed(await get(host.session));
  assert.ok(host.state.serverNow >= serverNow && current.serverNow >= host.state.serverNow);
  assert.equal(current.lobby.revision, host.state.lobby.revision);
});

test("only the host sets the 3D time of day, independently of theme and gameplay", async () => {
  const host = await create("Sonnenuntergang");
  const lobby = host.session.lobbyId;
  assert.equal(host.state.lobby.timeOfDay, "auto");
  const guest = confirmed(await join(lobby, "Ben"));
  assert.equal((await command(guest.session, "settings", { timeOfDay: "night" })).status, 403);
  for (const invalid of [null, true, "dawn", 12]) {
    assert.equal((await command(host.session, "settings", { timeOfDay: invalid })).status, 400);
  }
  const morning = confirmed(await command(host.session, "settings", { timeOfDay: "morning", spectatorsAllowed: true })).state;
  assert.equal(morning.lobby.revision, guest.state.lobby.revision + 1);
  assert.equal(morning.lobby.timeOfDay, "morning");
  assert.equal(publications.at(-1).lobby.time_of_day, "morning");
  assert.equal(confirmed(await get(guest.session)).lobby.timeOfDay, "morning");
  const started = confirmed(await command(host.session, "start")).state;
  assert.equal(started.lobby.timeOfDay, "morning");
  for (const timeOfDay of ["noon", "evening", "night", "auto"]) {
    const updated = confirmed(await command(host.session, "settings", { timeOfDay })).state;
    assert.equal(updated.lobby.timeOfDay, timeOfDay);
    assert.equal(updated.lobby.mapTheme, started.lobby.mapTheme);
    assert.deepEqual(updated.game, started.game);
    const spectator = confirmed(await watchRequest({ lobby, spectate: started.game.id }));
    assert.equal(spectator.lobby.timeOfDay, timeOfDay);
    assert.ok(spectator.serverNow >= updated.serverNow && spectator.serverNow <= Date.now());
  }
});

test("saved color wishes enter the lobby on create and join and survive the next round", async () => {
  const host = confirmed(await post({ action: "create", name: "Lieblingsfarben", playerName: "Anna", preferredColor: 0 }));
  const code = host.session.lobbyId;
  assert.equal(host.state.lobby.revision, 1);
  assert.equal(host.state.members[0].preferredColor, 0);
  const guest = confirmed(await post({ action: "join", code, playerName: "Ben", preferredColor: 7 }));
  assert.equal(guest.state.lobby.revision, 2);
  assert.deepEqual(guest.state.members.map(({ preferredColor }) => preferredColor), [0, 7]);
  confirmed(await post({ action: "join", code, playerName: "Clara", preferredColor: null }));
  const waiting = confirmed(await join(code, "David")).state;
  assert.deepEqual(waiting.members.map(({ preferredColor }) => preferredColor), [0, 7, undefined, undefined]);

  const started = confirmed(await command(host.session, "start")).state;
  const colors = new Map(started.game.players.map(({ id, color }) => [id, color]));
  assert.equal(colors.get(host.state.me.id), 0);
  assert.equal(colors.get(guest.state.me.id), 7);
  const stored = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(code).game);
  stored.phase = "finished";
  stored.winner = host.state.me.id;
  db.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").run(JSON.stringify(stored), code);
  const reset = confirmed(await command(host.session, "reset")).state;
  assert.deepEqual(reset.members, waiting.members);
});

test("invalid saved colors are rejected before creating or joining a lobby", async () => {
  const host = confirmed(await post({ action: "create", name: "Ohne Farbe", playerName: "Anna", preferredColor: null }));
  assert.equal(host.state.members[0].preferredColor, undefined);
  for (const preferredColor of [-1, 8, 1.5, "0", false]) {
    assert.equal((await post({ action: "create", name: "Ungültige Farbe", playerName: "Anna", preferredColor })).status, 400);
    assert.equal((await post({ action: "join", code: host.session.lobbyId, playerName: "Ben", preferredColor })).status, 400);
  }
  assert.equal(confirmed(await get(host.session)).lobby.revision, 1);
});

test("public color wishes survive concurrent lobby writes and are drawn once at launch", async () => {
  const host = await create("Farbwünsche");
  const guest = confirmed(await join(host.session.lobbyId, "Ben"));
  const third = confirmed(await join(host.session.lobbyId, "Clara"));
  const revision = third.state.lobby.revision;
  const players = [host, guest, third];
  const ids = players.map((player) => player.state.me.id);
  const wish = (player, preferredColor) => post({ action: "color", lobbyId: host.session.lobbyId, revision, preferredColor }, player.session);
  const pending = await Promise.all([wish(host, 6), wish(guest, 6), wish(third, 7)]);
  pending.forEach(confirmed);

  const waiting = confirmed(await get(guest.session));
  assert.deepEqual(waiting.members.map((member) => member.preferredColor), [6, 6, 7]);
  assert.equal(waiting.game, null);
  assert.ok(waiting.members.every((member) => !("tokenHash" in member)));
  for (const invalid of [undefined, -1, 8, 1.5, "6"]) assert.equal((await wish(guest, invalid)).status, 400);
  const cleared = confirmed(await wish(guest, null)).state;
  assert.deepEqual(cleared.members.map((member) => member.preferredColor), [6, undefined, 7]);
  assert.equal(confirmed(await wish(guest, null)).state.lobby.revision, cleared.lobby.revision);
  const red = confirmed(await wish(guest, 0)).state;
  assert.equal(red.members[1].preferredColor, 0);
  confirmed(await wish(guest, 6));

  const started = confirmed(await command(host.session, "start")).state;
  const colors = new Map(started.game.players.map((player) => [player.id, player.color]));
  assert.equal(started.game.phase, "map_vote");
  assert.equal(colors.get(ids[2]), 7);
  assert.equal([colors.get(ids[0]), colors.get(ids[1])].filter((color) => color === 6).length, 1);
  assert.equal(new Set(colors.values()).size, 3);
  assert.equal((await wish(guest, null)).status, 409);
  assert.deepEqual(confirmed(await get(guest.session)).game.players.map(({ id, color }) => [id, color]), [...colors]);
});

test("automatic lobbies follow the current roster and keep up to eight places open", async () => {
  const wlan = "203.0.113.56";
  const host = await create("Automatische Größe", 12, wlan);
  const code = host.session.lobbyId;
  assert.equal(host.state.lobby.playerMode, "auto");
  assert.equal(host.state.lobby.playerTier, "3-4");
  assert.equal(host.state.lobby.capacity, 8);

  const joined = [];
  const expectedTiers = ["3-4", "3-4", "3-4", "5-6", "5-6", "7-8", "7-8"];
  for (const [index, tier] of expectedTiers.entries()) {
    const guest = confirmed(await join(code, `Mitspielend ${index + 2}`, wlan));
    joined.push(guest);
    assert.equal(guest.state.lobby.playerTier, tier);
    assert.equal(guest.state.lobby.capacity, 8);
    assert.equal(publications.at(-1).revision, guest.state.lobby.revision);
    const waiting = confirmed(await nearby(wlan)).lobbies.filter(lobby => lobby.id === code);
    assert.deepEqual(waiting, index === 6 ? [] : [{ id: code, name: "Automatische Größe", player_count: index + 2, capacity: 8 }]);
  }
  assert.equal((await join(code, "Neunte Person", wlan)).status, 409);

  for (const [index, tier] of ["7-8", "5-6", "5-6", "3-4"].entries()) {
    const guest = joined.pop();
    assert.equal(confirmed(await command(guest.session, "leave", {}, wlan)).left, true);
    const reconnected = confirmed(await get(host.session, wlan));
    assert.equal(reconnected.lobby.playerTier, tier);
    assert.equal(reconnected.members.length, 7 - index);
  }
});

test("manual tiers enforce both seat limits and survive membership changes and host handoff", async () => {
  const host = await create("Manuelle Größe");
  const code = host.session.lobbyId;
  const earlyGuests = [];
  for (const name of ["Ben", "Clara", "David"]) earlyGuests.push(confirmed(await join(code, name)));
  const [nextHost] = earlyGuests;
  assert.equal((await command(nextHost.session, "settings", { playerMode: "7-8" })).status, 403);
  assert.equal((await command(host.session, "settings", { playerMode: "9-10" })).status, 400);
  const manual = confirmed(await command(host.session, "settings", { playerMode: "7-8" })).state;
  assert.equal(manual.lobby.playerMode, "7-8");
  assert.equal(manual.lobby.playerTier, "7-8");
  assert.equal(manual.lobby.capacity, 8);
  assert.equal((await command(host.session, "start")).status, 400);

  const fifth = confirmed(await join(code, "Eva"));
  assert.equal(fifth.state.lobby.playerTier, "7-8");
  assert.equal((await command(host.session, "settings", { playerMode: "3-4" })).status, 400);
  const unchanged = confirmed(await get(host.session));
  assert.deepEqual(unchanged, { ...fifth.state, me: host.state.me, serverNow: unchanged.serverNow });
  assert.equal(confirmed(await command(host.session, "leave")).left, true);
  assert.equal(confirmed(await command(fifth.session, "leave")).left, true);
  const handedOff = confirmed(await get(nextHost.session));
  assert.equal(handedOff.lobby.hostPlayerId, nextHost.state.me.id);
  assert.equal(handedOff.lobby.playerMode, "7-8");
  assert.equal(handedOff.members.length, 3);
  assert.equal((await command(nextHost.session, "start")).status, 400);

  const medium = confirmed(await command(nextHost.session, "settings", { playerMode: "5-6" })).state;
  assert.equal(medium.lobby.capacity, 6);
  for (const name of ["Finn", "Greta", "Hugo"]) assert.equal((await join(code, name)).status, 200);
  assert.equal((await join(code, "Siebte Person")).status, 409);
  const auto = confirmed(await command(nextHost.session, "settings", { playerMode: "auto" })).state;
  assert.equal(auto.lobby.playerTier, "5-6");
  assert.equal(auto.lobby.capacity, 8);
  const seventh = confirmed(await join(code, "Siebte Person"));
  assert.equal(seventh.state.lobby.playerTier, "7-8");
  const started = confirmed(await command(nextHost.session, "start")).state;
  assert.equal(started.game.playerTier, "7-8");
  assert.equal((await command(nextHost.session, "settings", { playerMode: "7-8" })).status, 400);
});

test("the host can choose a larger island for a small lobby and keep it on a reroll", async () => {
  const host = await create("Große Insel zu dritt");
  const guest = confirmed(await join(host.session.lobbyId, "Ben"));
  const third = confirmed(await join(host.session.lobbyId, "Clara"));
  assert.equal(host.state.lobby.islandSize, "auto");
  assert.equal(third.state.lobby.islandTier, "3-4");

  assert.equal((await command(guest.session, "settings", { islandSize: "7-8" })).status, 403);
  assert.equal((await command(host.session, "settings", { islandSize: "9-10" })).status, 400);
  const medium = confirmed(await command(host.session, "settings", { islandSize: "5-6" })).state;
  assert.equal(medium.lobby.islandSize, "5-6");
  assert.equal(medium.lobby.islandTier, "5-6");
  const automatic = confirmed(await command(host.session, "settings", { islandSize: "auto" })).state;
  assert.equal(automatic.lobby.islandSize, "auto");
  assert.equal(automatic.lobby.islandTier, "3-4");

  const large = confirmed(await command(host.session, "settings", { playerMode: "3-4", islandSize: "7-8" })).state;
  assert.equal(large.lobby.playerMode, "3-4");
  assert.equal(large.lobby.capacity, 4);
  assert.equal(publications.at(-1).revision, large.lobby.revision);
  assert.equal(publications.at(-1).lobby.island_size, "7-8");
  assert.deepEqual(confirmed(await get(guest.session)).lobby, large.lobby);

  const started = confirmed(await command(host.session, "start")).state;
  assert.equal(started.game.players.length, 3);
  assert.equal(started.game.playerTier, "3-4");
  assert.equal(started.game.islandTier, "7-8");
  assert.equal(started.game.board.hexes.length, 43);
  assert.equal((await command(host.session, "settings", { islandSize: "3-4" })).status, 400);

  await voteTogether([host, guest, third], started, () => false);
  const rerolled = confirmed(await get(guest.session)).game;
  assert.notEqual(rerolled.mapVote.id, started.game.mapVote.id);
  assert.equal(rerolled.islandTier, "7-8");
  assert.equal(rerolled.board.hexes.length, 43);
});

test("eight players can complete setup on a small island without blocking the last settlement", async () => {
  const host = await create("Kleine Insel zu acht");
  const code = host.session.lobbyId;
  const participants = [host];
  confirmed(await command(host.session, "settings", { islandSize: "3-4" }));
  for (const name of ["Ben", "Clara", "David", "Eva", "Finn", "Greta", "Hugo"]) {
    const guest = confirmed(await join(code, name));
    participants.push(guest);
    assert.equal(guest.state.lobby.islandSize, "3-4");
    assert.equal(guest.state.lobby.islandTier, "3-4");
    assert.equal(guest.state.lobby.capacity, 8);
  }
  const started = confirmed(await command(host.session, "start")).state;
  assert.equal(started.game.players.length, 8);
  assert.equal(started.game.playerTier, "7-8");
  assert.equal(started.game.islandTier, "3-4");
  assert.equal(started.game.board.hexes.length, 19);
  await voteTogether(participants, started, () => true);

  // The first 14 sites leave enough room, but taking site 16 next would block every remaining site.
  const opening = [49, 42, 36, 26, 46, 6, 1, 24, 19, 50, 31, 4, 30, 11];
  const sessions = new Map(participants.map(({ state, session }) => [state.me.id, session]));
  let game = confirmed(await get(host.session)).game;
  const turnOrder = game.players.map(({ id }) => id);
  for (const [index, id] of [...turnOrder, ...turnOrder.toReversed()].entries()) {
    const session = sessions.get(id);
    const legal = legalSettlements(game, id, true);
    if (index === opening.length) {
      assert.ok(!legal.includes(16));
      assert.equal((await command(session, "move", { move: { type: "build", building: "settlement", position: 16 } })).status, 400);
    }
    const settlement = opening[index] ?? legal[0];
    assert.ok(legal.includes(settlement));
    game = confirmed(await command(session, "move", { move: { type: "build", building: "settlement", position: settlement } })).state.game;
    const road = legalRoads(game, id, settlement)[0];
    game = confirmed(await command(session, "move", { move: { type: "build", building: "road", position: road } })).state.game;
  }
  assert.equal(game.phase, "roll");
  assert.ok(game.players.every((player) => player.pieces.road === 2 && player.pieces.settlement === 2));
});

test("legacy waiting lobbies inherit the four-seat limit, automatic island size and winter theme", async () => {
  const reopened = confirmed(await get(legacySession));
  assert.equal(reopened.lobby.playerMode, "3-4");
  assert.equal(reopened.lobby.capacity, 4);
  assert.equal(reopened.lobby.islandSize, "auto");
  assert.equal(reopened.lobby.islandTier, "3-4");
  assert.equal(reopened.lobby.mapTheme, "winter");
  assert.equal(reopened.lobby.timeOfDay, "auto");
  assert.equal(reopened.lobby.spectatorsAllowed, false);
  assert.equal(confirmed(await command(legacySession, "settings", { playerMode: "auto" })).state.lobby.capacity, 8);
});

test("a simultaneous fifth join and start never commit inconsistent roster and tier", async () => {
  const wlan = "203.0.113.57";
  const host = await create("Beitritt beim Start", 12, wlan);
  const code = host.session.lobbyId;
  for (const name of ["Ben", "Clara", "David"]) confirmed(await join(code, name, wlan));
  const before = confirmed(await get(host.session, wlan));
  const [joined, start] = await Promise.all([
    join(code, "Eva", wlan),
    post({ action: "start", lobbyId: code, revision: before.lobby.revision }, host.session, wlan),
  ]);
  assert.deepEqual([joined.status, start.status].sort(), [200, 409]);
  const fifthJoined = joined.status === 200;
  const after = fifthJoined ? confirmed(await command(host.session, "start", {}, wlan)).state : confirmed(await get(host.session, wlan));
  assert.equal(after.game.players.length, fifthJoined ? 5 : 4);
  assert.deepEqual(after.game.players.map((player) => player.id).sort(), after.members.map((member) => member.id).sort());
  assert.equal(after.game.playerTier, fifthJoined ? "5-6" : "3-4");
  assert.equal(after.game.islandTier, after.game.playerTier);
  assert.equal(after.game.board.hexes.length, fifthJoined ? 29 : 19);
});

test("eight players on one network can join, vote simultaneously, play and return to the lobby", async () => {
  const wlan = "203.0.113.58";
  const host = await create("Achterrunde", 8, wlan);
  const code = host.session.lobbyId;
  confirmed(await command(host.session, "settings", { playerMode: "7-8", mapTheme: "classic", spectatorsAllowed: true }, wlan));
  const joined = await Promise.all(["Ben", "Clara", "David", "Eva", "Finn", "Greta", "Hugo"].map((name) => join(code, name, wlan)));
  const participants = [host, ...joined.map(confirmed)];
  const sessions = new Map(participants.map((person) => [person.state.me.id, person.session]));
  const afterJoin = confirmed(await get(host.session, wlan));
  assert.equal(afterJoin.members.length, 8);
  assert.equal(new Set(afterJoin.members.map(({ id }) => id)).size, 8);
  assert.equal(afterJoin.lobby.revision, 9);

  const start = confirmed(await command(host.session, "start", {}, wlan)).state;
  assert.equal(start.game.playerTier, "7-8");
  assert.ok(start.game.board.hexes.length > 19);
  const attempts = await voteTogether(participants, start, (index) => index < 4, wlan);
  assert.ok(attempts.some((attempt) => attempt > 1));
  const tied = confirmed(await get(host.session, wlan));
  assert.equal(tied.lobby.revision, start.lobby.revision + 8);
  assert.equal(Object.keys(tied.game.mapVote.votes).length, 8);
  assert.equal(tied.game.mapVote.id, start.game.mapVote.id);
  const tieMove = { type: "resolve_map_tie", mapId: tied.game.mapVote.id, accept: false };
  assert.equal((await command(participants[1].session, "move", { move: tieMove }, wlan)).status, 400);
  const newMap = confirmed(await command(host.session, "move", { move: tieMove }, wlan)).state;
  assert.notEqual(newMap.game.mapVote.id, tied.game.mapVote.id);
  assert.deepEqual(newMap.game.mapVote.votes, {});
  assert.equal(newMap.game.id, tied.game.id);
  assert.equal(newMap.game.playerTier, tied.game.playerTier);
  assert.equal(newMap.game.board.hexes.length, tied.game.board.hexes.length);
  assert.deepEqual(newMap.game.bank, tied.game.bank);
  await voteTogether(participants, newMap, () => true, wlan);

  async function move(playerId, action) {
    return confirmed(await command(sessions.get(playerId), "move", { move: action }, wlan)).state.game;
  }

  let game = confirmed(await get(host.session, wlan)).game;
  const turnOrder = game.players.map(({ id }) => id);
  for (const playerId of [...turnOrder, ...turnOrder.toReversed()]) {
    assert.equal(game.phase, "setup_settlement");
    assert.equal(game.players[game.currentPlayer].id, playerId);
    const settlement = legalSettlements(game, playerId, true)[0];
    game = await move(playerId, { type: "build", building: "settlement", position: settlement });
    assert.equal(game.phase, "setup_road");
    const road = legalRoads(game, playerId, settlement)[0];
    game = await move(playerId, { type: "build", building: "road", position: road });
  }
  assert.ok(game.players.every((player) => player.pieces.road === 2 && player.pieces.settlement === 2));

  async function rollAndResolve(playerId) {
    let rolled = await move(playerId, { type: "roll" });
    for (const [owner, count] of Object.entries(rolled.discards)) {
      let remaining = count;
      const ownView = confirmed(await get(sessions.get(owner), wlan));
      const resources = {};
      for (const [resource, amount] of Object.entries(ownView.game.me.resources)) {
        resources[resource] = Math.min(remaining, amount);
        remaining -= resources[resource];
      }
      assert.equal(remaining, 0);
      rolled = await move(owner, { type: "discard", resources });
    }
    if (rolled.phase === "robber") {
      const hex = rolled.board.hexes.find(({ id }) => id !== rolled.robberHex).id;
      rolled = await move(playerId, { type: "move_robber", hex });
    }
    if (rolled.phase === "steal") rolled = await move(playerId, { type: "steal", victimId: rolled.victims[0] });
    assert.equal(rolled.phase, "main");
    return rolled;
  }

  for (const playerId of turnOrder) {
    assert.equal(game.phase, "roll");
    assert.equal(game.players[game.currentPlayer].id, playerId);
    await rollAndResolve(playerId);
    game = await move(playerId, { type: "end_turn" });
  }
  assert.equal(game.turn, 9);

  // Fund five hidden victory cards and one city, then use real purchases and builds.
  const winner = turnOrder[0];
  game = await rollAndResolve(winner);
  const saved = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(code).game);
  const spectate = async () => confirmed(await watchRequest({ lobby: code, spectate: saved.id })).game;
  assert.ok(Number.isFinite(saved.turnStartedAt));
  assert.equal(saved.statistics.dice.reduce((sum, n) => sum + n, 0), 9);
  const player = saved.players.find(({ id }) => id === winner);
  for (const resource of Object.keys(player.resources)) {
    const cost = (COSTS.city[resource] ?? 0) + 5 * (COSTS.development[resource] ?? 0);
    const amount = Math.max(0, cost - player.resources[resource]);
    saved.bank[resource] -= amount;
    player.resources[resource] += amount;
  }
  for (let index = 0; index < 5; index++) {
    const cardIndex = saved.deck.indexOf("victory");
    assert.ok(cardIndex >= 0);
    saved.deck.splice(cardIndex, 1);
  }
  saved.deck.push(...Array(5).fill("victory"));
  db.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").run(JSON.stringify(saved), code);
  for (let index = 0; index < 5; index++) game = await move(winner, { type: "buy_development" });
  assert.equal(game.me.development.filter(card => card.type === "victory").length, 5);
  const liveOpponent = confirmed(await get(sessions.get(turnOrder[1]), wlan)).game;
  for (const view of [game, liveOpponent, await spectate()]) {
    assert.ok(!("turnStartedAt" in view));
    assert.deepEqual(view.statistics.dice, saved.statistics.dice);
    assert.deepEqual(view.statistics.points, [{ turn: 0, scores: Array(8).fill(2) }]);
    assert.equal(view.statistics.history.filter(frame => frame.roll).length, 9);
    for (const { changes } of view.statistics.history) {
      for (const change of changes) {
        if (turnOrder[change.seat] !== view.me?.id) assert.ok(!("lost" in change));
      }
    }
    for (const [i, row] of view.statistics.players.entries()) {
      const { id, lost } = saved.statistics.players[i];
      assert.equal(row.id, id);
      if (id === view.me?.id) assert.deepEqual(row.lost, lost);
      else {
        assert.equal(row.lost, null);
        assert.equal(row.lostTotal, Object.values(lost).reduce((sum, n) => sum + n, 0));
      }
    }
  }
  const finished = await move(winner, { type: "build", building: "city", position: legalCities(game, winner)[0] });
  assert.equal(finished.phase, "finished");
  assert.equal(finished.winner, winner);
  const persisted = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(code).game);
  assert.deepEqual(persisted.statistics.players.map(p => p.turns), [2, 1, 1, 1, 1, 1, 1, 1]);
  assert.deepEqual(persisted.statistics.points.at(-1), { turn: 9, scores: finished.players.map(p => p.points) });
  const opponent = confirmed(await get(sessions.get(turnOrder[1]), wlan)).game;
  for (const view of [finished, opponent, await spectate()]) {
    assert.deepEqual(view.statistics, persisted.statistics);
    assert.ok(!("turnStartedAt" in view));
  }
  assert.equal((await command(participants[1].session, "reset", {}, wlan)).status, 403);
  const waiting = confirmed(await command(host.session, "reset", {}, wlan)).state;
  assert.equal(waiting.game, null);
  assert.equal(waiting.lobby.playerMode, "7-8");
  assert.equal(waiting.lobby.mapTheme, "classic");
  assert.deepEqual(waiting.members, afterJoin.members);
});

test("simultaneous online votes retry CAS conflicts without lost votes and publish the accepted map", async () => {
  const a = await create("Kartenwahl"); const b = (await join(a.session.lobbyId, "Ben")).body;
  const c = (await join(a.session.lobbyId, "Clara")).body; const d = (await join(a.session.lobbyId, "David")).body;
  await command(a.session, "start"); const players = [a, b, c, d];
  const initial = (await get(a.session)).body; const mapId = initial.game.mapVote.id;
  assert.equal((await command(a.session, "move", { move: { type: "roll" } })).status, 400);
  const publishedBefore = publications.length;
  const attempts = await voteTogether(players, initial, (index) => index !== 3);
  assert.ok(attempts.some((n) => n > 1)); assert.ok(attempts.every((n) => n <= 4));
  const after = (await get(a.session)).body;
  assert.equal(after.game.phase, "setup_settlement"); assert.equal(after.game.mapVote, undefined);
  assert.deepEqual(after.game.board, initial.game.board); assert.equal(after.lobby.revision, initial.lobby.revision + 4);
  assert.equal(publications.length, publishedBefore + 4); assert.equal(JSON.parse(publications.at(-1).lobby.game).phase, "setup_settlement");
  const stale = await command(a.session, "move", { move: { type: "map_vote", mapId, accept: true } });
  assert.equal(stale.status, 400); assert.equal((await get(a.session)).body.lobby.revision, after.lobby.revision);
});

test("online ties require the actual host; rerolls clear votes and duplicate ballots are read-only", async () => {
  const a = await create("Kartengleichstand"); const players = [a];
  for (const name of ["Ben", "Clara", "David"]) players.push((await join(a.session.lobbyId, name)).body);
  await command(a.session, "start"); const initial = (await get(a.session)).body; const mapId = initial.game.mapVote.id;
  for (let i = 0; i < players.length; i++) {
    const result = await command(players[i].session, "move", { move: { type: "map_vote", mapId, accept: i >= 2 } }); assert.equal(result.status, 200);
    if (i === 0) {
      const published = publications.length; const revision = result.body.state.lobby.revision;
      const duplicate = await command(a.session, "move", { move: { type: "map_vote", mapId, accept: false } });
      assert.equal(duplicate.status, 200); assert.equal(duplicate.body.state.lobby.revision, revision); assert.equal(publications.length, published);
      assert.equal((await command(a.session, "move", { move: { type: "map_vote", mapId, accept: true } })).status, 400);
      assert.equal((await command(a.session, "move", { move: { type: "resolve_map_tie", mapId, accept: true } })).status, 400);
    }
  }
  const tied = (await get(a.session)).body; assert.equal(tied.game.phase, "map_vote"); assert.equal(Object.keys(tied.game.mapVote.votes).length, 4);
  assert.equal((await command(players[1].session, "move", { move: { type: "resolve_map_tie", mapId, accept: true } })).status, 400);
  const reroll = (await command(a.session, "move", { move: { type: "resolve_map_tie", mapId, accept: false } })).body.state;
  assert.notEqual(reroll.game.mapVote.id, mapId); assert.deepEqual(reroll.game.mapVote.votes, {});
  assert.equal(reroll.game.mapVote.hostPlayerId, a.state.me.id);
  assert.equal((await command(players[2].session, "move", { move: { type: "map_vote", mapId, accept: true } })).status, 400);
  assert.equal((await get(a.session)).body.lobby.revision, reroll.lobby.revision);
  assert.equal((await post({ action: "move", lobbyId: a.session.lobbyId, revision: reroll.lobby.revision, move: { type: "map_vote", mapId: reroll.game.mapVote.id, accept: true } })).status, 401);
});

test("Catan-API hält Hände und Tokens geheim und verliert keine gleichzeitigen Züge", async () => {
  const a = await create("Synchronspiel", 12); const b = (await join(a.session.lobbyId, "Ben")).body; const c = (await join(a.session.lobbyId, "Clara")).body;
  await command(a.session, "start");
  for (const person of [a, b, c]) {
    const { body } = await get(person.session);
    assert.equal((await command(person.session, "move", { move: { type: "map_vote", mapId: body.game.mapVote.id, accept: true } })).status, 200);
  }
  const s = (await get(a.session)).body;
  const activeId = s.game.players[s.game.currentPlayer].id;
  const current = [a, b, c].find((p) => p.state.me.id === activeId);
  const other = [a, b, c].find((p) => p.state.me.id !== activeId);
  const own = (await get(current.session)).body;
  assert.ok(own.game.me.resources); assert.equal(own.game.deck, undefined);
  for (const p of own.game.players) { assert.equal(p.resources, undefined); assert.equal(p.development, undefined); assert.equal(p.tokenHash, undefined); }
  assert.ok(!JSON.stringify(own).includes("tokenHash"));
  const position = legalSettlements(own.game, activeId, true)[0];
  assert.equal((await command(other.session, "move", { move: { type: "build", building: "settlement", position } })).status, 400);
  const move = { action: "move", lobbyId: current.session.lobbyId, revision: own.lobby.revision, move: { type: "build", building: "settlement", position } };
  const publishedBefore = publications.length;
  const outcomes = await Promise.all([post(move, current.session), post(move, current.session)]);
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
  const after = (await get(current.session)).body;
  assert.equal(after.game.phase, "setup_road"); assert.equal(after.game.board.vertices.filter((v) => v.owner).length, 1);
  assert.equal(after.lobby.revision, own.lobby.revision + 1);
  assert.equal(publications.length, publishedBefore + 1, "Only the committed CAS winner is published.");
  assert.equal(publications.at(-1).revision, after.lobby.revision);
  assert.equal(JSON.parse(publications.at(-1).lobby.game).board.vertices[position].owner, activeId);
  assert.equal((await get({ ...current.session, token: "wrong-token" })).status, 401);
  assert.equal((await get(other.session)).body.game.me.id, other.state.me.id);
  assert.equal((await command(current.session, "move", { move: { type: "build", building: "road", position: "0" } })).status, 400);
});

test("existing games keep their seats but stop sharing names and moves until the host opts in", async () => {
  const host = { ...legacySession, lobbyId: "OLD123" };
  const before = confirmed(await get(host));
  assert.equal(before.game.id, oldGame.id);
  assert.ok(!("statistics" in before.game));
  assert.equal(before.lobby.discoverable, true);
  assert.equal(before.lobby.spectatorsAllowed, false);
  connectedPlayer(host);
  const query = { lobby: host.lobbyId, spectate: oldGame.id };
  const overview = async () => confirmed(await watchRequest({ lobby: host.lobbyId, overview: "1" }));
  const listed = async () => confirmed(await nearby("198.51.100.27")).rounds.some(round => round.id === oldGame.id);
  assert.equal((await watchRequest(query)).status, 404);
  assert.deepEqual((await overview()).members, []);
  assert.deepEqual((await overview()).rounds, []);
  assert.equal(await listed(), false);
  const enabled = confirmed(await command(host, "settings", { spectatorsAllowed: true })).state;
  assert.deepEqual(enabled.game, before.game);
  assert.equal(await listed(), true);
  const spectator = confirmed(await watchRequest(query)).game;
  assert.equal(spectator.me, null);
  assert.ok(!("statistics" in spectator));
  assert.equal((await overview()).members.length, 2);
  confirmed(await command(host, "settings", { spectatorsAllowed: false }));
  assert.equal(await listed(), false);
  assert.deepEqual((await overview()).members, []);
  assert.equal((await watchRequest(query)).status, 404);
});

test("the lobby code opens a read-only overview and the selected round follows its lifecycle", async () => {
  const host = await create("Zuschauerübersicht");
  const code = host.session.lobbyId;
  const overview = (lobby = code) => watchRequest({ lobby, overview: "1" });
  const spectate = (game, lobby = code) => watchRequest({ lobby, spectate: game });
  const listedRound = async () => confirmed(await nearby("198.51.100.27")).rounds.find((round) => round.lobbyId === code);
  const waitingResponse = await overview(` ${code.toLowerCase()} `);
  const waiting = confirmed(waitingResponse);
  assert.equal(waitingResponse.headers.get("cache-control"), "no-store");
  assert.equal(waiting.lobby.id, code);
  assert.equal(waiting.lobby.name, "Zuschauerübersicht");
  assert.equal(waiting.joinable, true);
  assert.deepEqual(waiting.members, []);
  assert.deepEqual(waiting.rounds, []);
  assert.equal((await overview("Zuschauerübersicht")).status, 400);
  assert.equal((await overview(code === "ZZZZZZ" ? "YYYYYY" : "ZZZZZZ")).status, 404);
  assert.equal((await spectate("")).status, 400);
  assert.equal((await watchRequest({ lobby: code })).status, 401);

  const ben = confirmed(await join(code, "Ben"));
  const clara = confirmed(await join(code, "Clara"));
  assert.equal(host.state.lobby.spectatorsAllowed, false);
  assert.equal((await command(ben.session, "settings", { spectatorsAllowed: true })).status, 403);
  assert.equal((await command(host.session, "settings", { spectatorsAllowed: "true" })).status, 400);
  confirmed(await command(host.session, "settings", { discoverable: false, mapTheme: "classic", spectatorsAllowed: true }));
  assert.deepEqual(confirmed(await overview()).members, []);
  const started = confirmed(await command(host.session, "start")).state;
  const gameId = started.game.id;
  assert.deepEqual(confirmed(await overview()).rounds, []);
  assert.equal(confirmed(await overview()).joinable, false);
  assert.equal(confirmed(await spectate(gameId)).game.id, gameId, "A direct link still opens the saved game.");
  connectedPlayer(host.session);
  const playing = confirmed(await overview());
  assert.equal(confirmed(await spectate(gameId)).lobby.mapTheme, "classic");
  assert.equal(playing.joinable, false);
  assert.deepEqual(playing.members.map(({ name }) => name), ["Anna", "Ben", "Clara"]);
  assert.deepEqual(playing.rounds, [{ id: gameId, phase: "map_vote", turn: 0, playerCount: 3 }]);
  assert.equal(await listedRound(), undefined, "A hidden round can only be found with the code.");
  assert.equal((await spectate(crypto.randomUUID())).status, 404);
  const otherLobby = await create("Andere Zuschauerlobby");
  assert.equal((await spectate(gameId, otherLobby.session.lobbyId)).status, 404);

  const initial = confirmed(await spectate(gameId));
  assert.equal(initial.lobby.revision, started.lobby.revision);
  assert.equal(initial.game.id, gameId);
  assert.equal(initial.game.phase, "map_vote");
  assert.deepEqual(initial.game.board, started.game.board);
  confirmed(await command(host.session, "settings", { discoverable: true }));
  const vote = { type: "map_vote", mapId: started.game.mapVote.id, accept: true };
  assert.equal((await post({ action: "move", lobbyId: code, revision: initial.lobby.revision, move: vote })).status, 401);
  for (const { session } of [host, ben, clara]) {
    confirmed(await command(session, "move", { move: vote }));
  }
  const setup = confirmed(await spectate(gameId));
  assert.ok(setup.lobby.revision > initial.lobby.revision);
  assert.equal(setup.game.phase, "setup_settlement");
  assert.equal(confirmed(await overview()).rounds[0].phase, "setup_settlement");
  assert.equal((await listedRound()).phase, "setup_settlement");
  assert.deepEqual(confirmed(await get(host.session)).members, playing.members);

  // Place the next lifecycle boundary without playing an entire game.
  const stored = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(code).game);
  stored.phase = "finished";
  stored.winner = host.state.me.id;
  delete stored.statistics; // Older snapshots have no history to display.
  db.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").run(JSON.stringify(stored), code);
  assert.deepEqual(confirmed(await overview()).rounds, []);
  assert.equal(await listedRound(), undefined);
  const legacyResult = confirmed(await spectate(gameId)).game;
  assert.equal(legacyResult.winner, host.state.me.id);
  assert.ok(!("statistics" in legacyResult));
  assert.ok(!("statistics" in confirmed(await get(host.session)).game));
  confirmed(await command(host.session, "reset"));
  assert.equal((await spectate(gameId)).status, 404);
  assert.equal(confirmed(await overview()).joinable, true);
  const restarted = confirmed(await command(host.session, "start")).state;
  assert.notEqual(restarted.game.id, gameId);
  assert.equal(restarted.lobby.spectatorsAllowed, false);
  assert.deepEqual(confirmed(await overview()).rounds, []);
  assert.deepEqual(confirmed(await overview()).members, []);
  assert.equal(await listedRound(), undefined);
  assert.equal((await spectate(restarted.game.id)).status, 404);
  assert.equal((await spectate(gameId)).status, 404);
});

test("only current playing seats keep intermediate phases visible and failures stay local to the room", async () => {
  const host = await create("Aktive Plätze");
  confirmed(await command(host.session, "settings", { spectatorsAllowed: true }));
  const { lobbyId } = host.session;
  const guest = confirmed(await join(lobbyId, "Ben"));
  confirmed(await command(host.session, "start"));
  const socket = connectedPlayer(guest.session);
  const game = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(lobbyId).game);
  const save = changes => db.prepare("UPDATE catan_lobbies SET revision = revision + 1, game = ? WHERE id = ?")
    .run(JSON.stringify({ ...game, ...changes }), lobbyId);
  const visible = async () => confirmed(await nearby("198.51.100.27")).rounds.find(round => round.lobbyId === lobbyId);
  for (const phase of ["setup_road", "roll", "main", "discard", "robber", "steal", "free_roads"]) {
    save({ phase });
    assert.equal((await visible()).phase, phase);
  }
  for (const state of [{ phase: "finished" }, { winner: host.state.me.id }, { phase: "unknown" },
    { players: game.players.filter(player => player.id !== guest.state.me.id) }]) {
    save(state);
    assert.equal(await visible(), undefined);
  }
  save({});
  socket.deserializeAttachment().tokenHash = "invalid";
  assert.equal(await visible(), undefined);
  connectedPlayer(guest.session);
  assert.equal((await visible()).id, game.id);
  const other = await create("Verbindungsfehler");
  confirmed(await command(other.session, "settings", { spectatorsAllowed: true }));
  confirmed(await join(other.session.lobbyId, "Ben"));
  confirmed(await command(other.session, "start"));
  liveRooms.set(other.session.lobbyId, { fetch() { throw new Error("Offline"); } });
  const listing = confirmed(await nearby("198.51.100.27"));
  assert.equal(listing.rounds.some(round => round.lobbyId === other.session.lobbyId), false);
  assert.equal(listing.rounds.some(round => round.lobbyId === lobbyId), true);
});

test("a spectator snapshot exposes no private hands, deck order, notices or player credentials", async () => {
  const host = await create("Öffentliche Spielansicht");
  confirmed(await command(host.session, "settings", { spectatorsAllowed: true }));
  const code = host.session.lobbyId;
  confirmed(await join(code, "Ben"));
  confirmed(await join(code, "Clara"));
  const started = confirmed(await command(host.session, "start")).state;
  const row = db.prepare("SELECT game, members FROM catan_lobbies WHERE id = ?").get(code);
  const stored = JSON.parse(row.game);
  const hostPlayer = stored.players.find(({ id }) => id === host.state.me.id);
  const card = { id: crypto.randomUUID(), type: "victory", boughtOnTurn: 1 };
  const publicNotice = { id: 2, playerId: null, kind: "roll", tone: "info", title: "Würfelwurf", message: "Anna würfelt 4." };
  const privateNotice = { id: 3, playerId: hostPlayer.id, kind: "card", tone: "gain", title: "Neue Karte", message: "Private Meldung", card };
  hostPlayer.resources.wood = 4;
  hostPlayer.development = [card];
  stored.notifications = [publicNotice, privateNotice];
  db.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").run(JSON.stringify(stored), code);

  const participant = confirmed(await get(host.session)).game;
  assert.deepEqual(participant.me.development, [card]);
  assert.equal(participant.me.resources.wood, 4);
  assert.deepEqual(participant.notifications, [publicNotice, privateNotice]);

  const query = { lobby: code, spectate: started.game.id };
  const response = await watchRequest(query);
  const snapshot = confirmed(response);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const authenticated = confirmed(await watchRequest(query, host.session));
  assert.deepEqual(authenticated, { ...snapshot, serverNow: authenticated.serverNow });
  assert.equal(snapshot.me, undefined);
  assert.equal(snapshot.game.me, null);
  assert.equal(snapshot.game.deck, undefined);
  assert.equal(snapshot.game.deckCount, stored.deck.length);
  assert.deepEqual(snapshot.game.notifications, [publicNotice]);
  for (const { resources, development, tokenHash } of snapshot.game.players) {
    assert.equal(resources, undefined);
    assert.equal(development, undefined);
    assert.equal(tokenHash, undefined);
  }
  const publicHost = snapshot.game.players.find(({ id }) => id === hostPlayer.id);
  assert.equal(publicHost.resourceCount, 4);
  assert.equal(publicHost.developmentCount, 1);
  assert.equal(publicHost.points, 0);
  const publicResponses = JSON.stringify([snapshot, confirmed(await watchRequest({ lobby: code, overview: "1" }))]);
  for (const value of [host.session.token, card.id, privateNotice.message, ...JSON.parse(row.members).map(({ tokenHash }) => tokenHash)]) {
    assert.ok(!publicResponses.includes(value));
  }
});

test("Lobby verlassen übergibt die Leitung und entfernte Tokens verlieren ihren Zugriff", async () => {
  const a = await create("Wechselspiel"); const b = (await join(a.session.lobbyId, "Ben")).body;
  confirmed(await command(a.session, "settings", { spectatorsAllowed: true }));
  assert.equal((await command(a.session, "leave")).body.left, true);
  assert.equal((await get(a.session)).status, 401);
  assert.equal((await get(b.session)).body.lobby.hostPlayerId, b.state.me.id);
  assert.equal(confirmed(await get(b.session)).lobby.spectatorsAllowed, false);
  assert.equal((await command(b.session, "leave")).status, 200);
  assert.equal((await get(b.session)).status, 404);
  assert.equal(publications.at(-1).lobbyId, a.session.lobbyId);
  assert.equal(publications.at(-1).lobby, null, "Deleting the last seat revokes every subscription.");
});

test("online offers reach everyone, survive individual declines and accept simultaneous responses only once", async () => {
  const a = await create("Handel an alle"); const players = [a];
  for (const name of ["Ben", "Clara", "David"]) players.push((await join(a.session.lobbyId, name)).body);
  await command(a.session, "start");
  const game = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(a.session.lobbyId).game);
  game.phase = "main"; game.turn = 1; delete game.mapVote;
  game.currentPlayer = game.players.findIndex((p) => p.id === a.state.me.id);
  for (const player of game.players) {
    const resource = player.id === a.state.me.id ? "wood" : "ore";
    player.resources[resource] = 2; game.bank[resource] -= 2;
  }
  db.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").run(JSON.stringify(game), a.session.lobbyId);
  const offered = await command(a.session, "move", { move: { type: "offer_trade", toId: null, give: { wood: 1 }, receive: { ore: 1 } } });
  assert.equal(offered.status, 200); const offer = offered.body.state.game.trade;
  for (const person of players) {
    const snapshot = (await get(person.session)).body;
    assert.deepEqual(snapshot.game.trade, offer);
    assert.ok(snapshot.game.players.every((p) => p.resources === undefined));
  }
  assert.equal((await command(players[1].session, "move", { move: { type: "cancel_trade", offerId: offer.id } })).status, 200);
  const pending = (await get(a.session)).body;
  assert.equal(pending.game.trade.id, offer.id); assert.deepEqual(pending.game.trade.declinedBy, [players[1].state.me.id]);
  assert.equal((await command(players[1].session, "move", { move: { type: "accept_trade", offerId: offer.id } })).status, 400);
  const revision = pending.lobby.revision; const publishedBefore = publications.length;
  const outcomes = await Promise.all(players.slice(2).map((person) => post({
    action: "move", lobbyId: a.session.lobbyId, revision, move: { type: "accept_trade", offerId: offer.id },
  }, person.session)));
  assert.deepEqual(outcomes.map((r) => r.status).sort(), [200, 409]);
  const acceptedBy = players.slice(2)[outcomes.findIndex((r) => r.status === 200)];
  const after = (await get(a.session)).body;
  assert.equal(after.game.trade, null); assert.equal(after.lobby.revision, revision + 1);
  assert.equal(after.game.me.resources.wood, 1); assert.equal(after.game.me.resources.ore, 1);
  assert.equal(publications.length, publishedBefore + 1);
  for (const person of players.slice(1)) {
    const own = (await get(person.session)).body.game.me;
    assert.equal(own.resources.wood, person === acceptedBy ? 1 : 0);
    assert.equal(own.resources.ore, person === acceptedBy ? 1 : 2);
  }
  const loser = players.slice(2).find((person) => person !== acceptedBy);
  assert.equal((await command(loser.session, "move", { move: { type: "accept_trade", offerId: offer.id } })).status, 400);
});

test("a live transport failure preserves a confirmed HTTP action and retries its revision", async () => {
  const a = await create("Push-Ausfall", 12);
  const before = (await get(a.session)).body;
  publicationFailures = 1;
  const result = await post({ action: "settings", lobbyId: a.session.lobbyId, revision: before.lobby.revision, targetPoints: 10 }, a.session);
  assert.equal(result.status, 200);
  assert.equal(result.body.state.lobby.targetPoints, 10);
  assert.equal((await get(a.session)).body.lobby.revision, before.lobby.revision + 1);
  await publicationRetries.at(-1);
  assert.equal(publications.at(-1).revision, result.body.state.lobby.revision);
  assert.equal(publications.at(-1).lobby.target_points, 10);
});

test("API lehnt ungültige JSON-Anfragen, Zielwerte und nicht authentifizierte Änderungen ab", async () => {
  assert.equal((await post({ action: "create", name: "bad", playerName: "Anna", targetPoints: 2 })).status, 400);
  const response = await POST(new Request("https://gameson.test/api/catan", { method: "POST", body: "{oops" })); assert.equal(response.status, 400);
  const a = await create("Authspiel");
  assert.equal((await post({ action: "start", lobbyId: a.session.lobbyId, revision: 1 })).status, 401);
  assert.equal((await post({ action: "settings", lobbyId: a.session.lobbyId, targetPoints: 8 }, a.session)).status, 409);
});

test("Catan lists open lobbies across networks and only shares live rounds with spectator permission", async () => {
  const wlan = "203.0.113.7"; const elsewhere = "198.51.100.9";
  const a = await create("Nachbarschaft", 12, wlan);
  const code = a.session.lobbyId;
  const waiting = async (ip) => confirmed(await nearby(ip)).lobbies.find(lobby => lobby.id === code);
  assert.equal(a.state.lobby.discoverable, true);
  const open = { id: code, name: "Nachbarschaft", player_count: 1, capacity: 8 };
  assert.deepEqual(await waiting(wlan), open);
  assert.deepEqual(await waiting(elsewhere), open);
  const hidden = await command(a.session, "settings", { discoverable: false }, wlan);
  assert.equal(hidden.status, 200); assert.equal(hidden.body.state.lobby.discoverable, false);
  assert.equal(await waiting(wlan), undefined);
  assert.equal(await waiting(elsewhere), undefined);
  assert.equal((await command(a.session, "settings", { discoverable: true }, wlan)).body.state.lobby.discoverable, true);
  const b = confirmed(await join((await waiting(elsewhere)).id, "Ben", elsewhere));
  assert.deepEqual(await waiting(wlan), { ...open, player_count: 2 });
  assert.deepEqual(await waiting(elsewhere), { ...open, player_count: 2 });
  // Inactive rooms drop out of discovery and reappear when a player reconnects.
  db.prepare("UPDATE catan_lobbies SET updated_at = ? WHERE id = ?").run(Date.now() - 3600000, code);
  assert.equal(await waiting(elsewhere), undefined);
  assert.equal((await get(a.session, elsewhere)).status, 200);
  assert.deepEqual(await waiting(wlan), { ...open, player_count: 2 });
  assert.equal((await command(a.session, "settings", { playerMode: "3-4", spectatorsAllowed: true }, elsewhere)).status, 200);
  for (const name of ["Clara", "David"]) assert.equal((await join(a.session.lobbyId, name, wlan)).status, 200);
  assert.equal(await waiting(elsewhere), undefined);
  const full = confirmed(await command(a.session, "start", {}, elsewhere)).state;
  db.prepare("UPDATE catan_lobbies SET updated_at = ? WHERE id = ?").run(Date.now() - 4 * 86400000, code);
  const fullRound = { lobbyId: code, name: "Nachbarschaft", id: full.game.id, phase: "map_vote", turn: 0, playerCount: 4 };
  assert.equal(confirmed(await nearby(wlan)).rounds.some(round => round.lobbyId === code), false);
  const socket = connectedPlayer(b.session);
  assert.deepEqual(confirmed(await nearby(wlan)).rounds.find((round) => round.lobbyId === code), fullRound);
  const c = await create("Startbereit", 10, wlan);
  confirmed(await command(c.session, "settings", { spectatorsAllowed: true }, wlan));
  for (const name of ["Ben", "Clara"]) assert.equal((await join(c.session.lobbyId, name, wlan)).status, 200);
  assert.equal(confirmed(await nearby(elsewhere)).lobbies.find(lobby => lobby.id === c.session.lobbyId).player_count, 3);
  assert.equal(confirmed(await nearby(elsewhere)).rounds.some((round) => round.lobbyId === c.session.lobbyId), false);
  const started = confirmed(await command(c.session, "start", {}, wlan)).state;
  connectedPlayer(c.session);
  const active = { lobbyId: c.session.lobbyId, name: "Startbereit", id: started.game.id, phase: "map_vote", turn: 0, playerCount: 3 };
  for (const ip of [wlan, elsewhere]) {
    const listing = confirmed(await nearby(ip));
    assert.equal(listing.lobbies.some(lobby => [code, c.session.lobbyId].includes(lobby.id)), false);
    assert.deepEqual(listing.rounds.filter((round) => [code, c.session.lobbyId].includes(round.lobbyId)), [active, fullRound]);
  }
  socket.ping = new Date(Date.now() - 120000);
  assert.equal(confirmed(await nearby(wlan)).rounds.some(round => round.lobbyId === code), false, "A half-open socket with no recent ping is stale.");
  socket.ping = new Date();
  assert.deepEqual(confirmed(await nearby(wlan)).rounds.find(round => round.lobbyId === code), fullRound);
  assert.equal((await command(c.session, "settings", { discoverable: false }, wlan)).status, 200);
  db.prepare("UPDATE catan_lobbies SET updated_at = ? WHERE id = ?").run(Date.now() - 8 * 86400000, code);
  assert.equal(confirmed(await nearby(wlan)).rounds.some((round) => [code, c.session.lobbyId].includes(round.lobbyId)), false);
  assert.equal((await command(c.session, "settings", {}, wlan)).status, 400);
});

const origin = "https://gameson.test";
const requestWith = (cookie, path = "/api/account") => new Request(origin + path, { headers: { cookie } });
async function login(subject, provider = "steam", getPhoto) {
  const full = await signIn(requestWith(""), provider, subject, getPhoto);
  assert.match(full, /^__Host-gameson-session=.+; Path=\/; HttpOnly; SameSite=Lax; .+; Secure$/);
  const cookie = full.split(";")[0];
  const { profile: account } = await (await profile(requestWith(cookie))).json();
  return { cookie, account };
}
function edit(account, cookie, action, data = {}, site = origin) {
  return update(new Request(origin + "/api/account", {
    method: "POST", headers: { cookie, "content-type": "application/json", origin: site },
    body: JSON.stringify({ accountId: account.id, action, ...data }),
  }));
}
async function ranking(cookie = "", offset = 0) {
  const response = await leaderboard(requestWith(cookie, "/api/catan/leaderboard?offset=" + offset));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  return response.json();
}

// Only seed the board before the final build. Identity, winner detection,
// revision conflicts, result persistence and the rematch all use real routes.
async function winOnline(host, winner) {
  const start = confirmed(await command(host.session, "start")).state;
  const { lobbyId } = host.session;
  const game = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(lobbyId).game);
  const id = winner.state.me.id;
  game.phase = "main";
  game.currentPlayer = game.players.findIndex((p) => p.id === id);
  const player = game.players[game.currentPlayer];
  Object.assign(player.resources, COSTS.city);
  for (const [i, vertex] of game.board.vertices.slice(0, 4).entries()) {
    Object.assign(vertex, { owner: id, building: i === 0 ? "settlement" : "city" });
  }
  db.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").run(JSON.stringify(game), lobbyId);
  const final = { lobbyId, revision: start.lobby.revision, action: "move", move: { type: "build", building: "city", position: 0 } };
  const responses = await Promise.all([post(final, winner.session), post(final, winner.session)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409]);
  const result = responses.find(r => r.status === 200).body.state;
  assert.equal(result.game.winner, id);
  assert.doesNotMatch(JSON.stringify(result), /accountId|guestHash|tokenHash|identity_hash/);
  assert.equal((await command(winner.session, "rename", { playerName: "Zu spät" })).status, 409);
  confirmed(await command(host.session, "reset"));
}

function leaderboardTest(title, run) {
  test(title, async () => {
    db.exec("SAVEPOINT leaderboard_test");
    try { await run(); }
    finally { db.exec("ROLLBACK TO leaderboard_test; RELEASE leaderboard_test"); }
  });
}

leaderboardTest("a concurrent account deletion cannot leave a linked seat on create or join", async () => {
  const host = await create("Bestehende Lobby");
  const prepare = globalThis.catanTestDB.prepare;
  for (const action of ["create", "join"]) {
    const { cookie, account } = await login("deleting-" + action);
    // Interleave account deletion after reading the session, before the seat write.
    let deleted = false;
    globalThis.catanTestDB.prepare = (sql) => {
      if (!deleted && /^(INSERT INTO|UPDATE) catan_lobbies/.test(sql)) {
        db.prepare("DELETE FROM account_sessions WHERE account_id = ?").run(account.id);
        db.prepare("DELETE FROM accounts WHERE id = ?").run(account.id);
        deleted = true;
      }
      return prepare(sql);
    };
    try {
      const request = { action, name: "Neue Lobby", code: host.session.lobbyId, playerName: "Chris" };
      assert.equal((await post(request, undefined, undefined, cookie)).status, 409);
      assert.equal(deleted, true);
      assert.equal(db.prepare("SELECT 1 FROM catan_lobbies WHERE instr(members, ?) > 0").get(account.id), undefined);
    } finally { globalThis.catanTestDB.prepare = prepare; }
  }
});

leaderboardTest("Catan credits each private online win to the account behind the round name exactly once", async () => {
  const { cookie, account } = await login("player-one");
  const host = await create("Private Runde", 8);
  confirmed(await command(host.session, "settings", { discoverable: false }));
  const joinBody = { action: "join", code: host.session.lobbyId, playerName: "Alias", accountId: "ignored" };
  const winner = confirmed(await post(joinBody, undefined, undefined, cookie));
  assert.doesNotMatch(JSON.stringify(winner), /accountId|guestHash|tokenHash/);
  assert.equal((await post({ ...joinBody, playerName: "Zweiter Platz" }, undefined, undefined, cookie)).status, 409);
  assert.equal((await command(winner.session, "rename", { playerName: " ANNA " })).status, 409);
  assert.equal((await command(winner.session, "rename", { playerName: "  " })).status, 400);
  const renamed = confirmed(await command(winner.session, "rename", { playerName: "Inselkönig" }));
  assert.equal(renamed.state.me.name, "Inselkönig");
  await winOnline(host, winner);
  confirmed(await command(winner.session, "rename", { playerName: "Neuer Name" }));
  await winOnline(host, winner);
  assert.deepEqual((await ranking()).entries, []);
  const saved = await edit(account, cookie, "profile", { name: "  Alex   Test ", avatar: null, visibility: { leaderboard: true, avatar: false } });
  assert.equal((await saved.json()).profile.name, "Alex Test");
  db.prepare("DELETE FROM catan_lobbies WHERE id = ?").run(host.session.lobbyId);
  const board = await ranking(cookie);
  assert.equal(board.myId, account.id);
  assert.deepEqual(board.entries, [{ id: account.id, name: "Alex Test", avatar: null, rank: 1, wins: 2 }]);
  assert.equal((await ranking()).myId, null);
  assert.equal((await login("player-one")).account.id, account.id);
  assert.notEqual((await login("player-one", "google")).account.id, account.id);
});

leaderboardTest("Guest wins stay private until confirmed, survive skipping, and cannot be claimed twice", async () => {
  const response = await post({ action: "create", name: "Gastpartie", playerName: "Gast", targetPoints: 8, accountId: "ignored" });
  const guestCookie = response.headers.get("set-cookie").split(";")[0];
  const host = confirmed(response);
  confirmed(await join(host.session.lobbyId, "Gegner"));
  await winOnline(host, host);
  await winOnline(host, host);
  const a = await login("skip");
  const b = await login("claim");
  const withGuest = (user) => user.cookie + "; " + guestCookie;
  const pending = async (user) => (await (await profile(requestWith(withGuest(user)))).json()).guestWins;
  assert.equal((await ranking()).entries.length, 0);
  assert.equal(await pending(a), 2);
  assert.equal((await (await profile(requestWith(a.cookie))).json()).guestWins, 0);
  assert.equal((await edit(a.account, withGuest(b), "claim")).status, 409, "stale tab cannot credit a different account");
  assert.equal((await edit(a.account, withGuest(a), "claim", {}, "https://other.test")).status, 403);
  assert.equal((await (await edit(a.account, withGuest(a), "skip")).json()).guestWins, 0);
  assert.equal(await pending(await login("skip")), 0);
  assert.equal(await pending(b), 2);
  assert.equal((await (await edit(b.account, withGuest(b), "claim")).json()).guestWins, 0);
  await edit(a.account, withGuest(a), "claim");
  await edit(b.account, withGuest(b), "claim");
  assert.deepEqual((await ranking()).entries, [], "Claiming guest wins does not grant publication consent");
  await edit(b.account, b.cookie, "profile", { name: b.account.name, visibility: { leaderboard: true, avatar: false } });
  const board = await ranking();
  assert.equal(board.entries.length, 1);
  assert.deepEqual(board.entries.map(e => [e.rank, e.wins]), [[1, 2]]);
  assert.ok(board.entries.some(e => e.id === b.account.id));
  assert.ok(!board.entries.some(e => e.id === a.account.id));
});

// Minimal JPEG frame header at the thumbnail size for the existing avatar validator.
const thumbnail = "data:image/jpeg;base64," + Buffer.from("ffd8ffc0000b0800a000a001011100ffd9", "hex").toString("base64");
const otherThumbnail = "data:image/jpeg;base64," + Buffer.from("ffd8ffc2000b0800a000a001011100ffd9", "hex").toString("base64");
const googlePic = "https://lh3.googleusercontent.com/a-/test_photo=s96-c";
const requestPhoto = (cookie, id) => photo(new Request(origin + "/api/account/photo", {
  method: "POST", headers: { cookie, "X-Gameson-Account": id, "Content-Type": "application/json", origin }, body: "{}",
}));

leaderboardTest("Catan photo consent is specific to the current image and independent of leaderboard consent", async () => {
  const { account, cookie } = await login("photo-consent");
  const save = data => edit(account, cookie, "profile", { name: account.name, ...data });
  const shared = async () => (await (await profile(requestWith(cookie))).json()).shareCatanPhoto === true;
  for (const invalid of [{ shareCatanPhoto: true }, { avatar: null, shareCatanPhoto: true }, { avatar: thumbnail, shareCatanPhoto: "true" }]) {
    assert.equal((await save(invalid)).status, 400);
  }
  assert.equal(await shared(), false);
  const published = await (await save({ avatar: thumbnail, shareCatanPhoto: true })).json();
  assert.equal(published.shareCatanPhoto, true);
  assert.deepEqual(published.visibility, { leaderboard: false, avatar: false });
  const exported = await (await edit(account, cookie, "export")).json();
  assert.equal(exported.profile.catanPhotoSharedAt, db.prepare("SELECT shared_at FROM account_catan_photos WHERE account_id = ?").get(account.id).shared_at);
  await save({ avatar: thumbnail, visibility: { leaderboard: true, avatar: true } });
  assert.equal(await shared(), true, "Republishing the same photo on the leaderboard retains Catan consent.");
  const withdrawn = await (await save({ shareCatanPhoto: false })).json();
  assert.deepEqual(withdrawn.visibility, { leaderboard: true, avatar: true });
  assert.equal(await shared(), false);
  const restored = await (await save({ avatar: thumbnail, shareCatanPhoto: true })).json();
  assert.equal(restored.visibility.avatar, true);
  assert.equal((await save({ avatar: otherThumbnail })).status, 200);
  assert.equal(await shared(), false);
  await save({ avatar: otherThumbnail, shareCatanPhoto: true });
  assert.equal(await shared(), true);
  await save({ avatar: null });
  assert.equal(await shared(), false);
});

leaderboardTest("Catan photos require the right seat and account for private images and revalidate after role changes", async () => {
  const a = await login("shared-photo");
  const b = await login("ranking-photo");
  await edit(a.account, a.cookie, "profile", { name: a.account.name, avatar: thumbnail, shareCatanPhoto: true });
  await edit(b.account, b.cookie, "profile", { name: b.account.name, avatar: otherThumbnail, visibility: { leaderboard: true, avatar: true } });
  const host = confirmed(await post({ action: "create", name: "Fototest", playerName: "Alias" }, undefined, undefined, a.cookie));
  const lobby = host.session.lobbyId;
  const player = confirmed(await post({ action: "join", code: lobby, playerName: "Privat" }, undefined, undefined, b.cookie));
  const guest = confirmed(await join(lobby, "Gast"));
  const query = { lobby, avatars: 1 };
  const shared = { avatars: { [host.state.me.id]: thumbnail } };
  const own = await watchRequest(query, player.session, { cookie: b.cookie });
  assert.deepEqual(confirmed(own), { avatars: { ...shared.avatars, [player.state.me.id]: otherThumbnail } });
  assert.equal(own.headers.get("cache-control"), "private, no-store");
  const tag = own.headers.get("etag");
  assert.match(tag, /^"[^"]+"$/);
  const headers = { cookie: b.cookie, "if-none-match": tag };
  const unchanged = await watchRequest(query, player.session, headers);
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.body, "");
  assert.equal(unchanged.headers.get("etag"), tag);
  assert.equal(unchanged.headers.get("cache-control"), "private, no-store");
  assert.equal((await watchRequest(query, undefined, headers)).status, 401);
  assert.equal((await watchRequest(query, legacySession, headers)).status, 401);
  assert.deepEqual(confirmed(await watchRequest(query, host.session, headers)), shared);
  assert.deepEqual(confirmed(await watchRequest(query, guest.session, headers)), shared);
  assert.deepEqual(confirmed(await watchRequest(query, player.session, { ...headers, cookie: a.cookie })), shared);
  assert.deepEqual(confirmed(await watchRequest(query, player.session)), shared);
  assert.deepEqual(confirmed(await watchRequest({ lobby: legacySession.lobbyId, avatars: 1 }, legacySession)), { avatars: {} });

  const overview = { ...query, overview: 1 };
  assert.deepEqual(confirmed(await watchRequest(overview, player.session, headers)), { avatars: {} });
  const started = confirmed(await command(host.session, "start")).state;
  const spectate = { ...query, spectate: started.game.id };
  assert.equal((await watchRequest(spectate, player.session, headers)).status, 404);
  confirmed(await command(host.session, "settings", { spectatorsAllowed: true }));
  assert.equal((await watchRequest({ ...spectate, spectate: crypto.randomUUID() }, player.session, headers)).status, 404);
  assert.deepEqual(confirmed(await watchRequest(overview)), { avatars: {} }, "No live members are visible yet.");
  connectedPlayer(host.session);
  assert.deepEqual(confirmed(await watchRequest(overview, player.session, headers)), shared);
  const publicPhotos = await watchRequest(spectate, player.session, headers);
  assert.deepEqual(confirmed(publicPhotos), shared);
  const publicTag = { "if-none-match": publicPhotos.headers.get("etag") };
  assert.equal((await watchRequest(spectate, undefined, publicTag)).status, 304);
  const snapshots = [host.state, guest.state, started, confirmed(await get(player.session)),
    confirmed(await watchRequest({ lobby, overview: 1 })), confirmed(await watchRequest({ lobby, spectate: started.game.id }))];
  assert.doesNotMatch(JSON.stringify(snapshots), /data:image|avatar|accountId|guestHash|tokenHash/);
  const stored = db.prepare("SELECT members, game FROM catan_lobbies WHERE id = ?").get(lobby);
  assert.doesNotMatch(JSON.stringify(stored), /data:image|avatar/);
  await edit(a.account, a.cookie, "profile", { name: a.account.name, shareCatanPhoto: false });
  assert.deepEqual(confirmed(await watchRequest(spectate, undefined, publicTag)), { avatars: {} });
  assert.deepEqual(confirmed(await watchRequest(overview, undefined, publicTag)), { avatars: {} });
  assert.deepEqual(confirmed(await watchRequest(query, guest.session, publicTag)), { avatars: {} });
  assert.deepEqual(confirmed(await watchRequest(query, host.session, { cookie: a.cookie })), shared);
  await edit(a.account, a.cookie, "profile", { name: a.account.name, avatar: otherThumbnail, shareCatanPhoto: true });
  assert.deepEqual(confirmed(await watchRequest(spectate, undefined, publicTag)), { avatars: { [host.state.me.id]: otherThumbnail } });
  confirmed(await command(host.session, "settings", { spectatorsAllowed: false }));
  assert.equal((await watchRequest(spectate, undefined, publicTag)).status, 404);
  assert.deepEqual(confirmed(await watchRequest(overview)), { avatars: {} });
});

leaderboardTest("Only a new account imports its provider picture, without exposing the source URL", async () => {
  let calls = 0;
  const firstLogin = () => login("with-photo", "google", async () => { calls++; return googlePic; });
  const { cookie, account } = await firstLogin();
  const pending = await (await profile(requestWith(cookie))).json();
  assert.equal(pending.initialPhoto, true);
  assert.equal(JSON.stringify(pending).includes(googlePic), false);
  assert.equal((await requestPhoto("", account.id)).status, 403);
  assert.equal((await requestPhoto(cookie, "different-account")).status, 403);
  const savedFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(url, googlePic);
      assert.equal(init.redirect, "manual");
      assert.equal(new Headers(init.headers).has("cookie"), false);
      return new Response(new Uint8Array([255, 216, 255, 217]), { headers: { "content-type": "image/jpeg" } });
    };
    const result = await requestPhoto(cookie, account.id);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("content-type"), "image/jpeg");
    assert.match(result.headers.get("cache-control"), /no-store/);
  } finally { globalThis.fetch = savedFetch; }
  await edit(account, cookie, "profile", { name: "Rosa" });
  assert.equal((await edit(account, cookie, "initial-photo", { avatar: thumbnail })).status, 400, "Legacy automatic import is disabled");
  const imported = await (await edit(account, cookie, "profile", { name: "Rosa", avatar: thumbnail })).json();
  assert.deepEqual(imported.profile, { ...account, name: "Rosa", avatar: thumbnail });
  assert.equal((await requestPhoto(cookie, account.id)).status, 404);
  await edit(account, cookie, "profile", { name: "Rosa", avatar: null });
  assert.equal((await firstLogin()).account.avatar, null);
  assert.equal(calls, 1);
});

leaderboardTest("Manual removal, expiry and provider failure all leave the profile usable", async () => {
  for (const reason of ["remove", "expire", "missing", "offline"]) {
    const { cookie, account } = await login(reason, "steam", async () => {
      if (reason === "offline") throw new Error("provider unavailable");
      if (reason === "missing") return null;
      return "https://avatars.steamstatic.com/" + "a".repeat(40) + "_full.jpg";
    });
    if (reason === "remove") await edit(account, cookie, "profile", { name: "Robin", avatar: null });
    if (reason === "expire") db.prepare("UPDATE initial_photos SET expires_at = 0 WHERE account_id = ?").run(account.id);
    assert.equal((await requestPhoto(cookie, account.id)).status, 404);
    assert.equal((await (await profile(requestWith(cookie))).json()).profile.avatar, null);
    const saved = await edit(account, cookie, "profile", { name: "Robin", avatar: thumbnail });
    assert.equal((await saved.json()).profile.avatar, thumbnail);
  }
});

leaderboardTest("The avatar endpoint accepts no redirects, oversized files or active content", async () => {
  const { cookie, account } = await login("photo-limits", "google", async () => googlePic);
  const original = globalThis.fetch;
  try {
    for (const response of [
      Response.redirect("https://other.test/"),
      new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }),
      new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { "content-type": "image/png" } }),
    ]) {
      globalThis.fetch = async () => response;
      assert.equal((await requestPhoto(cookie, account.id)).status, 404);
    }
  } finally { globalThis.fetch = original; }
});

leaderboardTest("Profile updates require a valid session, the current profile and a thumbnail", async () => {
  const { cookie, account } = await login("validation");
  const payload = { name: "A", avatar: null };
  assert.equal((await edit(account, "", "profile", payload)).status, 401);
  assert.equal((await edit(account, cookie, "profile", { ...payload, accountId: "elsewhere" })).status, 409);
  for (const invalid of [{ name: "" }, { name: "X".repeat(25) }, { avatar: "data:image/svg+xml,<svg/>" },
    { avatar: "data:image/jpeg;base64,YQ==" }, { avatar: "https://other.test/photo" }]) {
    assert.equal((await edit(account, cookie, "profile", { ...payload, ...invalid })).status, 400);
  }
  assert.equal((await edit(account, cookie, "win", { wins: 50 })).status, 400);
  assert.equal((await edit(account, cookie, "logout")).status, 200);
  assert.equal((await edit(account, cookie, "profile", payload)).status, 401);
  const again = await login("validation");
  db.prepare("UPDATE account_sessions SET expires_at = 0 WHERE account_id = ?").run(account.id);
  assert.equal((await (await profile(requestWith(again.cookie))).json()).profile, null);
});

leaderboardTest("Leaderboard ranks tied accounts across page boundaries and never returns sign-in information", async () => {
  for (let i = 0; i < 23; i++) {
    const id = "tie-" + i;
    db.prepare("INSERT INTO accounts (id, name, identity_hash) VALUES (?, ?, ?)").run(id, "Identischer Name", "private-" + i);
    db.prepare("INSERT INTO account_public_profiles (account_id, published_at) VALUES (?, ?)").run(id, Date.now());
    db.prepare("INSERT INTO catan_wins (game_id, account_id, won_at) VALUES (?, ?, ?)").run(id, id, Date.now());
  }
  db.prepare("INSERT INTO catan_wins (game_id, account_id, won_at) VALUES (?, ?, ?)").run("bonus-1", "tie-0", Date.now());
  db.prepare("INSERT INTO catan_wins (game_id, account_id, won_at) VALUES (?, ?, ?)").run("bonus-2", "tie-1", Date.now());
  const first = await ranking();
  const next = await ranking("", first.entries.length);
  assert.equal(first.hasMore, true);
  assert.equal(first.entries.length, 20);
  assert.equal(next.hasMore, false);
  assert.equal(next.entries.length, 3);
  assert.equal(new Set([...first.entries, ...next.entries].map(e => e.id)).size, 23);
  assert.equal(first.entries.at(-1).rank, 3);
  assert.equal(next.entries[0].rank, 3);
  assert.doesNotMatch(JSON.stringify(next), /private-|identity_hash|guest_hash/);
  assert.equal((await leaderboard(requestWith("", "/api/catan/leaderboard?offset=-1"))).status, 400);
});

leaderboardTest("Unlisted profiles never affect ranks and each new avatar needs separate approval", async () => {
  const hidden = await login("hidden");
  const { cookie, account } = await login("consent");
  for (const [id, player] of [hidden, hidden, hidden, { account }].entries()) {
    db.prepare("INSERT INTO catan_wins (game_id, account_id, won_at) VALUES (?, ?, ?)").run("game-" + id, player.account.id, Date.now());
  }
  const save = (visibility, avatar) => edit(account, cookie, "profile", { name: account.name, visibility, avatar });
  const result = await (await save(undefined, thumbnail)).json();
  assert.equal(result.wins, 1);
  assert.deepEqual(result.visibility, { leaderboard: false, avatar: false });
  assert.deepEqual((await ranking()).entries, []);
  for (const invalid of [{ leaderboard: false, avatar: true }, { leaderboard: "true", avatar: false }, {}, null]) {
    assert.equal((await save(invalid, thumbnail)).status, 400);
  }
  await save({ leaderboard: true, avatar: false });
  assert.deepEqual((await ranking()).entries, [{ ...account, rank: 1, wins: 1 }], "Private wins do not change another player's rank");
  await save({ avatar: true }, thumbnail);
  assert.equal((await ranking()).entries[0].avatar, thumbnail);
  await save(undefined, thumbnail);
  assert.equal((await ranking()).entries[0].avatar, null, "Replacing the photo automatically resets photo consent");
  await save({ leaderboard: false, avatar: false });
  await save({ avatar: true }, thumbnail);
  assert.deepEqual((await ranking()).entries, []);
  assert.equal((await (await profile(requestWith(cookie))).json()).wins, 1);
});

leaderboardTest("Account export isolates the current profile, seats and browser's unexpired guest wins", async () => {
  const { cookie, account } = await login("export", "google", async () => googlePic);
  const other = await login("other");
  const guest = await post({ action: "create", name: "Gast", playerName: "Andere Person", targetPoints: 8 });
  const guestCookie = guest.headers.get("set-cookie").split(";")[0];
  const guestHash = createHash("sha256").update("guest:" + guestCookie.split("=")[1]).digest("hex");
  const loginCookie = cookie + "; " + guestCookie;
  const lobby = confirmed(guest).session.lobbyId;
  confirmed(await post({ action: "join", code: lobby, playerName: "Mein Alias" }, undefined, undefined, cookie));
  const now = Date.now();
  const insert = db.prepare("INSERT INTO catan_wins (game_id, account_id, guest_hash, won_at) VALUES (?, ?, ?, ?)");
  insert.run("account-win", account.id, null, now);
  insert.run("other-win", other.account.id, null, now);
  insert.run("pending", null, guestHash, now);
  insert.run("expired", null, guestHash, now - 366 * 86400000);
  insert.run("other-guest", null, "other-guest-hash", now);
  const details = await (await profile(requestWith(loginCookie))).json();
  assert.equal(details.guestWins, 1);
  await edit(account, loginCookie, "skip");
  await edit(account, loginCookie, "profile", { name: "Export", visibility: { leaderboard: true, avatar: false } });
  assert.equal((await edit(account, "", "export")).status, 401);
  assert.equal((await edit(other.account, loginCookie, "export")).status, 409);
  assert.equal((await edit(account, loginCookie, "export", {}, "https://other.test")).status, 403);
  const response = await edit(account, loginCookie, "export");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.match(response.headers.get("content-disposition"), /attachment/);
  const json = await response.text();
  for (const secret of [other.account.id, guestHash, googlePic, lobby, "Andere Person", "other-win", "expired", "other-guest", "hash", "token"]) {
    assert.equal(json.includes(secret), false, secret);
  }
  const data = JSON.parse(json);
  assert.equal(data.profile.id, account.id);
  assert.equal(data.profile.name, "Export");
  assert.ok(data.profile.leaderboardPublishedAt);
  assert.equal(data.profile.avatarPublishedAt, null);
  assert.equal(data.profile.catanPhotoSharedAt, null);
  assert.equal(data.photoImport.provider, "google");
  assert.equal(data.sessions.length, 1);
  assert.deepEqual(data.catanWins, [{ gameId: "account-win", wonAt: now }]);
  assert.deepEqual(data.pendingGuestWinsOnThisBrowser, [{ gameId: "pending", wonAt: now }]);
  assert.deepEqual(data.skippedGuestWins, [{ wins: 1, thisBrowser: 1 }]);
  assert.deepEqual(data.catanSeats.map(s => s.roundName), ["Mein Alias"]);
  await edit(account, loginCookie, "claim");
  assert.equal(db.prepare("SELECT account_id FROM catan_wins WHERE game_id = 'expired'").get().account_id, null);
  assert.equal(db.prepare("SELECT account_id FROM catan_wins WHERE game_id = 'pending'").get().account_id, account.id);
});

leaderboardTest("Deleting an account needs a recent login, erases its records and leaves live play intact", async () => {
  const { account, cookie } = await login("delete", "google", async () => googlePic);
  const other = await login("other");
  await edit(account, cookie, "profile", { name: "Löschen", visibility: { leaderboard: true, avatar: false } });
  const lobby = confirmed(await post({ action: "create", name: "Abend", playerName: "Alias", targetPoints: 8 }, undefined, undefined, cookie));
  const { lobbyId } = lobby.session;
  const opponent = confirmed(await post({ action: "join", code: lobbyId, playerName: "Gegner" }, undefined, undefined, other.cookie));
  db.prepare("UPDATE accounts SET avatar = ? WHERE id = ?").run(thumbnail, account.id);
  db.prepare("INSERT INTO account_catan_photos (account_id, shared_at) VALUES (?, ?)").run(account.id, Date.now());
  const photos = () => watchRequest({ lobby: lobbyId, avatars: 1 }, opponent.session);
  assert.deepEqual(confirmed(await photos()), { avatars: { [lobby.state.me.id]: thumbnail } });
  await winOnline(lobby, lobby);
  const game = confirmed(await command(lobby.session, "start")).state;
  db.prepare("INSERT INTO catan_guest_skips (guest_hash, account_id, wins) VALUES (?, ?, ?)").run("guest", account.id, 1);
  const confirm = { confirmation: "LÖSCHEN" };
  assert.equal((await edit(account, cookie, "delete")).status, 400);
  assert.equal((await edit(account, other.cookie, "delete", confirm)).status, 409);
  assert.equal((await edit(account, cookie, "delete", confirm, "https://other.test")).status, 403);
  db.prepare("UPDATE account_sessions SET expires_at = expires_at - 660000 WHERE account_id = ?").run(account.id);
  assert.equal((await edit(account, cookie, "delete", confirm)).status, 403);
  assert.equal((await (await profile(requestWith(cookie))).json()).recentLogin, false);
  assert.equal((await ranking()).entries[0].id, account.id);
  const fresh = await login("delete", "google");
  const deleted = await edit(account, fresh.cookie, "delete", confirm);
  assert.equal(deleted.status, 200);
  assert.match(deleted.headers.get("set-cookie"), /Max-Age=0/);
  for (const old of [cookie, fresh.cookie]) assert.equal((await (await profile(requestWith(old))).json()).profile, null);
  for (const table of ["account_sessions", "initial_photos", "account_public_profiles", "account_catan_photos", "catan_guest_skips", "catan_wins"]) {
    assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE account_id = ?`).get(account.id).n, 0, table);
  }
  assert.equal(db.prepare("SELECT * FROM accounts WHERE id = ?").get(account.id), undefined);
  const stored = db.prepare("SELECT * FROM catan_lobbies WHERE id = ?").get(lobbyId);
  assert.equal(stored.revision, game.lobby.revision + 1);
  assert.equal(JSON.stringify(stored).includes(account.id), false);
  assert.equal(JSON.parse(stored.members)[1].owner.accountId, other.account.id);
  assert.equal(JSON.parse(stored.game).id, game.game.id);
  assert.equal((await get(lobby.session)).status, 200);
  assert.equal((await get(opponent.session)).status, 200);
  assert.deepEqual(confirmed(await photos()), { avatars: {} });
  assert.equal((await (await profile(requestWith(other.cookie))).json()).profile.id, other.account.id);
  assert.notEqual((await login("delete", "google")).account.id, account.id);
});

test("ready and presence are private, support simultaneous confirmations and reset when rules change", async () => {
  const a = await create("Bereitschaft");
  const b = confirmed(await join(a.session.lobbyId, "Bela"));
  const state = b.state;
  const { id, revision } = state.lobby;
  const ids = state.members.map(m => m.id);
  assert.deepEqual(state.online.onlineIds, ids);
  assert.deepEqual(state.online.readyIds, []);
  assert.equal(state.online.substitute, false);
  assert.equal(state.online.turnSeconds, 0);
  const responses = await Promise.all([a, b].map(person => post({ action: "ready", vote: true, lobbyId: id, revision }, person.session)));
  responses.forEach(confirmed);
  const both = confirmed(await get(a.session));
  assert.deepEqual(both.online.readyIds.sort(), ids.sort());
  assert.equal(both.lobby.revision, revision + 2);
  assert.deepEqual(confirmed(await command(a.session, "ready", { vote: false })).state.online.readyIds, [b.state.me.id]);
  const settings = { turnSeconds: 90, substitute: true };
  assert.equal((await command(b.session, "settings", settings)).status, 403);
  for (const invalid of [{ turnSeconds: 1 }, { turnSeconds: "90" }, { substitute: 1 }]) {
    assert.equal((await command(a.session, "settings", invalid)).status, 400);
  }
  const changed = confirmed(await command(a.session, "settings", settings)).state;
  assert.deepEqual(changed.online.readyIds, []);
  assert.equal((await post({ action: "ready", vote: true, lobbyId: id, revision }, b.session)).status, 409);
  db.prepare("UPDATE catan_lobbies SET presence = ? WHERE id = ?").run("{}", id);
  const pulse = confirmed(await watchRequest({ lobby: id, since: changed.lobby.revision }, b.session));
  assert.deepEqual(Object.keys(pulse).sort(), ["online", "revision", "serverNow"]);
  assert.deepEqual(pulse.online.onlineIds, [b.state.me.id]);
  const peek = confirmed(await watchRequest({ lobby: id, peek: 1 }, a.session));
  assert.deepEqual(peek.online.onlineIds, [b.state.me.id]);
  assert.equal(peek.lobby.revision, changed.lobby.revision);
  assert.equal((await watchRequest({ lobby: id, since: changed.lobby.revision })).status, 401);
  assert.equal(confirmed(await watchRequest({ lobby: id, overview: 1 })).online, undefined);
});

test("aborting requires an absolute majority, is reversible before that and never affects a rematch", async () => {
  const a = await create("Abstimmung zum Abbruch");
  const id = a.session.lobbyId;
  const players = [a];
  for (const name of ["Bea", "Chris", "Dirk"]) players.push(confirmed(await join(id, name)));
  confirmed(await command(a.session, "settings", { turnSeconds: 60, substitute: true, spectatorsAllowed: true }));
  const started = confirmed(await command(a.session, "start")).state;
  assert.equal(started.online.abortNeeded, 3);
  assert.ok(started.online.deadline > started.serverNow + 55_000);
  assert.equal((await command(a.session, "settings", { turnSeconds: 0 })).status, 400);
  assert.equal((await command(a.session, "settings", { substitute: false })).status, 400);
  assert.equal((await command(a.session, "ready", { vote: true })).status, 409);
  const vote = (index, value = true) => post({ action: "abortVote", vote: value, gameId: started.game.id, lobbyId: id, revision: started.lobby.revision }, players[index].session);
  const voted = confirmed(await vote(0)).state;
  assert.deepEqual(voted.online.abortVotes, [a.state.me.id]);
  assert.equal(confirmed(await vote(0)).state.lobby.revision, voted.lobby.revision);
  assert.deepEqual(confirmed(await vote(0, false)).state.online.abortVotes, []);
  (await Promise.all([vote(1), vote(2)])).forEach(confirmed);
  const split = confirmed(await get(a.session));
  assert.equal(split.online.abortVotes.length, 2);
  assert.equal(split.online.deadline, started.online.deadline);
  assert.equal(split.game.id, started.game.id);
  const ended = confirmed(await vote(3)).state;
  assert.equal(ended.game, null);
  assert.equal(ended.lobby.spectatorsAllowed, false);
  assert.equal(ended.online.deadline, null);
  assert.deepEqual(ended.online.abortVotes, []);
  assert.equal(ended.members.length, 4);
  assert.equal(db.prepare("SELECT count(*) n FROM catan_wins WHERE game_id = ?").get(started.game.id).n, 0);
  const rematch = confirmed(await command(a.session, "start")).state;
  assert.equal(rematch.online.turnSeconds, 60);
  assert.equal(rematch.online.substitute, true);
  assert.deepEqual(rematch.online.abortVotes, []);
  assert.equal((await vote(0)).status, 409);
});

test("competing refreshes count one roll and one elapsed turn when a deadline expires", async () => {
  const host = await create("Zugstatistik bei Zeitablauf");
  const { lobbyId } = host.session;
  const guest = confirmed(await join(lobbyId, "Ben"));
  confirmed(await command(host.session, "settings", { turnSeconds: 60 }));
  const { game } = confirmed(await command(host.session, "start")).state;
  // Let the server resolve the ballot and both founding rounds before timing the first turn.
  const expire = db.prepare("UPDATE catan_lobbies SET online = json_set(online, '$.deadline', 1) WHERE id = ?");
  for (let i = 0; i < 1 + game.players.length * 2; i++) {
    expire.run(lobbyId);
    confirmed(await get(host.session));
  }
  const ready = confirmed(await get(host.session));
  assert.equal(ready.game.phase, "roll");
  const start = Date.now() - 60_000;
  db.prepare("UPDATE catan_lobbies SET game = json_set(game, '$.turnStartedAt', ?) WHERE id = ?").run(start, lobbyId);
  expire.run(lobbyId);
  const results = await Promise.all([get(host.session), get(guest.session)]);
  for (const response of [...results, await get(host.session)]) {
    const state = confirmed(response);
    assert.equal(state.lobby.revision, ready.lobby.revision + 1);
    assert.equal(state.game.turn, 2);
    assert.equal(state.game.statistics.dice.reduce((sum, n) => sum + n, 0), 1);
    assert.deepEqual(state.game.statistics.players.map(p => p.turns), [1, 0]);
    assert.equal(state.game.statistics.history.filter(frame => frame.roll).length, 1);
    assert.ok(!("turnStartedAt" in state.game));
  }
  const saved = JSON.parse(db.prepare("SELECT game FROM catan_lobbies WHERE id = ?").get(lobbyId).game);
  assert.equal(saved.statistics.dice.reduce((sum, n) => sum + n, 0), 1);
  assert.deepEqual(saved.statistics.players.map(p => p.turns), [1, 0]);
  assert.ok(saved.statistics.players[0].turnMs >= 60_000);
  assert.equal(saved.statistics.players[0].turnMs, saved.turnStartedAt - start);
});

test("an absent seat is represented exactly once under competing reads, then resumes without bot actions", async () => {
  const a = await create("Bot vertritt");
  const id = a.session.lobbyId;
  const b = confirmed(await join(id, "Ben"));
  confirmed(await command(a.session, "settings", { substitute: true }));
  const started = confirmed(await command(a.session, "start")).state;
  db.prepare("UPDATE catan_lobbies SET presence = ?, online = json_set(online, '$.startedAt', ?) WHERE id = ?")
    .run(JSON.stringify({ [a.state.me.id]: Date.now() }), Date.now() - 91_000, id);
  const results = await Promise.all([get(a.session), get(a.session)]);
  for (const result of results) {
    const current = confirmed(result);
    assert.deepEqual(current.online.botIds, [b.state.me.id]);
    assert.deepEqual(current.game.mapVote.votes, { [b.state.me.id]: true });
    assert.equal(current.lobby.revision, started.lobby.revision + 1);
  }
  const back = confirmed(await get(b.session));
  assert.deepEqual(back.online.botIds, []);
  assert.equal(back.lobby.revision, started.lobby.revision + 1);
  assert.deepEqual(back.game.mapVote.votes, { [b.state.me.id]: true });
});
