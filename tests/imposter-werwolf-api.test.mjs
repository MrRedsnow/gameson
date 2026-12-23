import assert from "node:assert/strict";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { after } from "node:test";
import { build } from "esbuild";

// Use the real schema and routes, with SQLite in place of the Workers D1 binding.
const { outputFiles } = await build({
  stdin: { resolveDir: resolve(import.meta.dirname, ".."), contents: `
    export { env } from "cloudflare:workers";
    export * as game from "./app/api/game/route";
    export * as werwolf from "./app/api/werwolf/route";
  ` },
  bundle: true, write: false, platform: "node", format: "esm",
  plugins: [{ name: "test-workers", setup(builder) {
    builder.onResolve({ filter: /^cloudflare:workers$/ }, ({ path }) => ({ path, namespace: "mock" }));
    builder.onLoad({ filter: /.*/, namespace: "mock" }, () => ({ contents: "export const env = {};" }));
  } }],
});
const routes = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
const db = new DatabaseSync(":memory:");
after(() => db.close());
routes.env.DB = {
  prepare(sql) {
    const prepared = (...args) => ({
      bind: prepared,
      first: () => db.prepare(sql).get(...args),
      all: () => ({ results: db.prepare(sql).all(...args) }),
      run: () => db.prepare(sql).run(...args),
    });
    return prepared();
  },
  batch: (statements) => statements.map((statement) => statement.run()),
};

for (const [path, settings] of [["game", { imposterCount: 1 }], ["werwolf", { wolfCount: 1 }]]) {
  test(`${path} lists public waiting lobbies across networks and hides private and started games`, async () => {
    const { GET, POST } = routes[path];
    const url = `https://gameson.test/api/${path}`;
    const host = "203.0.113.42", guest = "198.51.100.17";
    async function post(ip, body, token) {
      const headers = { "cf-connecting-ip": ip, "content-type": "application/json" };
      if (token) headers.authorization = `Bearer ${token}`;
      const response = await POST(new Request(url, { method: "POST", headers, body: JSON.stringify(body) }));
      const data = await response.json();
      assert.ok(response.ok, data.error);
      return data;
    }
    async function list(ip) {
      const response = await GET(new Request(`${url}?action=nearby`, { headers: { "cf-connecting-ip": ip } }));
      assert.equal(response.status, 200);
      return (await response.json()).lobbies;
    }

    const { lobbyId, token } = await post(host, { action: "create", groupName: "Freunde", playerName: "Anna" });
    const found = await list(guest);
    assert.deepEqual(found, [{ id: lobbyId, name: "Freunde", player_count: 1 }]);
    const joined = await post(guest, { action: "join", lobbyId: found[0].id, playerName: "Ben" });
    assert.equal(joined.lobbyId, lobbyId);

    const setVisibility = (discoverable) => post(host, { action: "settings", lobbyId, ...settings, discoverable }, token);
    await setVisibility(false);
    assert.deepEqual(await list(guest), []);
    assert.deepEqual(await list(host), []);
    await setVisibility(true);
    assert.deepEqual(await list(guest), [{ id: lobbyId, name: "Freunde", player_count: 2 }]);
    await post(guest, { action: "join", lobbyId, playerName: "Clara" });
    await post(host, { action: "start", lobbyId }, token);
    assert.deepEqual(await list(guest), []);
  });
}
