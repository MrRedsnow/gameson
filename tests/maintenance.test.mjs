import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("Ubuntu maintenance preserves live rows, verifies backups and expires old data", {
  skip: process.platform === "win32",
}, () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  execFileSync("bash", ["-n", "scripts/install-maintenance.sh"], { cwd: root });
  execFileSync("python3", ["-I", "-B", "tests/maintenance.py"], { cwd: root, stdio: "inherit" });
});
