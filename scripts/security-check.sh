#!/usr/bin/env bash
# Daily read-only advisory check. A nonzero result marks the unit failed.
set -Eeuo pipefail
export PATH=/usr/sbin:/usr/bin:/sbin:/bin
export LC_ALL=C
export HOME=/tmp
export npm_config_cache=/tmp/gameson-audit
result=0
echo "Gameson npm dependency report"
npm audit --package-lock-only --ignore-scripts --registry=https://registry.npmjs.org/ --fetch-retries=1 || result=1
echo "Ubuntu security and Node.js updates"
/usr/bin/python3 -I - <<'PY' || result=1
import apt
import apt_pkg
from pathlib import Path
import sys
import time

# The normal Ubuntu apt-daily timer refreshes the local package index.
stamp = Path("/var/lib/apt/lists")
indexes = list(stamp.glob("*InRelease"))
if not indexes or max(f.stat().st_mtime for f in indexes) < time.time() - 3 * 86400:
    print("Package metadata may be stale. Check apt-daily.timer and apt-get update.")
    sys.exit(1)
cache = apt.Cache()
updates = []
for package in cache:
    if not package.is_installed:
        continue
    for version in package.versions:
        if apt_pkg.version_compare(version.version, package.installed.version) <= 0:
            continue
        if package.name == "nodejs" or any((o.archive or "").endswith("-security") for o in version.origins):
            updates.append(package.name)
            break
print("Pending security or Node.js updates:", ", ".join(sorted(updates)) or "none")
if Path("/run/reboot-required").exists():
    print("Ubuntu recommends a reboot.")
    sys.exit(1)
sys.exit(int(bool(updates)))
PY
exit "$result"
