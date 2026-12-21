import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { createLocalWorker } from "./local-worker.mjs";

test("D1 upgrades existing profiles privately and rolls back an interrupted account deletion", async t => {
  const root = new URL("../", import.meta.url);
  const { outputFiles } = await build({
    stdin: { resolveDir: fileURLToPath(root), contents: `
      import { GET, POST } from "./app/api/account/route";
      export { CatanLobbyLive } from "./worker/catan-lobby-live";
      export default { fetch(request) { return request.method === "POST" ? POST(request) : GET(request); } };
    ` },
    write: false, bundle: true, platform: "browser", format: "esm", target: "es2022", external: ["cloudflare:workers"],
  });
  const worker = createLocalWorker({ script: outputFiles[0].text, binding: "CATAN_LIVE", exportName: "CatanLobbyLive", databaseId: "privacy" });
  t.after(() => worker.dispose());
  const db = await worker.getD1Database("DB");
  for (const migration of ["0007_catan.sql", "0016_catan_accounts.sql", "0017_initial_photos.sql"]) {
    const source = await readFile(new URL("drizzle/" + migration, root), "utf8");
    await db.exec(source.replaceAll("--> statement-breakpoint", "").replace(/\s+/g, " "));
  }
  const token = "b".repeat(64);
  const cookie = "__Host-gameson-session=" + token;
  const origin = "https://gameson.test";
  const request = body => worker.dispatchFetch(origin + "/api/account", {
    method: body ? "POST" : "GET", headers: { cookie, origin, "content-type": "application/json" },
    body: body && JSON.stringify({ accountId: "prior", ...body }),
  });
  const members = JSON.stringify([{ name: "Alex", id: "seat", owner: { accountId: "prior" } }]);
  await db.batch([
    db.prepare("INSERT INTO accounts (id, name, identity_hash) VALUES ('prior','Pia','private')"),
    db.prepare("INSERT INTO account_sessions (account_id, token_hash, expires_at) VALUES ('prior',?,?)")
      .bind(createHash("sha256").update(token).digest("hex"), Date.now() + 90 * 86400000),
    db.prepare("INSERT INTO catan_wins (game_id, account_id, won_at) VALUES ('old','prior',?)").bind(Date.now()),
    db.prepare(`INSERT INTO catan_lobbies (id, name, normalized_name, host_player_id, members, created_at, updated_at)
      VALUES ('ABCDEF','Runde','runde','seat',?,1,1)`).bind(members),
  ]);
  const profile = await (await request()).json();
  assert.equal(profile.wins, 1);
  assert.deepEqual(profile.visibility, { leaderboard: false, avatar: false });
  const copy = await (await request({ action: "export" })).json();
  assert.equal(copy.catanSeats[0].roundName, "Alex");
  assert.equal(copy.catanWins[0].gameId, "old");
  // Force the last statement to fail after removing the related rows.
  await db.prepare("CREATE TABLE blocker (account_id TEXT REFERENCES accounts(id))").run();
  await db.prepare("INSERT INTO blocker VALUES ('prior')").run();
  const remove = () => request({ action: "delete", confirmation: "LÖSCHEN" });
  assert.equal((await remove()).status, 503);
  assert.equal((await (await request()).json()).wins, 1);
  assert.equal(await db.prepare("SELECT members FROM catan_lobbies").first("members"), members);
  await db.prepare("DELETE FROM blocker").run();
  assert.equal((await remove()).status, 200);
  assert.deepEqual(JSON.parse(await db.prepare("SELECT members FROM catan_lobbies").first("members")), [{ name: "Alex", id: "seat" }]);
  assert.equal((await (await request()).json()).profile, null);
});
