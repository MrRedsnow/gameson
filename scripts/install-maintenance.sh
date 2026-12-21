#!/usr/bin/env bash
# Called as root by setup-ubuntu.sh while it holds /run/gameson-maintenance.lock.
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin

app_user="$1"
data_dir="$2"
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
job=/usr/local/lib/gameson/maintenance.py
identity=/etc/gameson-backup/identity.age
archives=/var/backups/gameson
unit_dir=/etc/systemd/system
[[ $EUID -eq 0 && $app_user =~ ^[a-z_][a-z0-9_-]*$ && $(id -u "$app_user") != 0 ]] || exit 1
[[ $data_dir =~ ^/[a-zA-Z0-9_./-]+$ && $data_dir == "$(realpath -e -- "$data_dir")" ]] || {
  echo "Use an absolute, canonical Gameson data path without spaces or symlinks." >&2
  exit 1
}
install -d -o root -g root -m 0755 /usr/local/lib/gameson
install -o root -g root -m 0644 "$script_dir/gameson-maintenance.py" "$job"
install -d -o root -g root -m 0700 /etc/gameson-backup "$archives"
if [[ ! -e $identity ]]; then
  if compgen -G "$archives/gameson-*.tar.gz.age" >/dev/null; then
    echo "Missing Gameson backup key. Restore $identity before continuing." >&2
    exit 1
  fi
  age-keygen -o "$identity"
  echo "New Gameson backup key. Store an offline copy of $identity separately from your backups."
fi
chown root:root "$identity"
chmod 0600 "$identity"
age-keygen -y "$identity" >/dev/null

# An existing installation must have a recoverable snapshot before the first
# migration. Never prune live data from the setup command.
if [[ -d $data_dir/v3 ]] || compgen -G "$archives/gameson-*.tar.gz.age" >/dev/null; then
  /usr/bin/python3 -I "$job" "$app_user" "$data_dir" --backup-only
fi

cat > "$unit_dir/gameson-maintenance.service" <<UNIT
[Unit]
Description=Verify encrypted Gameson backup and expire old game data
After=local-fs.target
RequiresMountsFor=$data_dir $archives

[Service]
Type=oneshot
ExecStart=/usr/bin/flock -w 1800 /run/gameson-maintenance.lock /usr/bin/python3 -I $job $app_user $data_dir
TimeoutStartSec=1h
UMask=0077
NoNewPrivileges=true
PrivateNetwork=true
PrivateDevices=true
PrivateTmp=true
ProtectHome=read-only
ProtectSystem=full
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
CapabilityBoundingSet=CAP_SETUID CAP_SETGID
UNIT
cat > "$unit_dir/gameson-maintenance.timer" <<'UNIT'
[Unit]
Description=Daily Gameson backups and retention checks

[Timer]
OnCalendar=*-*-* 04:15:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
UNIT
chmod 0644 "$unit_dir/gameson-maintenance.service" "$unit_dir/gameson-maintenance.timer"
systemctl daemon-reload
systemctl enable --now gameson-maintenance.timer
