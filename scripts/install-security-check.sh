#!/usr/bin/env bash
# Install only after a working release has been selected.
set -Eeuo pipefail
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
install -o root -g root -m 0755 "$script_dir/security-check.sh" /usr/local/lib/gameson/security-check
cat > /etc/systemd/system/gameson-security.service <<'UNIT'
[Unit]
Description=Check Gameson packages and Ubuntu security updates
After=network-online.target apt-daily.service
Wants=network-online.target

[Service]
Type=oneshot
DynamicUser=true
WorkingDirectory=/opt/gameson-runtime/current
ExecStart=/usr/local/lib/gameson/security-check
TimeoutStartSec=5min
PrivateTmp=true
PrivateDevices=true
ProtectSystem=strict
ProtectHome=true
NoNewPrivileges=true
CapabilityBoundingSet=
UMask=0077
UNIT
cat > /etc/systemd/system/gameson-security.timer <<'UNIT'
[Unit]
Description=Daily Gameson security checks

[Timer]
OnCalendar=*-*-* 06:30:00 UTC
RandomizedDelaySec=15min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now apt-daily.timer gameson-security.timer
if ! systemctl start gameson-security.service; then
  echo "WARNING: pending updates or incomplete security check. Review the report below." >&2
fi
journalctl -u gameson-security.service -n 25 --no-pager
