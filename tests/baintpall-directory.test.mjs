import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";
import { BAINTPALL_MAPS, BAINTPALL_MARKERS, BAINTPALL_MAX_PLAYERS, BAINTPALL_PLAYER_RADIUS, BAINTPALL_WALL_PAINT_LIMIT, getBaintpallPlayerColor } from "../lib/baintpall.ts";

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
  assert.equal(firstShot.wallSplash, undefined);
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

test("Baintpall maps have connected paths and enough clear spawn positions", () => {
  for (const [id, map] of Object.entries(BAINTPALL_MAPS)) {
    const allTeamSpawns = [...map.teamSpawns.orange, ...map.teamSpawns.blue];
    assert.equal(map.spawns.length, 8);
    assert.equal(map.teamSpawns.orange.length, 7);
    assert.equal(map.teamSpawns.blue.length, 7);
    assert.ok(map.respawnSpawns.length >= BAINTPALL_MAX_PLAYERS);
    for (const spawns of [map.spawns, allTeamSpawns, map.respawnSpawns]) {
      for (const [index, spawn] of spawns.entries()) {
        assert.ok(walkable(map, spawn), `Clear spawn on ${id}`);
        assert.ok(spawns.slice(index + 1).every(other =>
          Math.hypot(other.x - spawn.x, other.z - spawn.z) > 2 * BAINTPALL_PLAYER_RADIUS), `Separate spawns on ${id}`);
      }
    }

    const key = (x, z) => `${x}:${z}`;
    const reachable = new Set([key(0, Math.round(map.spawns[0].z * 2))]);
    const queue = [[0, Math.round(map.spawns[0].z * 2)]];
    for (let index = 0; index < queue.length; index++) {
      const [x, z] = queue[index];
      for (const [nx, nz] of [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]]) {
        const point = key(nx, nz);
        if (reachable.has(point) || !walkable(map, { x: nx / 2, z: nz / 2 })) continue;
        reachable.add(point);
        queue.push([nx, nz]);
      }
    }
    for (const spawn of [...map.spawns, ...allTeamSpawns, ...map.respawnSpawns]) {
      assert.ok(reachable.has(key(Math.round(spawn.x * 2), Math.round(spawn.z * 2))), `Reachable spawn on ${id}`);
    }
  }
});

test("Baintpall starts both modes on all maps, including four and eight players on the larger maps", async (t) => {
  const { post, connect } = createServer(t);
  for (const [mapId, map] of Object.entries(BAINTPALL_MAPS)) {
    for (const mode of ["ffa", "teams"]) {
      const count = map.recommendedPlayers[0] === 4 ? (mode === "ffa" ? 4 : 8) : 2;
      const host = await post("", { name: "Map host", mode, mapId });
      const hostClient = await connect(host);
      const guests = await Promise.all(Array.from({ length: count - 1 }, (_, index) =>
        post(`/${host.code}/join`, { name: `Map guest ${index + 1}` })));
      const clients = await Promise.all(guests.map(connect));
      await until(() => hostClient.state.players.filter(({ connected }) => connected).length === count, `${count} players on ${mapId}`);
      hostClient.send({ type: "start" });
      await until(() => hostClient.state.phase === "playing", `start ${mode} on ${mapId}`);
      assert.equal(hostClient.state.mapId, mapId);
      assert.equal(hostClient.state.mode, mode);
      assert.equal(new Set(hostClient.state.players.map(({ x, z }) => `${x}:${z}`)).size, count);
      assert.ok(hostClient.state.players.every(entry => walkable(map, entry)));
      for (const { socket } of [hostClient, ...clients]) socket.close();
    }
  }
});

test("Baintpall waits for a covered respawn and uses the current connected opponents", async (t) => {
  const { post, connect } = createServer(t);
  const host = await post("", { name: "Host", mapId: "kistenhof" });
  const hostClient = await connect(host);
  const victim = await post(`/${host.code}/join`, { name: "Victim" });
  await connect(victim);
  const flankers = [];
  for (const name of ["Left flank", "Right flank"]) {
    flankers.push(await connect(await post(`/${host.code}/join`, { name })));
  }
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "four-player round started");
  const victimState = () => player(hostClient.state, victim);
  const fireAtVictim = () => hostClient.send({ type: "fire", ...aimAt(player(hostClient.state, host), victimState()) });
  fireAtVictim();
  const deadline = await until(() => victimState().respawnAt, "target eliminated");
  await delay(Math.max(0, deadline - Date.now()) + 150);
  assert.equal(victimState().alive, false, "no spawn is covered from all three opponents");

  for (const { socket } of flankers) socket.close();
  await until(() => victimState().alive, "flankers are gone and a spawn becomes safe");
  assert.deepEqual([victimState().x, victimState().z], [10, -10.5], "covered spawn farthest from the remaining opponent");
  const shotsBefore = hostClient.received.length;
  fireAtVictim();
  const shot = await until(() => hostClient.received.slice(shotsBefore).find(message => message.type === "shot"), "shot at respawn point");
  assert.equal(shot.hit, null);
  assert.ok(shot.wallSplash, "the opponent's direct shot hits cover");
});

test("Baintpall team respawns avoid occupied positions while allowing teammates to see the spawn", async (t) => {
  const { post, connect } = createServer(t);
  const host = await post("", { name: "Orange host", mode: "teams", mapId: "kistenhof" });
  const hostClient = await connect(host);
  const victim = await post(`/${host.code}/join`, { name: "Blue victim" });
  await connect(victim);
  await connect(await post(`/${host.code}/join`, { name: "Orange teammate" }));
  const ally = await post(`/${host.code}/join`, { name: "Blue teammate" });
  const allyClient = await connect(ally);
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "team round started");

  const occupied = { x: 10, z: -10.5 };
  const allyState = () => player(allyClient.state, ally);
  const allyDistance = () => Math.hypot(allyState().x - occupied.x, allyState().z - occupied.z);
  const movement = setInterval(() => {
    allyClient.send({ type: "input", ...aimAt(allyState(), occupied), forward: Math.min(1, allyDistance()), strafe: 0 });
  }, 60);
  try {
    await until(() => allyDistance() < 0.35, "ally occupies the safest spawn point");
  } finally {
    clearInterval(movement);
    allyClient.send({ type: "input", yaw: allyState().yaw, pitch: 0, forward: 0, strafe: 0 });
  }

  const victimState = () => player(hostClient.state, victim);
  hostClient.send({ type: "fire", ...aimAt(player(hostClient.state, host), victimState()) });
  await until(() => !victimState().alive, "blue player eliminated");
  await until(() => victimState().alive, "blue player respawned");
  assert.deepEqual([victimState().x, victimState().z], [8, -8.5], "next safest point is free and covered from both opponents");

  allyClient.send({ type: "fire", ...aimAt(allyState(), victimState()) });
  const shot = await until(() => allyClient.received.filter(message => message.type === "shot").at(1), "direct shot between teammates");
  assert.equal(shot.hit, null);
  assert.equal(shot.wallSplash, undefined);
  assert.ok(Math.hypot(shot.to.x - victimState().x, shot.to.z - victimState().z) <= Math.SQRT2 * BAINTPALL_PLAYER_RADIUS);
});

test("Baintpall locks the active map and marker and uses the selected cover for movement and shots", async (t) => {
  const { request, post, connect } = createServer(t);
  assert.equal((await request("", { name: "Map host", mapId: "missing" })).status, 400);
  const host = await post("", { name: "Map host", target: 2 });
  const hostClient = await connect(host);
  const guest = await post(`/${host.code}/join`, { name: "Map guest" });
  const guestClient = await connect(guest);
  guestClient.send({ type: "settings", mode: "ffa", manualTarget: 2, mapId: "doppelhof" });
  hostClient.send({ type: "settings", mode: "ffa", manualTarget: 2, mapId: "gaenge" });
  await until(() => guestClient.state.mapId === "gaenge", "host switched to Gänge");
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "Gänge started");
  hostClient.send({ type: "settings", mode: "ffa", manualTarget: 2, mapId: "kistenhof" });
  hostClient.send({ type: "marker", markerId: "spread" });
  hostClient.send({ type: "fire", ...aimAt(player(hostClient.state, host), player(hostClient.state, guest)) });
  const shot = await until(() => hostClient.received.findLast(message => message.type === "shot"), "wall intercepts the shot");
  assert.equal(shot.hit, null);
  assert.ok(Math.abs(shot.to.z - 5.05) < 0.01);
  assert.equal(shot.wallSplash?.normal, "+z");
  assert.equal(shot.wallSplash.coverIndex, 2);
  assert.deepEqual(shot.wallSplash.point, shot.to);
  assert.equal(hostClient.state.mapId, "gaenge");
  assert.equal(player(hostClient.state, host).markerId, "single");

  const movement = setInterval(() => hostClient.send({ type: "input", yaw: 0, pitch: 0, forward: 1, strafe: 0 }), 60);
  try {
    await until(() => player(hostClient.state, host).z < 5.8, "host reaches the selected map's wall");
    await delay(250);
    assert.ok(player(hostClient.state, host).z >= 5.05 + BAINTPALL_PLAYER_RADIUS - 0.001);
  } finally {
    clearInterval(movement);
  }
});

test("Baintpall enforces marker range and cooldown and scores each player only once per spread", async (t) => {
  const { post, connect } = createServer(t);
  const host = await post("", { name: "Streu", target: 2 });
  const hostClient = await connect(host);
  const guest = await post(`/${host.code}/join`, { name: "Schnellfeuer" });
  const guestClient = await connect(guest);
  hostClient.send({ type: "marker", markerId: "spread" });
  guestClient.send({ type: "marker", markerId: "rapid" });
  await until(() => player(hostClient.state, host).markerId === "spread" && player(hostClient.state, guest).markerId === "rapid", "selected markers synced");
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "marker test started");

  hostClient.send({ type: "fire", yaw: 0, pitch: 0 });
  const miss = await until(() => hostClient.received.findLast(message => message.type === "shot" && message.markerId === "spread"), "spread shot at long distance");
  assert.equal(miss.hit, null);
  assert.equal(miss.wallSplash, undefined);
  assert.equal(miss.trails.length, BAINTPALL_MARKERS.spread.rays.length - 1);
  assert.ok(miss.trails.every(trail => trail.hit === null));
  assert.ok(Math.abs(miss.from.z - miss.to.z - BAINTPALL_MARKERS.spread.range) < 0.01);

  const rapidShots = () => hostClient.received.filter(message => message.type === "shot" && message.markerId === "rapid");
  guestClient.send({ type: "fire", yaw: Math.PI, pitch: 1.1 });
  guestClient.send({ type: "fire", yaw: Math.PI, pitch: 1.1 });
  await until(() => rapidShots().length > 0, "first rapid shot");
  await delay(BAINTPALL_MARKERS.rapid.cooldownMs + 25);
  assert.equal(rapidShots().length, 1, "immediate repeat was suppressed");
  assert.ok(Math.abs(rapidShots()[0].to.y - BAINTPALL_MAPS.kistenhof.wallHeight) < 0.01);
  assert.equal(rapidShots()[0].wallSplash, undefined);
  guestClient.send({ type: "fire", yaw: Math.PI, pitch: -1.1 });
  await until(() => rapidShots().length === 2, "rapid shot after cooldown");
  assert.ok(Math.abs(rapidShots()[1].to.y) < 0.01);
  assert.equal(rapidShots()[1].wallSplash, undefined);

  const approach = (forward) => {
    hostClient.send({ type: "input", yaw: 0, pitch: 0, forward, strafe: 0 });
    guestClient.send({ type: "input", yaw: Math.PI, pitch: 0, forward, strafe: 0 });
  };
  const movement = setInterval(() => approach(1), 60);
  try {
    await until(() => player(hostClient.state, host).z - player(hostClient.state, guest).z < 1.9, "players reach spread range");
  } finally {
    clearInterval(movement);
    approach(0);
  }
  hostClient.send({ type: "fire", ...aimAt(player(hostClient.state, host), player(hostClient.state, guest)) });
  await until(() => player(hostClient.state, host).score === 1, "exactly one point for the close spread shot");
  const hit = hostClient.received.findLast(message => message.type === "shot" && message.markerId === "spread");
  assert.equal([hit, ...hit.trails].filter(trail => trail.hit === guest.playerId).length, 1);
  assert.equal([hit, ...hit.trails].find(trail => trail.hit === guest.playerId).wallSplash, undefined);
  assert.equal(hostClient.state.phase, "playing");
  await until(() => player(hostClient.state, guest).alive, "guest respawned");
  assert.equal(player(hostClient.state, guest).markerId, "rapid");
});

test("Baintpall retains bounded wall paint for reconnects and clears it for the next round", async (t) => {
  const { post, connect } = createServer(t);
  const host = await post("", { name: "Paint host" });
  const hostClient = await connect(host);
  const guests = await Promise.all(Array.from({ length: 7 }, (_, index) =>
    post(`/${host.code}/join`, { name: `Paint guest ${index}` })));
  const guestClients = await Promise.all(guests.map(connect));
  const clients = [hostClient, ...guestClients];
  clients.forEach(client => client.send({ type: "marker", markerId: "spread" }));
  await until(() => hostClient.state.players.length === clients.length &&
    hostClient.state.players.every(entry => entry.markerId === "spread" && entry.connected), "players ready to paint");
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing", "paint round started");

  const shooters = clients.map((client, index) => ({ client, start: player(hostClient.state, [host, ...guests][index]) }));
  const shots = () => hostClient.received.filter(message => message.type === "shot");
  const clearings = () => hostClient.received.filter(message => message.type === "wall-paint" && message.splashes.length === 0).length;
  const map = BAINTPALL_MAPS.kistenhof;
  const volleyCount = Math.floor(BAINTPALL_WALL_PAINT_LIMIT / (clients.length * BAINTPALL_MARKERS.spread.rays.length)) + 1;
  for (let volley = 1; volley <= volleyCount; volley++) {
    for (const { client, start } of shooters) {
      const nearerSideWall = map.width / 2 - Math.abs(start.x) < map.depth / 2 - Math.abs(start.z);
      const yaw = nearerSideWall ? -Math.sign(start.x) * Math.PI / 2 : start.z > 0 ? Math.PI : 0;
      client.send({ type: "fire", yaw, pitch: 0 });
    }
    await until(() => shots().length === volley * clients.length, `wall volley ${volley}`);
    if (volley < volleyCount) await delay(BAINTPALL_MARKERS.spread.cooldownMs + 25);
  }

  const hostShot = shots().find(({ from }) => from.x === shooters[0].start.x && from.z === shooters[0].start.z);
  assert.equal(hostShot.wallSplash.normal, "-z");
  assert.equal(hostShot.wallSplash.coverIndex, null);
  assert.equal(hostShot.wallSplash.color, getBaintpallPlayerColor("ffa", null, 0));
  assert.deepEqual(hostShot.wallSplash.point, hostShot.to);
  assert.ok(Math.abs(hostShot.to.z - map.depth / 2) < 0.01);
  assert.equal(hostShot.trails.filter(trail => trail.wallSplash).length, BAINTPALL_MARKERS.spread.rays.length - 1);

  const allSplashes = shots().flatMap(shot => [shot, ...(shot.trails ?? [])].flatMap(trace => trace.wallSplash ? [trace.wallSplash] : []));
  assert.ok(allSplashes.length > BAINTPALL_WALL_PAINT_LIMIT);
  assert.equal(new Set(allSplashes.map(splash => splash.id)).size, allSplashes.length);
  assert.ok(hostClient.received.filter(message => message.type === "snapshot")
    .every(message => !Object.hasOwn(message.state, "wallPaint") && !Object.hasOwn(message.state, "splashes")));

  guestClients[0].socket.close();
  await until(() => !player(hostClient.state, guests[0]).connected, "paint guest disconnected");
  guestClients[0] = await connect(guests[0]);
  const restored = await until(() => guestClients[0].received.find(message => message.type === "wall-paint"), "paint history on reconnect");
  assert.deepEqual(restored.splashes, allSplashes.slice(-BAINTPALL_WALL_PAINT_LIMIT));

  const clearingsBeforeNextRound = clearings();
  guestClients.forEach(client => client.send({ type: "leave" }));
  await until(() => hostClient.state.phase === "lobby" && hostClient.state.players.length === 1, "return to lobby");
  const newGuest = await post(`/${host.code}/join`, { name: "Next round guest" });
  const newClient = await connect(newGuest);
  const freshHistory = await until(() => newClient.received.find(message => message.type === "wall-paint"), "new round has no inherited paint");
  assert.deepEqual(freshHistory.splashes, []);
  await until(() => player(hostClient.state, newGuest)?.connected, "new opponent ready");
  hostClient.send({ type: "start" });
  await until(() => hostClient.state.phase === "playing" && clearings() > clearingsBeforeNextRound, "old wall paint cleared");
});

function walkable(map, { x, z }) {
  const radius = BAINTPALL_PLAYER_RADIUS;
  return Math.abs(x) + radius < map.width / 2 && Math.abs(z) + radius < map.depth / 2 &&
    map.cover.every(block => Math.hypot(
      Math.max(0, Math.abs(block.x - x) - block.width / 2),
      Math.max(0, Math.abs(block.z - z) - block.depth / 2),
    ) >= radius);
}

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
