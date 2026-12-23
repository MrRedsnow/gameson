import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createCatanGame } from "../lib/catan.ts";
import { createLocalWorker } from "./local-worker.mjs";

const { outputFiles } = await build({
  stdin: { resolveDir: fileURLToPath(new URL("../", import.meta.url)), contents: `
    import { GET, POST } from "./app/api/catan/route";
    import { upgradeCatanLive } from "./lib/catan-live-server";
    export { CatanLobbyLive } from "./worker/catan-lobby-live";
    export default { fetch(request) {
      if (request.headers.has("upgrade")) return upgradeCatanLive(request);
      return request.method === "POST" ? POST(request) : GET(request);
    } };
  ` },
  write: false, bundle: true, platform: "browser", format: "esm", target: "es2022", external: ["cloudflare:workers"],
});
const worker = createLocalWorker({ script: outputFiles[0].text, binding: "CATAN_LIVE", exportName: "CatanLobbyLive", databaseId: "catan-resume" });
after(() => worker.dispose());
const db = await worker.getD1Database("DB");
const origin = "https://gameson.test";
const api = origin + "/api/catan";
const digest = value => createHash("sha256").update(value).digest("hex");
const account = "__Host-gameson-session=" + "a".repeat(64);
const other = "__Host-gameson-session=" + "b".repeat(64);
const oldToken = "c".repeat(64);
const hostToken = "d".repeat(64);
const members = [
  { id: "host", name: "Ria", tokenHash: digest(hostToken), owner: { guestHash: "private" } },
  { id: "seat", name: "Sam", tokenHash: digest(oldToken), owner: { accountId: "account-one" } },
];

const mine = (cookie = "") => worker.dispatchFetch(api + "?mine=1", { headers: { cookie } });
const get = (id, token) => worker.dispatchFetch(api + "?lobby=" + id, { headers: { authorization: "Bearer " + token } });
const resume = (lobbyId, cookie = account, headers = {}) => worker.dispatchFetch(api, {
  method: "POST", headers: { origin, cookie, "content-type": "application/json", ...headers },
  body: JSON.stringify({ action: "resume", lobbyId, accountId: "account-one", playerId: "host" }),
});

before(async () => {
  assert.deepEqual(await (await mine()).json(), { seats: [] });
  const now = Date.now();
  for (const [id, token] of [["account-one", "a"], ["account-two", "b"]]) {
    await db.prepare("INSERT INTO accounts (id, name, identity_hash) VALUES (?, ?, ?)").bind(id, "Profil", id).run();
    await db.prepare("INSERT INTO account_sessions (account_id, token_hash, expires_at) VALUES (?, ?, ?)")
      .bind(id, digest(token.repeat(64)), now + 86400000).run();
  }
  const game = createCatanGame(members);
  game.players.find(player => player.id === "seat").resources.ore = 2;
  for (const [id, state, age] of [["WARTEN", null, 60000], ["SPIELT", game, 0],
    ["FERTIG", { ...game, phase: "finished", winner: "host" }, 0], ["VERALT", null, 8 * 86400000]]) {
    await db.prepare(`INSERT INTO catan_lobbies (id, name, normalized_name, host_player_id, members, game, discoverable, created_at, updated_at)
      VALUES (?, ?, ?, 'host', ?, ?, 0, ?, ?)`)
      .bind(id, id, id, JSON.stringify(members), state && JSON.stringify(state), now - age, now - age).run();
  }
});

test("Catan lists only the signed-in player's open seats and refuses unowned, expired and closed places", async () => {
  const response = await mine(account);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await response.json(), { seats: [
    { lobbyId: "SPIELT", name: "SPIELT", playerName: "Sam", playing: true },
    { lobbyId: "WARTEN", name: "WARTEN", playerName: "Sam", playing: false },
  ] });
  assert.deepEqual(await (await mine(other)).json(), { seats: [] });
  assert.equal((await resume("SPIELT", "")).status, 401);
  assert.equal((await resume("SPIELT", account, { origin: "https://other.test" })).status, 403);
  assert.equal((await resume("SPIELT", account, { "content-type": "text/plain" })).status, 403);
  for (const [id, cookie] of [["SPIELT", other], ["FERTIG", account], ["VERALT", account], ["FEHLER", account]]) {
    const denied = await resume(id, cookie);
    assert.equal(denied.status, 404);
    assert.deepEqual(Object.keys(await denied.json()), ["error"]);
  }
  assert.equal((await get("SPIELT", oldToken)).status, 200);
  const waiting = await resume("WARTEN");
  assert.equal(waiting.status, 200);
  const { state } = await waiting.json();
  assert.equal(state.game, null);
  assert.ok(state.online.onlineIds.includes("seat"));
});

test("resuming a live seat rotates only its token, revokes the old socket and preserves the private hand", async t => {
  const client = await worker.dispatchFetch(api + "/live?lobby=SPIELT", { headers: { origin, upgrade: "websocket" } });
  assert.equal(client.status, 101);
  const socket = client.webSocket;
  t.after(() => { if (socket.readyState === WebSocket.OPEN) socket.close(); });
  const next = async () => JSON.parse((await once(socket, "message", { signal: AbortSignal.timeout(5000) }))[0].data);
  socket.accept();
  const hello = next();
  socket.send(JSON.stringify({ type: "authenticate", token: oldToken }));
  const before = (await hello).state;
  const revoked = next();
  const response = await resume("SPIELT");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const { session, state } = await response.json();
  assert.equal((await revoked).type, "revoked");
  assert.equal(session.lobbyId, "SPIELT");
  assert.notEqual(session.token, oldToken);
  assert.equal(state.lobby.revision, before.lobby.revision + 1);
  assert.deepEqual(state.me, { id: "seat", name: "Sam" });
  assert.deepEqual(state.game, before.game);
  assert.equal(state.game.me.resources.ore, 2);
  assert.doesNotMatch(JSON.stringify(state), /accountId|guestHash|tokenHash|account-one|private/);
  assert.equal((await get("SPIELT", oldToken)).status, 401);
  assert.equal((await get("SPIELT", session.token)).status, 200);
  assert.equal((await get("SPIELT", hostToken)).status, 200);
});
