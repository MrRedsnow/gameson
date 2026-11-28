import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const roomsUrl = "https://gameson.test/api/baintpall/rooms";
const { outputFiles: [{ text: script }] } = await build({
  stdin: {
    contents: `import { routeBaintpallRoom, BaintpallRoom } from './worker/baintpall-room.ts';
      export { BaintpallRoom };
      export default { fetch(request, env) { return routeBaintpallRoom(request, env.BAINTPALL_ROOM); } };`,
    resolveDir: fileURLToPath(new URL("../", import.meta.url)),
  },
  bundle: true, write: false, format: "esm", platform: "browser", target: "es2022",
});

function createServer(t) {
  const worker = new Miniflare({
    script, modules: true, compatibilityDate: "2026-05-15",
    durableObjects: { BAINTPALL_ROOM: { className: "BaintpallRoom", useSQLite: true } },
  });
  const sockets = [];
  t.after(async () => {
    sockets.forEach((socket) => { if (socket.readyState === 1) socket.close(); });
    await worker.dispose();
  });

  function request(suffix, body) {
    return worker.dispatchFetch(roomsUrl + suffix, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
  }
  async function post(suffix, body) {
    const response = await request(suffix, body);
    assert.equal(response.status, 200);
    return response.json();
  }

  async function connect(session) {
    const response = await worker.dispatchFetch(roomsUrl + `/${session.code}/live`, {
      headers: { upgrade: "websocket", origin: "https://gameson.test" },
    });
    assert.equal(response.status, 101);
    const socket = response.webSocket;
    const received = [];
    socket.addEventListener("message", (event) => received.push(JSON.parse(event.data)));
    socket.accept();
    sockets.push(socket);
    const client = {
      socket,
      received,
      get state() { return received.findLast((message) => message.type === "snapshot")?.state; },
      send(message) { socket.send(JSON.stringify(message)); },
    };
    client.send({ type: "authenticate", token: session.token });
    await until(() => client.state?.players.some((player) => player.id === session.playerId && player.connected),
      "authentication");
    return client;
  }

  async function list() {
    const response = await worker.dispatchFetch(roomsUrl);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return (await response.json()).lobbies;
  }

  return { worker, request, post, connect, list };
}

test("Baintpall lists waiting public rooms until eight seats are taken", async (t) => {
  const { worker, request, post, connect, list } = createServer(t);
  const legacy = await post("", { name: "Private host" });
  await connect(legacy);
  const host = await post("", { name: "Public host", target: 2, discoverable: true });
  assert.deepEqual(await list(), []);
  const publicLobby = { code: host.code, hostName: "Public host", target: 2, playerCount: 1 };
  const hostClient = await connect(host);
  await until(async () => (await list()).length === 1, "initial discovery");
  assert.deepEqual(await list(), [publicLobby]);

  const guests = [];
  for (let count = 2; count <= 8; count++) {
    guests.push(await post(`/${host.code}/join`, { name: `Guest ${count}` }));
    if (count < 8) {
      await until(async () => (await list())[0]?.playerCount === count, `discovery with ${count} seats`);
      assert.deepEqual(await list(), [{ ...publicLobby, playerCount: count }]);
    }
  }
  await until(async () => (await list()).length === 0, "full room hidden");
  const rejected = await request(`/${host.code}/join`, { name: "Ninth guest" });
  assert.equal(rejected.status, 409);
  assert.match((await rejected.json()).error, /voll/i);

  const guestClient = await connect(guests[0]);
  guestClient.send({ type: "leave" });
  await until(async () => (await list())[0]?.playerCount === 7, "a free seat is listed again");
  hostClient.socket.close();
  await until(async () => (await list()).length === 0, "disconnected host is hidden");

  await connect(host);
  await until(async () => (await list())[0]?.playerCount === 7, "reconnected host is listed");
  assert.deepEqual(await list(), [{ ...publicLobby, playerCount: 7 }]);

  const forgedPublication = await worker.dispatchFetch("https://gameson.test/baintpall-lobby-directory", {
    method: "PUT", body: JSON.stringify({ code: legacy.code, lobby: publicLobby }),
  });
  assert.equal(forgedPublication.status, 404);
  assert.deepEqual(await list(), [{ ...publicLobby, playerCount: 7 }]);
});

test("Baintpall balances initial teams and starts a deliberate one-against-seven lineup", async (t) => {
  const { post, connect, list } = createServer(t);
  const host = await post("", { name: "Host", discoverable: true });
  const hostClient = await connect(host);
  assert.equal(hostClient.state.mode, "ffa");
  assert.equal(hostClient.state.manualTarget, null);
  assert.equal(hostClient.state.target, 5);
  hostClient.send({ type: "settings", mode: "teams", manualTarget: null });
  await until(() => hostClient.state.mode === "teams", "team mode");

  const sessions = [host];
  const clients = [hostClient];
  for (let index = 1; index < 8; index++) {
    const guest = await post(`/${host.code}/join`, { name: `Guest ${index}` });
    sessions.push(guest);
    clients.push(await connect(guest));
    await until(() => hostClient.state.players.filter((player) => player.connected).length === index + 1,
      `authentication of player ${index + 1}`);
    if (index === 3) {
      assert.deepEqual(teamSizes(hostClient.state), { orange: 2, blue: 2 });
      assert.equal(hostClient.state.target, 10);
      const guestTeam = player(hostClient.state, guest).team;
      const opposite = guestTeam === "orange" ? "blue" : "orange";
      const before = hostClient.state.players;
      clients[index].send({ type: "settings", mode: "ffa", manualTarget: 49 });
      clients[index].send({ type: "team", team: opposite });
      await until(() => player(hostClient.state, guest).team === opposite, "guest's own team switch");
      assert.equal(hostClient.state.mode, "teams");
      assert.equal(hostClient.state.manualTarget, null);
      assert.equal(teamSizes(hostClient.state)[opposite], 3);
      for (const other of before.filter(({ id }) => id !== guest.playerId)) {
        assert.equal(hostClient.state.players.find(({ id }) => id === other.id).team, other.team);
      }
    }
  }
  assert.deepEqual(teamSizes(hostClient.state), { orange: 4, blue: 4 });
  assert.equal(hostClient.state.target, 15);

  for (const [index, session] of sessions.entries()) {
    clients[index].send({ type: "team", team: "orange" });
    await until(() => player(hostClient.state, session).team === "orange", "all players moved to orange");
  }
  const receivedBeforeStart = hostClient.received.length;
  hostClient.send({ type: "start" });
  await until(() => hostClient.received.slice(receivedBeforeStart).some((message) => message.type === "error"),
    "start denied when the blue team is empty");
  assert.equal(hostClient.state.phase, "lobby");

  const soloIndex = sessions.length - 1;
  const solo = sessions[soloIndex];
  clients[soloIndex].send({ type: "team", team: "blue" });
  await until(() => player(hostClient.state, solo).team === "blue", "solo player switched to blue");
  clients[soloIndex].socket.close();
  await until(() => !player(hostClient.state, solo).connected, "solo player disconnected");
  clients[soloIndex] = await connect(solo);
  await until(() => player(hostClient.state, solo).connected, "solo player reconnected");
  assert.deepEqual(teamSizes(hostClient.state), { orange: 7, blue: 1 });

  hostClient.send({ type: "settings", mode: "ffa", manualTarget: null });
  await until(() => hostClient.state.mode === "ffa", "free-for-all mode");
  assert.equal(hostClient.state.target, 10);
  hostClient.send({ type: "settings", mode: "teams", manualTarget: 3 });
  await until(() => hostClient.state.mode === "teams" && hostClient.state.target === 3, "manual team target");
  assert.deepEqual(teamSizes(hostClient.state), { orange: 7, blue: 1 });
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "uneven round started");
  assert.deepEqual(teamSizes(hostClient.state), { orange: 7, blue: 1 });
  assert.equal(hostClient.state.target, 3);
  assert.equal(hostClient.state.players.every((entry) => !entry.waiting), true);
  assert.equal(new Set(hostClient.state.players.map(({ x, z }) => `${x},${z}`)).size, 8);
  assert.deepEqual(await list(), []);
});

test("Baintpall scores against opponents, keeps late guests waiting, and reopens the same lobby", async (t) => {
  const { post, connect, list } = createServer(t);
  const host = await post("", { name: "Host", mode: "teams", target: 1, discoverable: true });
  const hostClient = await connect(host);
  const opponent = await post(`/${host.code}/join`, { name: "Opponent" });
  const opponentClient = await connect(opponent);
  const teammate = await post(`/${host.code}/join`, { name: "Teammate" });
  const teammateClient = await connect(teammate);
  await until(() => hostClient.state.players.filter((entry) => entry.connected).length === 3, "three connected players");
  const hostTeam = player(hostClient.state, host).team;
  const opponentTeam = player(hostClient.state, opponent).team;
  assert.notEqual(opponentTeam, hostTeam);
  if (player(hostClient.state, teammate).team !== hostTeam) {
    teammateClient.send({ type: "team", team: hostTeam });
    await until(() => player(hostClient.state, teammate).team === hostTeam, "same team as host");
  }
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "team round started");
  await until(async () => (await list()).length === 0, "running round hidden");

  const late = await post(`/${host.code}/join`, { name: "Late guest" });
  const lateClient = await connect(late);
  await until(() => player(hostClient.state, late)?.waiting, "late guest waits");
  teammateClient.socket.close();
  await until(() => !player(hostClient.state, teammate).connected, "teammate lost connection");
  assert.equal(hostClient.state.phase, "playing");
  await connect(teammate);
  await until(() => player(hostClient.state, teammate).connected, "teammate returned");
  assert.equal(player(hostClient.state, teammate).team, hostTeam);

  hostClient.send({ type: "settings", mode: "ffa", manualTarget: 49 });
  opponentClient.send({ type: "team", team: hostTeam });
  const aimedAtTeammate = aimAt(player(hostClient.state, host), player(hostClient.state, teammate));
  hostClient.send({ type: "fire", ...aimedAtTeammate });
  const firstShot = await until(() => hostClient.received.find((message) => message.type === "shot"), "shot at teammate");
  assert.equal(firstShot.hit, null);
  assert.equal(player(hostClient.state, teammate).alive, true);
  assert.deepEqual(hostClient.state.teamScores, { orange: 0, blue: 0 });
  assert.equal(hostClient.state.mode, "teams");
  assert.equal(hostClient.state.target, 1);

  await delay(700);
  hostClient.send({ type: "fire", ...aimAt(player(hostClient.state, host), player(hostClient.state, opponent)) });
  await until(() => hostClient.state.phase === "finished", "opponent hit ends team round");
  assert.equal(hostClient.state.winnerTeam, hostTeam);
  assert.equal(hostClient.state.winnerId, null);
  assert.equal(hostClient.state.teamScores[hostTeam], 1);
  assert.equal(hostClient.state.teamScores[opponentTeam], 0);
  assert.equal(player(hostClient.state, opponent).team, opponentTeam);
  await until(() => lateClient.state.phase === "finished", "waiting guest saw the result");

  hostClient.send({ type: "lobby" });
  await until(() => lateClient.state.phase === "lobby" && !player(lateClient.state, late).waiting,
    "waiting guest admitted to the next round");
  assert.equal(lateClient.state.code, host.code);
  assert.equal(lateClient.state.players.every((entry) => entry.team !== null), true);
  await until(async () => (await list())[0]?.playerCount === 4, "waiting room listed again");

  hostClient.send({ type: "leave" });
  await until(() => lateClient.state.hostId === opponent.playerId, "host privileges passed to a connected player");
});

test("Baintpall keeps the free-for-all result when the winning host leaves", async (t) => {
  const { post, connect } = createServer(t);
  const host = await post("", { name: "Host", target: 1 });
  const hostClient = await connect(host);
  const guest = await post(`/${host.code}/join`, { name: "Guest" });
  const guestClient = await connect(guest);
  await until(() => player(hostClient.state, guest)?.connected, "guest ready");

  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "free-for-all started");
  hostClient.send({ type: "fire", ...aimAt(player(hostClient.state, host), player(hostClient.state, guest)) });
  await until(() => guestClient.state.phase === "finished", "free-for-all ended");

  hostClient.send({ type: "leave" });
  await until(() => guestClient.state.hostId === guest.playerId, "winner left and guest became host");
  assert.equal(guestClient.state.winnerName, "Host");
  assert.equal(guestClient.state.winnerId, host.playerId);

  guestClient.send({ type: "lobby" });
  await until(() => guestClient.state.phase === "lobby", "new host reopened the lobby");
  assert.equal(guestClient.state.winnerName, null);
});

function player(state, session) {
  return state.players.find(({ id }) => id === session.playerId);
}

function teamSizes(state) {
  return {
    orange: state.players.filter(({ team }) => team === "orange").length,
    blue: state.players.filter(({ team }) => team === "blue").length,
  };
}

function aimAt(from, target) {
  return { yaw: Math.atan2(from.x - target.x, from.z - target.z), pitch: 0 };
}

async function until(condition, description) {
  const deadline = Date.now() + 4000;
  do {
    const result = await condition();
    if (result) return result;
    await delay(40);
  } while (Date.now() < deadline);
  assert.fail(`Timed out waiting for ${description}`);
}
