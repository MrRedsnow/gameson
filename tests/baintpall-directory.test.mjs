import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

const roomsUrl = "https://gameson.test/api/baintpall/rooms";

test("Baintpall lists only connected, opted-in rooms with a free seat", async (t) => {
  const { outputFiles: [{ text: script }] } = await build({
    stdin: {
      contents: `import { routeBaintpallRoom, BaintpallRoom } from './worker/baintpall-room.ts';
        export { BaintpallRoom };
        export default { fetch(request, env) { return routeBaintpallRoom(request, env.BAINTPALL_ROOM); } };`,
      resolveDir: fileURLToPath(new URL("../", import.meta.url)),
    },
    bundle: true, write: false, format: "esm", platform: "browser", target: "es2022",
  });
  const worker = new Miniflare({
    script, modules: true, compatibilityDate: "2026-05-15",
    durableObjects: { BAINTPALL_ROOM: { className: "BaintpallRoom", useSQLite: true } },
  });
  const sockets = [];
  t.after(async () => {
    sockets.forEach((socket) => { if (socket.readyState === 1) socket.close(); });
    await worker.dispose();
  });

  async function post(suffix, body) {
    const response = await worker.dispatchFetch(roomsUrl + suffix, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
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
    socket.send(JSON.stringify({ type: "authenticate", token: session.token }));
    await until(() => received.some((message) => message.type === "snapshot" &&
      message.state.players.some((player) => player.id === session.playerId && player.connected)));
    return { socket, received };
  }

  async function list() {
    const response = await worker.dispatchFetch(roomsUrl);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    return (await response.json()).lobbies;
  }

  const legacy = await post("", { name: "Private host" });
  await connect(legacy);
  const host = await post("", { name: "Public host", target: 2, discoverable: true });
  assert.deepEqual(await list(), []);
  const publicLobby = { code: host.code, hostName: "Public host", target: 2, playerCount: 1 };
  const hostClient = await connect(host);
  await until(async () => (await list()).length === 1);
  assert.deepEqual(await list(), [publicLobby]);

  const guest = await post(`/${host.code}/join`, { name: "Guest" });
  await until(async () => (await list()).length === 0);
  const guestClient = await connect(guest);
  hostClient.socket.send('{"type":"start"}');
  await until(() => hostClient.received.some((message) => message.type === "snapshot" && message.state.phase === "playing"));
  assert.deepEqual(await list(), []);

  guestClient.socket.send('{"type":"leave"}');
  await until(async () => (await list()).length === 1);
  assert.deepEqual(await list(), [publicLobby]);
  hostClient.socket.close();
  await until(async () => (await list()).length === 0);

  const reconnected = await connect(host);
  await until(async () => (await list()).length === 1);
  assert.deepEqual(await list(), [publicLobby]);
  reconnected.socket.send('{"type":"leave"}');
  await until(async () => (await list()).length === 0);

  const forgedPublication = await worker.dispatchFetch("https://gameson.test/baintpall-lobby-directory", {
    method: "PUT", body: JSON.stringify({ code: legacy.code, lobby: publicLobby }),
  });
  assert.equal(forgedPublication.status, 404);
  assert.deepEqual(await list(), []);
});

async function until(condition) {
  const deadline = Date.now() + 4000;
  do {
    if (await condition()) return;
    await delay(40);
  } while (Date.now() < deadline);
  assert.fail("Timed out waiting for a lobby update");
}
