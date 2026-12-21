import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { startTestServer } from "../scripts/production.mjs";

const script = await readFile(new URL("../scripts/setup-ubuntu.sh", import.meta.url), "utf8");

test("aktualisiert Server-Checkouts ausschließlich per Fast-Forward", () => {
  assert.match(script, /status --porcelain --untracked-files=no/);
  assert.match(script, /fetch --prune "\$GIT_REMOTE" "\$GIT_BRANCH"/);
  assert.match(script, /merge --ff-only FETCH_HEAD/);
  assert.match(script, /GAMESON_UPDATE_REPO/);
  assert.match(script, /GAMESON_SETUP_REEXECUTED/);
});

test("verwendet vorhandene Zertifikate und erneuert sie nur bei Bedarf", () => {
  assert.match(script, /openssl x509 .* -checkhost "\$DOMAIN"/);
  assert.match(script, /openssl x509 .* -checkend "\$CERT_RENEW_SECONDS"/);
  assert.match(script, /Certificate is valid beyond the renewal window/);
  assert.match(script, /certbot renew --non-interactive --cert-name/);
  assert.match(script, /No certificate .* requesting the initial certificate/);
});

test("überspringt unveränderte Abhängigkeiten und Builds", async () => {
  const build = await readFile(new URL("../scripts/build-release.sh", import.meta.url), "utf8");
  assert.match(build, /\.gameson-dependency-hash/);
  assert.match(script, /\.gameson-build-revision/);
  assert.match(build, /npm ci is not required/);
  assert.match(script, /rebuilding is not required/);
  assert.match(build, /node scripts\/production.mjs/);
  assert.match(script, /ExecStart=\$CURRENT\/workerd serve/);
  assert.doesNotMatch(script, /ExecStart=.*wrangler dev|--inspector-port/);
  assert.ok(script.indexOf("install-maintenance.sh") < script.indexOf("\nmigrate_local_database\n"));
});

test("behält die bisherige Login-Datei auch beim zweiten Update", { skip: process.platform === "win32" }, async (t) => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "gameson-login-")));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const unit = join(dir, "gameson.service");
  const login = join(dir, "custom-login.env");
  await writeFile(login, "");
  const section = script.slice(script.indexOf("# Reuse credentials"), script.indexOf("unit_tmp="));
  const harness = `set -Eeuo pipefail
systemctl() { printf '%s\\n' "$OLD_COMMAND"; }
${section.replaceAll("/etc/gameson/login.env", join(dir, "default.env"))}
printf '%s' "$login_file"`;
  const select = async command => (await promisify(execFile)("bash", ["-c", harness], {
    env: { ...process.env, SYSTEMD_UNIT: unit, OLD_COMMAND: command },
  })).stdout;
  await writeFile(unit, "[Service]\nExecStart=/opt/gameson/node_modules/.bin/wrangler dev\n");
  assert.equal(await select(`{ argv[]=/opt/gameson/node_modules/.bin/wrangler dev --env-file ${login} ; }`), login);
  await writeFile(unit, `[Service]\nLoadCredential=login.env:${login}\n`);
  assert.equal(await select("workerd serve --env-file /run/credentials/gameson.service/login.env"), login);
  assert.equal(await select("workerd serve --env-file %d/login.env"), login);
});

test("prüft mit workerd eine leere Installation und übernimmt die bestehende Datenbank genau einmal", { timeout: 60000, skip: process.platform === "win32" }, async (t) => {
  const exec = promisify(execFile);
  const root = fileURLToPath(new URL("../", import.meta.url));
  const caller = await realpath(await mkdtemp(join(tmpdir(), "gameson-update-")));
  const data = join(caller, "data");
  const old = join(data, "v3/d1/miniflare-D1DatabaseObject");
  const storage = join(data, "v3/do");
  const config = resolve("dist/server/gameson.json");
  const namePath = resolve("dist/server/database-name");
  t.after(() => rm(caller, { recursive: true, force: true }));
  await exec(process.execPath, ["scripts/production.mjs", "https://gameson.test"], { cwd: root });
  const name = (await readFile(namePath, "utf8")).trim();
  assert.match(name, /^[a-f0-9]{64}\.sqlite$/);
  const clean = join(caller, "clean");
  await mkdir(clean);
  for (const [file, name] of [["scripts/migrate-storage.py", "migrate-storage.py"], ["drizzle/0007_catan.sql", "0007_catan.sql"]]) {
    await copyFile(join(root, file), join(caller, name));
  }
  for (let i = 0; i < 2; i++) {
    await exec("python3", ["-I", join(caller, "migrate-storage.py"), clean, namePath]);
  }
  const empty = new DatabaseSync(join(clean, "v3/do/d1/D1Database", name), { readOnly: true });
  try { assert.equal(empty.prepare("SELECT COUNT(*) AS n FROM catan_lobbies").get().n, 0); }
  finally { empty.close(); }
  await mkdir(old, { recursive: true });
  const file = join(old, "a".repeat(64) + ".sqlite");
  const db = new DatabaseSync(file);
  db.exec(await readFile(join(root, "drizzle/0007_catan.sql"), "utf8"));
  db.exec("PRAGMA journal_mode=WAL; INSERT INTO catan_lobbies (id, name, normalized_name, host_player_id, created_at, updated_at) VALUES ('CATAN1', 'Catan', 'catan', 'host', 1, 1)");
  db.close();
  const privateDir = join(caller, "private-caller");
  await mkdir(privateDir);
  const helper = script.match(/^migrate_local_database\(\) \([\s\S]*?^\)/m)?.[0];
  assert.ok(helper);
  const harness = `set -Eeuo pipefail
runuser() {
  [[ $1 == -u && $2 == "$APP_USER" && $3 == -- && $PWD == "/" ]]
  shift 3
  "$@"
}
${helper.replace("/usr/bin/python3", "python3").replace("/usr/local/lib/gameson/migrate-storage.py", join(root, "scripts/migrate-storage.py"))}
trap 'chmod 700 "$PRIVATE_CALLER"' EXIT
chmod 000 "$PRIVATE_CALLER"
migrate_local_database "$@"
`;
  const migrate = (...args) => exec("bash", ["-c", harness, "test", ...args], { cwd: privateDir, env: {
    ...process.env, RELEASE: join(root, "dist"), DATA_DIR: data, APP_USER: "gameson-test", PRIVATE_CALLER: privateDir,
  } });
  await migrate();
  await migrate("--rollback");
  assert.deepEqual(await readdir(old), ["a".repeat(64) + ".sqlite"]);
  await migrate();
  await migrate();
  const target = join(storage, "d1/D1Database", name);
  const server = await startTestServer(config, storage);
  try {
    const response = await fetch(server.url + "/api/catan?overview=1&lobby=CATAN1");
    assert.equal(response.status, 200);
    const { lobby } = await response.json();
    assert.equal(lobby.name, "Catan");
    const account = await fetch(server.url + "/api/account");
    assert.equal(account.status, 200);
  } finally { await server.stop(); }
  const upgraded = new DatabaseSync(target);
  try {
    const lobby = upgraded.prepare("SELECT id, target_points, spectators_allowed FROM catan_lobbies").get();
    assert.equal(lobby.id, "CATAN1");
    assert.equal(lobby.target_points, 12);
    assert.equal(lobby.spectators_allowed, 0);
  } finally { upgraded.close(); }
  await writeFile(file, "");
  await assert.rejects(migrate(), /ambiguous database/);
});

test("Nginx schützt die Weiterleitung und verwendet passende HTTP/2-Syntax", async () => {
  const render = async (version, certificate) => {
    const path = fileURLToPath(new URL("../scripts/render-nginx.sh", import.meta.url));
    const harness = 'dpkg() { [[ $2 == "1.28.3" && $3 == ge && $4 == "1.25.1" ]]; }\nsource "$0"';
    return (await promisify(execFile)("bash", ["-c", harness, path, "gameson.test", "3000", certificate, version])).stdout;
  };
  const http = await render("1.28.3", "");
  assert.doesNotMatch(http, /proxy_pass/);
  assert.match(http, /acme-challenge/);
  const tls = await render("1.28.3", "/certificate");
  assert.match(tls, /http2 on;/);
  assert.doesNotMatch(tls, /listen .*ssl http2/);
  assert.match(tls, /proxy_set_header CF-Connecting-IP \$remote_addr/);
  assert.match(tls, /proxy_set_header X-Forwarded-For \$remote_addr/);
  assert.match(tls, /script-src 'self' 'nonce-\$request_id'/);
  assert.match(tls, /proxy_set_header Content-Security-Policy \$gameson_csp;/);
  assert.match(tls, /add_header Content-Security-Policy \$gameson_csp always;/);
  assert.equal(tls.match(/access_log off;/g).length, 2);
  assert.match(await render("1.24.0", "/certificate"), /listen 443 ssl http2;/);
});
