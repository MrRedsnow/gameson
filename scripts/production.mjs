// Use the same binary and storage layout during preflight and after deployment.
// Only the disposable preflight instance receives a control pipe.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

export async function configuration(build, origin, output) {
  const { name, compatibility_date, compatibility_flags, main, no_bundle, durable_objects,
    d1_databases, migrations, assets } = JSON.parse(await readFile(join(build, "wrangler.json"), "utf8"));
  if (name !== "gameson-pwa" || main !== "index.js" || !no_bundle || d1_databases?.length !== 1
    || d1_databases[0].binding !== "DB" || d1_databases[0].database_id !== "00000000-0000-4000-8000-000000000000"
    || assets?.directory !== "../client" || new URL(origin).origin !== origin) {
    throw new Error("Unexpected Gameson Worker configuration. Check the build and persistent bindings.");
  }
  const { binding, database_name, database_id } = d1_databases[0];
  const config = {
    name, compatibility_date, compatibility_flags, main, no_bundle, durable_objects, migrations, assets,
    d1_databases: [{ binding, database_name, database_id }], vars: { GAMESON_ORIGIN: origin },
  };
  await writeFile(output, JSON.stringify(config) + "\n");
}

export async function startTestServer(config, storage, binary = resolve("node_modules/.bin/workerd")) {
  const server = spawn(binary, ["serve", config, "--experimental", "--data-dir", storage,
    "--socket-addr", "http=127.0.0.1:0", "--control-fd", "3"], { stdio: ["ignore", "ignore", "inherit", "pipe"] });
  const control = createInterface({ input: server.stdio[3] });
  const exited = once(server, "exit");
  const stop = async () => {
    control.close();
    if (server.exitCode !== null || server.signalCode !== null) return;
    server.kill();
    const timeout = setTimeout(() => server.kill("SIGKILL"), 5000);
    try { await exited; } finally { clearTimeout(timeout); }
  };
  try {
    const [line] = await Promise.race([
      once(control, "line", { signal: AbortSignal.timeout(20000) }),
      exited.then(() => { throw new Error("workerd stopped before opening its HTTP socket"); }),
    ]);
    const { port } = JSON.parse(line);
    if (!Number.isInteger(port) || port < 1) throw new Error("Invalid workerd port");
    return { url: "http://127.0.0.1:" + port, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}

async function prepare(origin) {
  const build = resolve("dist/server");
  const config = join(build, "gameson.json");
  await configuration(build, origin, config);
  const storage = await mkdtemp(join(tmpdir(), "gameson-preflight-"));
  try {
    const { url, stop } = await startTestServer(config, storage);
    try {
      for (const path of ["/", "/sw.js", "/api/account", "/api/catan?nearby=1", "/api/baintpall/rooms"]) {
        const response = await fetch(url + path, { signal: AbortSignal.timeout(10000) });
        if (response.status !== 200) throw new Error("Preflight failed for " + path + " (" + response.status + ")");
        if (path.startsWith("/api/")) await response.json();
        else await response.arrayBuffer();
      }
    } finally {
      await stop();
    }
    const files = await readdir(join(storage, "d1/D1Database"));
    const databases = files.filter(file => /^[a-f0-9]{64}\.sqlite$/.test(file));
    if (databases.length !== 1) throw new Error("Unexpected workerd storage layout");
    await writeFile(join(build, "database-name"), databases[0] + "\n");
  } finally {
    await rm(storage, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await prepare(process.argv[2]);
