import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test, { after } from "node:test";
import { build } from "esbuild";
import { createLocalWorker } from "./local-worker.mjs";
import { applyCatanAction, emptyResources, legalRoads, legalSettlements } from "../lib/catan.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const { outputFiles: [{ text: script }] } = await build({
  entryPoints: [resolve(root, "worker/index.ts")], write: false, bundle: true, platform: "browser", format: "esm", target: "es2022", logLevel: "silent", external: ["cloudflare:workers"],
  // Keep the real Worker upgrade path and API. Only the unrelated application renderer is replaced.
  plugins: [{ name: "test-router", setup(bundle) {
    bundle.onResolve({ filter: /^catan-api$/ }, () => ({ path: resolve(root, "app/api/catan/route.ts"), namespace: "file" }));
    bundle.onResolve({ filter: /^vinext\/server\/app-router-entry$/ }, () => ({ path: "router", namespace: "test" }));
    bundle.onResolve({ filter: /^vinext\/server\/image-optimization$/ }, () => ({ path: "images", namespace: "test" }));
    bundle.onLoad({ filter: /.*/, namespace: "test" }, ({ path }) => ({ loader: "js", contents: path === "router"
      ? "import { GET, POST } from 'catan-api'; export default { fetch(request) { return new URL(request.url).pathname === '/api/catan' ? (request.method === 'POST' ? POST(request) : GET(request)) : new Response('Not found', {status:404}); } };"
      : "export const DEFAULT_DEVICE_SIZES=[]; export const DEFAULT_IMAGE_SIZES=[]; export const handleImageOptimization=()=>new Response('unused');" }));
  } }],
});
const mf = createLocalWorker({
  script, binding: "CATAN_LIVE", exportName: "CatanLobbyLive", databaseId: "catan-live-tests",
});
const clients = [];
after(async () => {
  for (const { socket } of clients) if (socket.readyState === WebSocket.OPEN) socket.close();
  await mf.dispose();
});
const seededDatabase = await mf.getD1Database("DB");
for (const migration of ["0007_catan.sql", "0008_catan_nearby.sql"]) {
  const source = await readFile(resolve(root, "drizzle", migration), "utf8");
  await seededDatabase.exec(source.replaceAll("--> statement-breakpoint", "").replace(/\s+/g, " "));
}

async function post(body, session) {
  const response = await mf.dispatchFetch("https://gameson.test/api/catan", { method: "POST", headers: { "content-type": "application/json", ...(session ? { authorization: `Bearer ${session.token}` } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function get(session) {
  const response = await mf.dispatchFetch(`https://gameson.test/api/catan?lobby=${session.lobbyId}`, { headers: { authorization: `Bearer ${session.token}` } });
  return { status: response.status, body: await response.json() };
}
async function create(name) { const result = await post({ action: "create", name, playerName: "Anna" }); assert.equal(result.status, 200); return result.body; }
async function join(session, playerName) { const result = await post({ action: "join", code: session.lobbyId, playerName }); assert.equal(result.status, 200); return result.body; }
async function command(session, action, extra = {}) { const current = await get(session); return post({ action, lobbyId: session.lobbyId, revision: current.body.lobby.revision, ...extra }, session); }

async function connect(session, token = session.token) {
  const response = await mf.dispatchFetch(`https://gameson.test/api/catan/live?lobby=${session.lobbyId}`, { headers: { upgrade: "websocket", origin: "https://gameson.test" } });
  assert.equal(response.status, 101);
  const socket = response.webSocket;
  assert.ok(socket);
  const messages = []; const pending = [];
  function drain() {
    for (let i = pending.length - 1; i >= 0; i--) {
      const waiter = pending[i]; const index = messages.findIndex((message) => !message.consumed && waiter.predicate(message.value));
      if (index < 0) continue;
      messages[index].consumed = true; pending.splice(i, 1); clearTimeout(waiter.timer); waiter.resolve(messages[index].value);
    }
  }
  socket.addEventListener("message", (event) => { messages.push({ value: JSON.parse(event.data), consumed: false }); drain(); });
  socket.accept();
  const client = {
    socket, messages,
    send(message) { socket.send(JSON.stringify(message)); },
    next(predicate = () => true, timeout = 5000) { return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, timer: setTimeout(() => { pending.splice(pending.indexOf(waiter), 1); reject(new Error("Live message timed out")); }, timeout) };
      pending.push(waiter); drain();
    }); },
  };
  clients.push(client);
  if (token !== null) client.send({ type: "authenticate", token });
  return client;
}

test("spectator lists follow authenticated player sockets, independently of saves, spectators and revisions", async () => {
  const host = await create("Live-Zuschauen");
  const { lobbyId } = host.session;
  const guest = await join(host.session, "Ben");
  assert.equal(guest.state.lobby.spectatorsAllowed, false);
  assert.equal((await command(host.session, "settings", { spectatorsAllowed: true })).status, 200);
  const started = (await command(host.session, "start")).body.state;
  const round = { id: started.game.id, phase: "map_vote", turn: 0, playerCount: 2 };
  async function read(query) {
    const response = await mf.dispatchFetch(`https://gameson.test/api/catan?${query}`);
    assert.equal(response.status, 200);
    return response.json();
  }
  async function check(visible) {
    const { rounds } = await read("nearby=1");
    const overview = await read(`overview=1&lobby=${lobbyId}`);
    assert.deepEqual(rounds.filter(item => item.lobbyId === lobbyId), visible ? [{ ...round, lobbyId, name: started.lobby.name }] : []);
    assert.deepEqual(overview.rounds, visible ? [round] : []);
    assert.equal(overview.joinable, false);
  }
  const spectate = () => read(`spectate=${round.id}&lobby=${lobbyId}`);
  assert.equal((await spectate()).game.me, null);
  assert.equal((await get(host.session)).status, 200);
  const pending = await connect(host.session, null);
  await check(false);
  const guestTab = await connect(guest.session);
  await guestTab.next(message => message.type === "hello");
  await check(true);
  const secondTab = await connect(guest.session);
  await secondTab.next(message => message.type === "hello");
  guestTab.socket.close();
  await check(true);
  secondTab.socket.close();
  assert.equal((await spectate()).game.id, round.id);
  await check(false);

  pending.send({ type: "authenticate", token: host.session.token });
  const hello = await pending.next(message => message.type === "hello");
  assert.equal(hello.state.lobby.revision, started.lobby.revision);
  await check(true);
  for (const spectatorsAllowed of [false, true]) {
    const changed = await command(host.session, "settings", { spectatorsAllowed });
    const live = await pending.next(message => message.type === "state" && message.state.lobby.revision === changed.body.state.lobby.revision);
    assert.equal(live.state.lobby.spectatorsAllowed, spectatorsAllowed);
    await check(spectatorsAllowed);
    const snapshot = await mf.dispatchFetch(`https://gameson.test/api/catan?spectate=${round.id}&lobby=${lobbyId}`);
    assert.equal(snapshot.status, spectatorsAllowed ? 200 : 404);
  }
  // Keep the tab open across the final result. Even a delayed publication
  // must not keep the game discoverable once D1 holds the win.
  await seededDatabase.prepare(`UPDATE catan_lobbies SET revision = revision + 1,
    game = json_set(game, '$.phase', 'finished', '$.winner', ?) WHERE id = ?`).bind(host.state.me.id, lobbyId).run();
  await check(false);
  assert.equal((await spectate()).game.winner, host.state.me.id);
  pending.socket.close();
});

test("reactions travel between players without echo, history, spoofed identity or cross-lobby messages", async () => {
  const host = await create("Reaktionen");
  const guest = await join(host.session, "Ben");
  const third = await join(host.session, "Clara");
  const other = await create("Andere Reaktionen");
  const started = (await command(host.session, "start")).body.state;
  const gameId = started.game.id;
  const live = await Promise.all([host, guest, third, other].map(seat => connect(seat.session)));
  const [anna, ben, clara, stranger] = live;
  await Promise.all(live.map(client => client.next(message => message.type === "hello")));
  const pending = await connect(host.session, null);
  const reaction = (reaction, playerId) => ({ type: "reaction", gameId, reaction, playerId });
  const a = host.state.me.id, b = guest.state.me.id;
  const receive = client => client.next(message => message.type === "reaction");
  const reactions = client => client.messages.map(message => message.value).filter(message => message.type === "reaction");

  anna.send({ ...reaction("angry", b), gameId: "old-round" });
  anna.send(reaction("invalid", b));
  anna.send({ ...reaction("smug", b), name: "Ben", color: "red" });
  ben.send(reaction("despair", a));
  assert.deepEqual(await receive(anna), reaction("despair", b));
  assert.deepEqual(await receive(ben), reaction("smug", a));
  assert.deepEqual(new Set([await receive(clara), await receive(clara)]), new Set([reaction("smug", a), reaction("despair", b)]));
  assert.deepEqual(reactions(anna), [reaction("despair", b)]);
  assert.deepEqual(reactions(ben), [reaction("smug", a)]);
  assert.deepEqual(reactions(stranger), []);
  assert.deepEqual(reactions(pending), []);
  pending.send(reaction("love", a));
  assert.equal((await pending.next()).type, "revoked");

  const fresh = await connect(guest.session);
  assert.equal((await fresh.next()).type, "hello");
  const burst = ["angry", "smug", "despair", "pleading", "cheer", "love", "love"];
  for (const emoji of burst) anna.send({ type: "reaction", gameId, reaction: emoji });
  for (const emoji of burst) {
    for (const peer of [ben, clara, fresh]) assert.deepEqual(await receive(peer), reaction(emoji, a));
  }
  assert.equal(reactions(anna).length, 1);
  assert.equal(reactions(stranger).length, 0);
  const after = (await get(host.session)).body;
  assert.equal(after.lobby.revision, started.lobby.revision);
  assert.deepEqual(after.game, started.game);
  for (const client of [...live, fresh]) client.socket.close();
});

test("map pings are temporary, bound to the current island and limited per player", async () => {
  const host = await create("Karten-Ping");
  const guest = await join(host.session, "Ben");
  const other = await create("Andere Insel");
  const started = (await command(host.session, "start")).body.state;
  const live = await Promise.all([host, guest, other].map(seat => connect(seat.session)));
  const [anna, ben, outsider] = live;
  await Promise.all(live.map(client => client.next(message => message.type === "hello")));
  const ping = { type: "map_ping", gameId: started.game.id, mapId: started.game.mapVote.id, x: .25, y: .75 };
  const received = client => client.messages.filter(({ value }) => value.type === "map_ping").map(({ value }) => value);
  const pending = await connect(host.session, null);
  for (const invalid of [{ gameId: "old" }, { mapId: "old" }, { mapId: undefined }, { x: -.01 }, { y: 1.01 }, { x: "1" }, { y: null }]) {
    anna.send({ ...ping, ...invalid });
  }
  anna.send({ ...ping, playerId: guest.state.me.id, name: "Ben", color: "red" });
  assert.deepEqual(await ben.next(), { ...ping, playerId: host.state.me.id });
  assert.deepEqual(received(anna), []);
  assert.deepEqual(received(outsider), []);
  assert.deepEqual(received(pending), []);
  pending.send(ping);
  assert.equal((await pending.next()).type, "revoked");

  const fresh = await connect(guest.session);
  assert.equal((await fresh.next()).type, "hello");
  for (let i = 0; i < 20; i++) anna.send({ ...ping, x: 0, y: 1 });
  // A reaction follows the burst over the same socket, using a separate budget.
  anna.send({ type: "reaction", gameId: ping.gameId, reaction: "love" });
  for (const client of [ben, fresh]) await client.next(message => message.type === "reaction");
  assert.ok(received(fresh).length > 0 && received(fresh).length < 20);
  assert.deepEqual(received(fresh), received(ben).slice(1));
  assert.ok(received(fresh).every(({ x, y }) => x === 0 && y === 1));
  ben.send(ping);
  assert.deepEqual(await anna.next(), { ...ping, playerId: guest.state.me.id });
  const after = (await get(host.session)).body;
  assert.equal(after.lobby.revision, started.lobby.revision);
  assert.deepEqual(after.game, started.game);
  for (const client of [...live, fresh]) client.socket.close();
});

test("four clients receive builds, public cheat reports and automatic settlement with private receipts", async () => {
  const a = await create("Vier Live-Geräte"); const b = await join(a.session, "Ben"); const c = await join(a.session, "Clara"); const d = await join(a.session, "David");
  const seats = [a, b, c, d];
  const live = await Promise.all(seats.map((seat) => connect(seat.session)));
  const hello = await Promise.all(live.map((client) => client.next((message) => message.type === "hello")));
  hello.forEach((message, i) => { assert.equal(message.state.me.id, seats[i].state.me.id); assert.equal(message.state.members.length, 4); });
  const started = await command(a.session, "start"); assert.equal(started.status, 200);
  const initial = await Promise.all(live.map((client) => client.next((message) => message.type === "state" && message.state.lobby.revision === started.body.state.lobby.revision)));
  assert.equal(initial[0].state.game.phase, "map_vote");
  let ready = started.body.state;
  for (let i = 0; i < seats.length; i++) {
    const voted = await command(seats[i].session, "move", { move: { type: "map_vote", mapId: ready.game.mapVote.id, accept: true } });
    assert.equal(voted.status, 200); ready = voted.body.state;
    const ballots = await Promise.all(live.map((client) => client.next((message) => message.type === "state" && message.state.lobby.revision === ready.lobby.revision)));
    for (const { state } of ballots) {
      assert.equal(state.game.phase, i === seats.length - 1 ? "setup_settlement" : "map_vote");
      if (state.game.mapVote) assert.equal(Object.keys(state.game.mapVote.votes).length, i + 1);
    }
  }
  const actorId = started.body.state.game.players[started.body.state.game.currentPlayer].id;
  const actor = seats.find((seat) => seat.state.me.id === actorId);
  const position = legalSettlements(started.body.state.game, actorId, true)[0];
  const begin = performance.now();
  const built = await post({ action: "move", lobbyId: a.session.lobbyId, revision: ready.lobby.revision, move: { type: "build", building: "settlement", position } }, actor.session);
  assert.equal(built.status, 200);
  const updates = await Promise.all(live.map((client) => client.next((message) => message.type === "state" && message.state.lobby.revision === built.body.state.lobby.revision)));
  assert.ok(performance.now() - begin < 2000, "The push arrives before the old 2.5-second polling interval.");
  updates.forEach(({ state }, i) => {
    assert.equal(state.game.board.vertices[position].owner, actorId);
    assert.equal(state.game.me.id, seats[i].state.me.id);
    assert.equal(state.game.sequence, built.body.state.game.sequence);
    assert.equal(state.game.deck, undefined);
    state.game.players.forEach((player) => { assert.equal(player.resources, undefined); assert.equal(player.development, undefined); });
    assert.ok(!JSON.stringify(state).includes("tokenHash"));
    assert.ok(state.game.notifications.every((notice) => notice.playerId === null || notice.playerId === state.me.id));
  });
  assert.equal(initial[0].state.game.board.vertices[position].owner, null);

  const statesAt = (revision, timeout) => Promise.all(live.map((client) =>
    client.next((message) => message.type === "state" && message.state.lobby.revision === revision, timeout)));
  // Finish setup with legal moves, then fund the penalty and one road from the bank.
  const saved = await seededDatabase.prepare("SELECT game FROM catan_lobbies WHERE id = ?").bind(a.session.lobbyId).first();
  let base = JSON.parse(saved.game);
  while (base.phase.startsWith("setup")) {
    const playerId = base.players[base.currentPlayer].id;
    const road = base.phase === "setup_road";
    const positions = road ? legalRoads(base, playerId, base.setupVertex) : legalSettlements(base, playerId, true);
    base = applyCatanAction(base, playerId, { type: "build", building: road ? "road" : "settlement", position: positions[0] });
  }
  base = applyCatanAction(base, actorId, { type: "roll" }, () => 0);
  const player = base.players[base.currentPlayer];
  const hand = { ...emptyResources(), wool: 6, wood: 1, brick: 1 };
  for (const resource of Object.keys(hand)) base.bank[resource] += player.resources[resource] - hand[resource];
  player.resources = hand;
  await seededDatabase.prepare("UPDATE catan_lobbies SET game = ? WHERE id = ?").bind(JSON.stringify(base), a.session.lobbyId).run();
  const before = await Promise.all(seats.map(async ({ session }) => (await get(session)).body.game));
  const move = { type: "cheat", resources: { wood: 2, grain: 1 } };
  const other = seats.find((seat) => seat !== actor);
  assert.equal((await command(actor.session, "move", { move: { type: "cheat", resources: { wood: 4 } } })).status, 400);
  assert.equal((await command(other.session, "move", { move })).status, 400);
  const attempt = await command(actor.session, "move", { move });
  assert.equal(attempt.status, 200);
  const { id, expiresAt } = attempt.body.state.game.pendingCheat;
  const pending = await statesAt(attempt.body.state.lobby.revision);
  for (const { state: { game } } of [...pending, attempt.body]) {
    const previous = before.find((prior) => prior.me.id === game.me.id);
    assert.deepEqual(game.pendingCheat, { id, expiresAt, playerId: actorId });
    assert.equal(game.log.at(-1).text, `${player.name} hat gemogelt.`);
    assert.equal(game.log.at(-1).status.text, "Hat gemogelt.");
    assert.equal(game.log.at(-1).status.playerId, actorId);
    assert.deepEqual(game.bank, previous.bank);
    assert.deepEqual(game.players, previous.players);
    assert.deepEqual(game.me.resources, previous.me.resources);
    assert.deepEqual(game.notifications, previous.notifications);
  }

  const report = { type: "catch_cheat", attemptId: id };
  assert.equal((await command(actor.session, "move", { move: report })).status, 400);
  const { id: lobbyId, revision } = attempt.body.state.lobby;
  const challenges = await Promise.all(seats.filter((seat) => seat !== actor).slice(0, 2).map(({ session }) =>
    post({ action: "move", lobbyId, revision, move: report }, session)));
  assert.deepEqual(challenges.map(({ status }) => status).sort(), [200, 409]);
  const reports = await statesAt(revision + 1);
  reports.forEach(({ state: { game } }, index) => {
    assert.ok(!game.pendingCheat);
    assert.deepEqual(game.cheatPenalty, { attemptId: id, playerId: actorId, count: 6 });
    assert.deepEqual(game.bank, base.bank);
    assert.deepEqual(game.players, before[index].players);
    assert.deepEqual(game.me.resources, before[index].me.resources);
    const notices = game.notifications.filter((notice) => notice.id > base.sequence);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].kind, "cheat_caught");
    assert.equal(notices[0].actionId, id);
    assert.equal(notices[0].playerId, null);
    assert.ok(notices[0].message.includes(player.name));
    assert.match(notices[0].message, /2 Holz/);
    assert.match(notices[0].message, /1 Getreide/);
    assert.match(notices[0].message, /6 eigene Karten/);
  });

  const payment = { type: "pay_cheat_penalty", attemptId: id, resources: { wool: 6 } };
  assert.equal((await command(other.session, "move", { move: payment })).status, 400);
  assert.equal((await command(actor.session, "move", { move: { type: "end_turn" } })).status, 400);
  assert.equal((await command(actor.session, "move", { move: { ...payment, resources: { wool: 5 } } })).status, 400);
  const paid = await command(actor.session, "move", { move: payment });
  assert.equal(paid.status, 200);
  const payments = await statesAt(revision + 2);
  payments.forEach(({ state: { game } }, index) => {
    assert.equal(game.cheatPenalty, undefined);
    assert.equal(game.phase, "main");
    assert.deepEqual(game.bank, { ...base.bank, wool: base.bank.wool + 6 });
    const mine = game.me.id === actorId;
    assert.deepEqual(game.me.resources, mine ? { ...hand, wool: 0 } : before[index].me.resources);
    const losses = game.notifications.filter((notice) => notice.id > reports[index].state.game.sequence);
    assert.equal(losses.length, mine ? 1 : 0);
    if (mine) {
      assert.equal(losses[0].tone, "loss");
      assert.equal(losses[0].playerId, actorId);
      assert.equal(losses[0].resources.wool, 6);
    }
  });

  const retry = await command(actor.session, "move", { move: { type: "cheat", resources: { ore: 1 } } });
  assert.equal(retry.status, 200);
  const { game: second, lobby } = retry.body.state;
  assert.notEqual(second.pendingCheat.id, id);
  const waiting = await statesAt(lobby.revision);
  waiting.forEach(({ state: { game } }, index) => {
    assert.equal(game.pendingCheat.resources, undefined);
    assert.deepEqual(game.me.resources, payments[index].state.game.me.resources);
    assert.deepEqual(game.bank, payments[index].state.game.bank);
  });
  // No HTTP reads or further commands may be needed to trigger the live alarm.
  const receipts = await statesAt(lobby.revision + 1, 15000);
  assert.ok(Date.now() >= second.pendingCheat.expiresAt);
  receipts.forEach(({ state: { game } }, index) => {
    assert.ok(!game.pendingCheat);
    assert.deepEqual(game.bank, { ...second.bank, ore: second.bank.ore - 1 });
    const mine = game.me.id === actorId;
    const previous = payments[index].state.game.me.resources;
    assert.deepEqual(game.me.resources, mine ? { ...previous, ore: previous.ore + 1 } : previous);
    const gains = game.notifications.filter((notice) => notice.id > second.sequence);
    assert.equal(gains.length, mine ? 1 : 0);
    if (mine) {
      assert.equal(gains[0].playerId, actorId);
      assert.equal(gains[0].kind, "resources");
      assert.equal(gains[0].tone, "gain");
      assert.equal(gains[0].resources.ore, 1);
    }
  });
  const refreshed = await get(actor.session);
  assert.equal(refreshed.body.lobby.revision, lobby.revision + 1);
  assert.equal(refreshed.body.game.me.resources.ore, 1);

  const road = legalRoads(base, actorId)[0];
  const street = await command(actor.session, "move", { move: { type: "build", building: "road", position: road } });
  const streets = await statesAt(street.body.state.lobby.revision);
  streets.forEach(({ state }) => assert.equal(state.game.board.edges[road].owner, actorId));
  for (const client of live) {
    const settlements = client.messages.filter(({ value }) => value.type === "state" && value.state.lobby.revision === lobby.revision + 1);
    assert.equal(settlements.length, 1);
  }
  live[0].send({ type: "ping" }); assert.equal((await live[0].next((message) => message.type === "pong")).type, "pong");

  const reconnect = await connect(actor.session);
  const baseline = await reconnect.next((message) => message.type === "hello");
  assert.equal(baseline.state.lobby.revision, street.body.state.lobby.revision);
  assert.equal(baseline.state.game.board.edges[road].owner, actorId, "Reconnect gets the current baseline without a historical state replay.");
});

test("player tier, island size, map theme and time of day reach connected guests and survive a reconnect", async () => {
  const host = await create("Live-Größenstufe");
  const guest = await join(host.session, "Ben");
  await join(host.session, "Clara");
  await join(host.session, "David");
  const watcher = await connect(guest.session);
  const automatic = (await watcher.next((message) => message.type === "hello")).state;
  assert.equal(automatic.lobby.playerMode, "auto");
  assert.equal(automatic.lobby.playerTier, "3-4");
  assert.equal(automatic.lobby.islandSize, "auto");
  assert.equal(automatic.lobby.islandTier, "3-4");
  assert.equal(automatic.lobby.mapTheme, "winter");
  assert.equal(automatic.lobby.timeOfDay, "auto");
  assert.ok(Number.isSafeInteger(automatic.serverNow));
  assert.equal(automatic.lobby.capacity, 8);

  const fifth = await join(host.session, "Eva");
  const updated = (await watcher.next((message) => message.type === "state" && message.state.lobby.revision === fifth.state.lobby.revision)).state;
  assert.equal(updated.lobby.playerTier, "5-6");
  assert.equal(updated.lobby.islandTier, "5-6");
  assert.equal(updated.members.length, 5);

  const pinned = await command(host.session, "settings", { playerMode: "7-8", islandSize: "3-4", mapTheme: "classic", timeOfDay: "evening" });
  assert.equal(pinned.status, 200);
  const settings = await watcher.next((message) => message.type === "state" && message.state.lobby.revision === pinned.body.state.lobby.revision);
  assert.equal(settings.state.lobby.mapTheme, "classic");
  assert.equal(settings.state.lobby.timeOfDay, "evening");
  assert.ok(settings.state.serverNow >= automatic.serverNow);
  assert.equal((await command(fifth.session, "leave")).status, 200);
  const manual = (await watcher.next((message) => message.type === "state" && message.state.members.length === 4)).state;
  assert.equal(manual.lobby.playerTier, "7-8");
  assert.equal(manual.lobby.islandSize, "3-4");
  assert.equal(manual.lobby.islandTier, "3-4");
  assert.equal(manual.lobby.mapTheme, "classic");
  assert.equal(manual.lobby.timeOfDay, "evening");
  const reconnect = await connect(guest.session);
  const restored = (await reconnect.next((message) => message.type === "hello")).state;
  assert.ok(restored.serverNow >= manual.serverNow);
  assert.deepEqual(restored, { ...manual, serverNow: restored.serverNow });
});

test("color wishes and their removal reach the other players live", async () => {
  const host = await create("Live-Wunschfarben");
  const guest = await join(host.session, "Ben");
  const watcher = await connect(host.session);
  await watcher.next((message) => message.type === "hello");
  for (const preferredColor of [7, null]) {
    const response = await command(guest.session, "color", { preferredColor });
    assert.equal(response.status, 200);
    const revision = response.body.state.lobby.revision;
    const { state } = await watcher.next((message) => message.type === "state" && message.state.lobby.revision === revision);
    assert.equal(state.members.find((member) => member.id === guest.state.me.id).preferredColor, preferredColor ?? undefined);
  }
});

test("duplicate and out-of-order publications never regress or repeat a viewer state", async () => {
  const a = await create("Live-Reihenfolge"); const b = await join(a.session, "Ben");
  const client = await connect(a.session); await client.next((message) => message.type === "hello");
  const database = await mf.getD1Database("DB");
  const old = await database.prepare("SELECT * FROM catan_lobbies WHERE id = ?").bind(a.session.lobbyId).first();
  const saved = await command(a.session, "settings", { targetPoints: 10 });
  await client.next((message) => message.type === "state" && message.state.lobby.revision === saved.body.state.lobby.revision);
  const current = await database.prepare("SELECT * FROM catan_lobbies WHERE id = ?").bind(a.session.lobbyId).first();
  const namespace = await mf.getDurableObjectNamespace("CATAN_LIVE");
  const stub = namespace.get(namespace.idFromName(a.session.lobbyId));
  const count = client.messages.filter(({ value }) => value.type === "state").length;
  for (const lobby of [current, old, current]) {
    const response = await stub.fetch("https://catan-live.internal/publish", { method: "POST", body: JSON.stringify({ lobbyId: lobby.id, revision: lobby.revision, lobby }) });
    assert.equal(response.status, 204);
  }
  client.send({ type: "ping" }); await client.next((message) => message.type === "pong");
  assert.equal(client.messages.filter(({ value }) => value.type === "state").length, count);
  const other = await connect(b.session); assert.equal((await other.next((message) => message.type === "hello")).state.lobby.revision, current.revision);
});

test("lobby isolation, removal and deletion revoke only the affected subscriptions", async () => {
  const a = await create("Live-Zugang"); const b = await join(a.session, "Ben"); const unrelated = await create("Andere Live-Lobby");
  const [host, guest, stranger] = await Promise.all([connect(a.session), connect(b.session), connect(unrelated.session)]);
  await Promise.all([host, guest, stranger].map((client) => client.next((message) => message.type === "hello")));
  const removed = await command(a.session, "remove", { playerId: b.state.me.id }); assert.equal(removed.status, 200);
  assert.equal((await guest.next((message) => message.type === "revoked")).status, 401);
  await host.next((message) => message.type === "state" && message.state.lobby.revision === removed.body.state.lobby.revision);
  stranger.send({ type: "ping" }); await stranger.next((message) => message.type === "pong");
  assert.equal(stranger.messages.filter(({ value }) => value.type === "state").length, 0);
  const rejected = await connect(b.session); assert.equal((await rejected.next((message) => message.type === "revoked")).status, 401);
  assert.equal((await command(a.session, "leave")).status, 200);
  assert.equal((await host.next((message) => message.type === "revoked")).status, 404);
});

test("upgrades enforce origin and first-frame authentication without URL secrets", async () => {
  const a = await create("Live-Sicherheit");
  const address = `https://gameson.test/api/catan/live?lobby=${a.session.lobbyId}`;
  assert.equal((await mf.dispatchFetch(address)).status, 426);
  assert.equal((await mf.dispatchFetch(address, { headers: { upgrade: "websocket", origin: "https://elsewhere.test" } })).status, 403);
  assert.equal((await mf.dispatchFetch(`${address}&token=${a.session.token}`, { headers: { upgrade: "websocket", origin: "https://gameson.test" } })).status, 400);
  const wrong = await connect(a.session, "a".repeat(64)); assert.equal((await wrong.next((message) => message.type === "revoked")).status, 401);
  const proxy = await mf.dispatchFetch(`http://gameson.test/api/catan/live?lobby=${a.session.lobbyId}`, { headers: { upgrade: "websocket", origin: "https://gameson.test", "x-forwarded-proto": "https" } });
  assert.equal(proxy.status, 101, "HTTPS terminated by the documented reverse proxy retains the correct origin.");
  proxy.webSocket.accept(); proxy.webSocket.close();
});

test("a Durable Object alarm advances an expired ballot without polling and pushes the next deadline", async () => {
  const host = await create("Live-Zugtimer");
  const { lobbyId } = host.session;
  const guest = await join(host.session, "Ben");
  const client = await connect(guest.session);
  await client.next(message => message.type === "hello");
  assert.equal((await command(host.session, "settings", { turnSeconds: 60 })).status, 200);
  const started = (await command(host.session, "start")).body.state;
  const deadline = Date.now() + 500;
  const row = await seededDatabase.prepare(`UPDATE catan_lobbies
    SET online = json_set(online, '$.deadline', ?), revision = revision + 1 WHERE id = ? RETURNING *`)
    .bind(deadline, lobbyId).first();
  const namespace = await mf.getDurableObjectNamespace("CATAN_LIVE");
  const stub = namespace.get(namespace.idFromName(lobbyId));
  await stub.fetch("https://catan-live.internal/publish", { method: "POST", body: JSON.stringify({ lobbyId, revision: row.revision, lobby: row }) });
  const { state } = await client.next(message => message.type === "state" && message.state.game?.phase === "setup_settlement");
  assert.equal(state.lobby.revision, started.lobby.revision + 2);
  assert.equal(state.game.id, started.game.id);
  assert.equal(state.me.id, guest.state.me.id);
  assert.ok(state.online.deadline >= deadline + 60_000);
  assert.ok(state.game.log.some(entry => entry.text.includes("Zeit abgelaufen")));
  client.socket.close();
});
