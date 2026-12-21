#!/usr/bin/env bash
set -Eeuo pipefail
umask 022

readonly SERVICE_NAME="gameson"
readonly DEFAULT_APP_USER="gameson"
readonly DEFAULT_APP_PORT="3000"
readonly DEFAULT_DATA_DIR="/var/lib/gameson"
readonly DEFAULT_GIT_REMOTE="origin"
readonly DEFAULT_CERT_RENEW_DAYS="30"

usage() {
  cat <<'EOF'
Usage:
  sudo ./scripts/setup-ubuntu.sh <domain> <email>

Example:
  sudo ./scripts/setup-ubuntu.sh games.example.com admin@example.com

Optional environment variables:
  GAMESON_APP_USER          Service account (default: gameson)
  GAMESON_PORT              Internal port (default: 3000)
  GAMESON_DATA_DIR          Persistent database directory (default: /var/lib/gameson)
  GAMESON_GIT_REMOTE        Git remote to update from (default: origin)
  GAMESON_GIT_BRANCH        Git branch to update (default: current branch)
  GAMESON_UPDATE_REPO       Set to 0 to deploy the current checkout without fetching (default: 1)
  GAMESON_FORCE_REBUILD     Set to 1 to rebuild even when the deployed revision is unchanged
  GAMESON_CERT_RENEW_DAYS   Renew certificates expiring within this many days (default: 30)

Run this script from a checked-out Gameson repository. The same command handles
the first installation and later updates. It preserves the D1 data directory,
accepts only fast-forward repository updates, and reuses valid SSL certificates.
EOF
}

fail() {
  echo "Error: $*" >&2
  exit 1
}

if [[ ${1:-} == "-h" || ${1:-} == "--help" ]]; then
  usage
  exit 0
fi

if [[ ${EUID} -ne 0 ]]; then
  fail "run this script as root (sudo)."
fi

if [[ $# -ne 2 ]]; then
  usage
  exit 2
fi

readonly DOMAIN="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
readonly ADMIN_EMAIL="$2"
readonly APP_USER="${GAMESON_APP_USER:-$DEFAULT_APP_USER}"
readonly APP_PORT="${GAMESON_PORT:-$DEFAULT_APP_PORT}"
readonly DATA_DIR="${GAMESON_DATA_DIR:-$DEFAULT_DATA_DIR}"
readonly GIT_REMOTE="${GAMESON_GIT_REMOTE:-$DEFAULT_GIT_REMOTE}"
readonly CONFIGURED_GIT_BRANCH="${GAMESON_GIT_BRANCH:-}"
readonly UPDATE_REPO="${GAMESON_UPDATE_REPO:-1}"
readonly FORCE_REBUILD="${GAMESON_FORCE_REBUILD:-0}"
readonly CERT_RENEW_DAYS="${GAMESON_CERT_RENEW_DAYS:-$DEFAULT_CERT_RENEW_DAYS}"
readonly SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
readonly APP_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
readonly CHECKOUT_USER="$(stat -c '%U' "$APP_DIR")"
readonly CHECKOUT_HOME="$(getent passwd "$CHECKOUT_USER" | cut -d: -f6)"
readonly NGINX_SITE="/etc/nginx/sites-available/$SERVICE_NAME"
readonly SYSTEMD_UNIT="/etc/systemd/system/$SERVICE_NAME.service"
readonly COMPILER=gameson-build
readonly BUILD_DIR=/var/cache/gameson-build
readonly RUNTIME=/opt/gameson-runtime
readonly CURRENT=$RUNTIME/current
readonly BUILD_STAMP=$CURRENT/.gameson-build-revision
readonly RUNTIME_OVERRIDE="$SYSTEMD_UNIT.d/zz-gameson-runtime.conf"

LOCAL_TREE_DIRTY=0
SERVICE_WAS_ACTIVE=0
HEALTHY=0
LEGACY=0
ROLLBACK=""

activate_release() {
  ln -sfn "$1" "$RUNTIME/next"
  mv -Tf "$RUNTIME/next" "$CURRENT"
}

migrate_local_database() (
  cd /
  runuser -u "$APP_USER" -- /usr/bin/python3 -I /usr/local/lib/gameson/migrate-storage.py \
    "$DATA_DIR" "$RELEASE/server/database-name" "$@"
)

cleanup() {
  local exit_code=$?
  if (( exit_code != 0 && HEALTHY == 0 && SERVICE_WAS_ACTIVE == 1 )); then
    echo "Setup failed. Restoring the previous service." >&2
    if [[ -n $ROLLBACK ]]; then
      systemctl stop gameson.service || true
      if [[ -f $ROLLBACK/original ]]; then install -m 0644 "$ROLLBACK/original" "$SYSTEMD_UNIT"; fi
      if [[ -f $ROLLBACK/override ]]; then rm -f "$RUNTIME_OVERRIDE"; fi
      if [[ -f $ROLLBACK/original-override ]]; then install -m 0644 "$ROLLBACK/original-override" "$RUNTIME_OVERRIDE"; fi
      if [[ -n $PREVIOUS ]]; then activate_release "$PREVIOUS"; else rm -f "$CURRENT"; fi
      systemctl daemon-reload
      if [[ -f $ROLLBACK/nginx ]]; then
        install -m 0644 "$ROLLBACK/nginx" "$NGINX_SITE"
        nginx -t && systemctl reload nginx
      fi
    fi
    if (( LEGACY == 1 && MIGRATED == 1 )); then migrate_local_database --rollback; fi
    systemctl start gameson.service
  fi
  exit "$exit_code"
}
MIGRATED=0
trap cleanup EXIT

run_as_checkout_owner() {
  runuser -u "$CHECKOUT_USER" -- env HOME="$CHECKOUT_HOME" "$@"
}

[[ -f /etc/os-release ]] || fail "this setup requires Ubuntu."
# shellcheck disable=SC1091
source /etc/os-release
[[ ${ID:-} == "ubuntu" ]] || fail "this setup supports Ubuntu only."
[[ $DOMAIN =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$ ]] || fail "invalid domain: $DOMAIN"
[[ $ADMIN_EMAIL == *@*.* ]] || fail "invalid email address: $ADMIN_EMAIL"
[[ $APP_PORT =~ ^[0-9]+$ ]] && (( APP_PORT >= 1024 && APP_PORT <= 65535 )) || fail "GAMESON_PORT must be between 1024 and 65535."
[[ $APP_USER =~ ^[a-z_][a-z0-9_-]*$ ]] || fail "invalid GAMESON_APP_USER."
[[ $APP_USER != "$COMPILER" ]] || fail "the server and build users must be different."
[[ $DATA_DIR =~ ^/[a-zA-Z0-9_./-]+$ && $DATA_DIR == "$(realpath -m -- "$DATA_DIR")" ]] || fail "use a dedicated, absolute data path without spaces or symlinks."
[[ $DATA_DIR != "$APP_DIR" && $DATA_DIR != "$BUILD_DIR" && $DATA_DIR != "$RUNTIME" ]] || fail "use a dedicated Gameson data directory."
if [[ -d $DATA_DIR && ! -d $DATA_DIR/v3 && -n $(find "$DATA_DIR" -mindepth 1 -maxdepth 1 ! -name tmp -print -quit) ]]; then
  fail "refusing to change an unrecognized nonempty data directory."
fi
[[ $APP_DIR != *$'\n'* && $APP_DIR != *' '* ]] || fail "the repository path must not contain spaces or newlines."
[[ -n $CHECKOUT_HOME ]] || fail "could not determine the repository owner's home directory."
[[ -f "$APP_DIR/package.json" && -f "$APP_DIR/package-lock.json" ]] || fail "run this script from the Gameson repository."
[[ $UPDATE_REPO == 0 || $UPDATE_REPO == 1 ]] || fail "GAMESON_UPDATE_REPO must be 0 or 1."
[[ $FORCE_REBUILD == 0 || $FORCE_REBUILD == 1 ]] || fail "GAMESON_FORCE_REBUILD must be 0 or 1."
[[ $CERT_RENEW_DAYS =~ ^[0-9]+$ ]] && (( CERT_RENEW_DAYS >= 1 && CERT_RENEW_DAYS <= 30 )) || fail "GAMESON_CERT_RENEW_DAYS must be between 1 and 30."
[[ $GIT_REMOTE =~ ^[a-zA-Z0-9._-]+$ ]] || fail "GAMESON_GIT_REMOTE must be a Git remote name."
CERT_RENEW_SECONDS="$((CERT_RENEW_DAYS * 86400))"

export DEBIAN_FRONTEND=noninteractive

echo "[1/8] Updating the Gameson repository"
command -v git >/dev/null 2>&1 || fail "Git is required because this script runs from a Git checkout."
run_as_checkout_owner git -C "$APP_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "the Gameson directory is not a Git checkout."

tracked_changes="$(run_as_checkout_owner git -C "$APP_DIR" status --porcelain --untracked-files=no)"
if [[ -n $tracked_changes ]]; then
  if [[ $UPDATE_REPO == 1 ]]; then
    fail "the repository contains tracked local changes. Commit or stash them, or rerun with GAMESON_UPDATE_REPO=0."
  fi
  LOCAL_TREE_DIRTY=1
fi

if [[ -n $CONFIGURED_GIT_BRANCH ]]; then
  GIT_BRANCH="$CONFIGURED_GIT_BRANCH"
else
  GIT_BRANCH="$(run_as_checkout_owner git -C "$APP_DIR" symbolic-ref --quiet --short HEAD)" || fail "detached HEAD: set GAMESON_GIT_BRANCH explicitly."
fi
run_as_checkout_owner git check-ref-format --branch "$GIT_BRANCH" >/dev/null 2>&1 || fail "invalid Git branch: $GIT_BRANCH"

if [[ $UPDATE_REPO == 1 ]]; then
  before_revision="$(run_as_checkout_owner git -C "$APP_DIR" rev-parse HEAD)"
  before_script_hash="$(sha256sum "${BASH_SOURCE[0]}" | cut -d' ' -f1)"
  run_as_checkout_owner git -C "$APP_DIR" fetch --prune "$GIT_REMOTE" "$GIT_BRANCH"
  run_as_checkout_owner git -C "$APP_DIR" merge --ff-only FETCH_HEAD
  after_revision="$(run_as_checkout_owner git -C "$APP_DIR" rev-parse HEAD)"
  after_script_hash="$(sha256sum "$APP_DIR/scripts/setup-ubuntu.sh" | cut -d' ' -f1)"

  if [[ $before_revision != "$after_revision" ]]; then
    echo "Repository updated: ${before_revision:0:12} -> ${after_revision:0:12}"
  else
    echo "Repository is already up to date at ${after_revision:0:12}."
  fi

  if [[ $before_script_hash != "$after_script_hash" && ${GAMESON_SETUP_REEXECUTED:-0} != 1 ]]; then
    echo "The setup script was updated; continuing with the new version."
    export GAMESON_SETUP_REEXECUTED=1
    exec "$APP_DIR/scripts/setup-ubuntu.sh" "$DOMAIN" "$ADMIN_EMAIL"
  fi
else
  echo "Repository update skipped (GAMESON_UPDATE_REPO=0)."
fi

# Serialize deployment and retention, including a manual run of the timer job.
exec 9>/run/gameson-maintenance.lock
flock -w 1800 9 || fail "another update or backup is still running."

echo "[2/8] Installing system packages"
apt-get update -o APT::Update::Error-Mode=any
apt-get install -y --no-install-recommends ca-certificates curl git gnupg nginx openssl certbot python3-certbot-nginx age python3 python3-apt util-linux

echo "[3/8] Updating the Node.js runtime"
if ! command -v node >/dev/null 2>&1 || (( $(node -p 'Number(process.versions.node.split(".")[0])') < 22 )); then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
    | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  chmod 0644 /etc/apt/keyrings/nodesource.gpg
  echo 'deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main' > /etc/apt/sources.list.d/nodesource.list
  apt-get update -o APT::Update::Error-Mode=any
fi
# Also install patch releases when a suitable major version is already present.
apt-get install -y --no-install-recommends nodejs
dpkg --compare-versions "$(node -p process.versions.node)" ge 22.24.0 || fail "Node.js 22.24.0 or newer is required. Check the NodeSource repository."
echo "Building with Node.js $(node --version)"

echo "[4/8] Preparing isolated service and build accounts"
for account in "$APP_USER" "$COMPILER"; do
  if ! id "$account" >/dev/null 2>&1; then
    home=$DATA_DIR
    [[ $account != "$COMPILER" ]] || home=$BUILD_DIR
    useradd --system --user-group --home-dir "$home" --shell /usr/sbin/nologin "$account"
  fi
  [[ $(id -u "$account") != 0 ]] || fail "service accounts must be unprivileged."
done
APP_GROUP="$(id -gn "$APP_USER")"
install -d -o "$APP_USER" -g "$APP_GROUP" -m 0700 "$DATA_DIR"
install -d -o "$COMPILER" -g "$(id -gn "$COMPILER")" -m 0700 "$BUILD_DIR"
install -d -o root -g root -m 0755 "$RUNTIME" /etc/gameson /usr/local/lib/gameson
install -m 0644 "$APP_DIR/drizzle/0007_catan.sql" /usr/local/lib/gameson/0007_catan.sql
install -m 0644 "$SCRIPT_DIR/migrate-storage.py" /usr/local/lib/gameson/migrate-storage.py

echo "[5/8] Preparing and testing the production release"
dependency_hash="$({ node --version; sha256sum "$APP_DIR/package.json" "$APP_DIR/package-lock.json"; } | sha256sum | cut -d' ' -f1)"
source_revision="$(run_as_checkout_owner git -C "$APP_DIR" rev-parse HEAD)"
expected_build_revision="$source_revision:$dependency_hash:$DOMAIN"
[[ $LOCAL_TREE_DIRTY == 0 ]] || expected_build_revision="dirty:$expected_build_revision"
PREVIOUS="$(readlink "$CURRENT" || true)"
RELEASE="$CURRENT"
if [[ $FORCE_REBUILD == 1 || $LOCAL_TREE_DIRTY == 1 || ! -x $CURRENT/workerd || ! -f $CURRENT/server/gameson.json || ! -f $CURRENT/server/database-name || ! -f $BUILD_STAMP || $(<"$BUILD_STAMP") != "$expected_build_revision" ]]; then
  # The old service keeps running throughout installation, build and preflight.
  install -m 0755 "$SCRIPT_DIR/build-release.sh" /usr/local/lib/gameson/build-release
  (
    cd -- "$APP_DIR"
    run_as_checkout_owner git ls-files -z | tar -cf - --no-recursion --null -T - \
      | (cd / && runuser -u "$COMPILER" -- env -i HOME="$BUILD_DIR" PATH=/usr/bin:/bin WRANGLER_SEND_METRICS=false \
          /usr/local/lib/gameson/build-release "$dependency_hash" "https://$DOMAIN")
  )
  RELEASE="$(mktemp -d "$RUNTIME/release.XXXXXXXX")"
  cp -R --no-preserve=ownership "$BUILD_DIR/release/." "$RELEASE/"
  chmod 0755 "$RELEASE"
  (cd / && runuser -u "$APP_USER" -- test -x "$RELEASE/workerd" && runuser -u "$APP_USER" -- test -r "$RELEASE/server/database-name") || fail "incomplete or unreadable release."
  printf '%s\n' "$expected_build_revision" > "$RELEASE/.gameson-build-revision"
else
  echo "The production build matches ${source_revision:0:12}; rebuilding is not required."
fi

echo "[6/8] Backing up game data and configuring workerd"
# Reuse credentials from the documented Wrangler service override if present.
login_file=/etc/gameson/login.env
if [[ -f $SYSTEMD_UNIT ]]; then
  saved_login="$(sed -n 's|^LoadCredential=login.env:||p' "$SYSTEMD_UNIT")"
  if [[ $saved_login =~ ^/[a-zA-Z0-9_./-]+$ ]]; then login_file="$saved_login"; fi
fi
old_command="$(systemctl show -p ExecStart --value gameson.service 2>/dev/null || true)"
if [[ $old_command =~ --env-file[[:space:]]+(/[a-zA-Z0-9_./-]+) && ${BASH_REMATCH[1]} != /run/credentials/* ]]; then
  login_file="${BASH_REMATCH[1]}"
fi
if [[ $login_file == /etc/gameson/login.env && ! -e $login_file ]]; then
  install -o root -g root -m 0600 /dev/null "$login_file"
fi
[[ -f $login_file && ! -L $login_file ]] || fail "check the Gameson login environment file."
unit_tmp="$(mktemp)"
cat > "$unit_tmp" <<UNIT
[Unit]
Description=Gameson production game server
After=network-online.target
Wants=network-online.target
RequiresMountsFor=$DATA_DIR

[Service]
Type=simple
User=$APP_USER
Group=$APP_GROUP
WorkingDirectory=$CURRENT
LoadCredential=login.env:$login_file
ExecStart=$CURRENT/workerd serve server/gameson.json --experimental --data-dir $DATA_DIR/v3/do --socket-addr http=127.0.0.1:$APP_PORT --env-file %d/login.env
Restart=always
RestartSec=5
TimeoutStopSec=30
NoNewPrivileges=true
PrivateTmp=true
PrivateDevices=true
ProtectHome=true
ProtectSystem=strict
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
ProtectControlGroups=true
RestrictSUIDSGID=true
RestrictNamespaces=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
CapabilityBoundingSet=
ReadWritePaths=$DATA_DIR
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT

if systemctl is-active --quiet gameson.service; then SERVICE_WAS_ACTIVE=1; fi
# Stop for the one-time path change. All later backups can run online.
if [[ $old_command == *"wrangler dev"* || -d "$DATA_DIR/v3/d1/miniflare-D1DatabaseObject" && ! -d "$DATA_DIR/v3/do/d1/D1Database" ]]; then
  LEGACY=1
  if (( SERVICE_WAS_ACTIVE )); then systemctl stop gameson.service; fi
fi
bash "$SCRIPT_DIR/install-maintenance.sh" "$APP_USER" "$DATA_DIR"
migrate_local_database
MIGRATED=1
if [[ $RELEASE != "$CURRENT" || $login_file -nt $SYSTEMD_UNIT ]] || ! cmp -s "$unit_tmp" "$SYSTEMD_UNIT" || ! systemctl is-active --quiet gameson.service; then
  ROLLBACK="$(mktemp -d "$RUNTIME/rollback.XXXXXXXX")"
  if [[ -f $SYSTEMD_UNIT ]]; then cp "$SYSTEMD_UNIT" "$ROLLBACK/original"; fi
  if [[ -f $NGINX_SITE ]]; then cp "$NGINX_SITE" "$ROLLBACK/nginx"; fi
  install -m 0644 "$unit_tmp" "$SYSTEMD_UNIT"
  if [[ $RELEASE != "$CURRENT" ]]; then activate_release "$RELEASE"; fi
  # A previous login override may explicitly start wrangler dev. Keep its file
  # and unrelated settings, replacing only the obsolete command.
  if [[ $old_command == *"wrangler dev"* && -d $SYSTEMD_UNIT.d ]]; then
    { echo '[Service]'; echo 'ExecStart='; grep '^ExecStart=' "$SYSTEMD_UNIT"; } > "$RUNTIME_OVERRIDE"
    touch "$ROLLBACK/override"
  elif [[ -f "$RUNTIME_OVERRIDE" ]]; then
    cp "$RUNTIME_OVERRIDE" "$ROLLBACK/original-override"
    { echo '[Service]'; echo 'ExecStart='; grep '^ExecStart=' "$SYSTEMD_UNIT"; } > "$RUNTIME_OVERRIDE"
  fi
  systemctl daemon-reload
  systemctl enable gameson.service
  systemctl restart gameson.service
fi
rm -f "$unit_tmp"
for attempt in {1..30}; do
  if curl -fs --max-time 3 "http://127.0.0.1:$APP_PORT/api/account" >/dev/null 2>&1 \
    && curl -fs --max-time 5 "http://127.0.0.1:$APP_PORT/api/catan?nearby=1" >/dev/null 2>&1; then
    break
  fi
  (( attempt < 30 )) || fail "account or lobby check failed. Review journalctl -u gameson."
  sleep 1
done

find_certificate_dir() {
  local candidate
  [[ -d /etc/letsencrypt/live ]] || return 1
  while IFS= read -r -d '' candidate; do
    [[ -f "$candidate/fullchain.pem" && -f "$candidate/privkey.pem" ]] || continue
    if openssl x509 -in "$candidate/fullchain.pem" -noout -checkhost "$DOMAIN" 2>/dev/null | grep -q 'does match certificate'; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done < <(find /etc/letsencrypt/live -mindepth 1 -maxdepth 1 -type d -print0)
  return 1
}

certificate_dir="$(find_certificate_dir || true)"

configure_nginx() {
  local candidate previous version
  candidate="$(mktemp)"
  previous="$(mktemp)"
  version="$(nginx -v 2>&1 | sed -n 's|^nginx version: nginx/\([0-9.]*\).*|\1|p')"
  [[ -n $version ]] || fail "could not detect nginx version."
  bash "$SCRIPT_DIR/render-nginx.sh" "$DOMAIN" "$APP_PORT" "$certificate_dir" "$version" > "$candidate"
  if [[ -f $NGINX_SITE ]]; then cp "$NGINX_SITE" "$previous"; fi
  install -m 0644 "$candidate" "$NGINX_SITE"
  ln -sfn "$NGINX_SITE" "/etc/nginx/sites-enabled/$SERVICE_NAME"
  if ! nginx -t; then
    if [[ -s $previous ]]; then
      install -m 0644 "$previous" "$NGINX_SITE"
    else
      rm -f "/etc/nginx/sites-enabled/$SERVICE_NAME"
    fi
    fail "invalid Nginx configuration. The previous configuration was retained."
  fi
  rm -f "$candidate" "$previous"
  systemctl enable --now nginx
  systemctl reload nginx
}

echo "[7/8] Configuring Nginx"
install -d -m 0755 /var/www/gameson-acme /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' 'nginx -t && systemctl reload nginx' > /etc/letsencrypt/renewal-hooks/deploy/gameson-nginx
chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/gameson-nginx
configure_nginx
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q '^Status: active'; then
  ufw allow 'Nginx Full'
fi

echo "[8/8] Checking Let's Encrypt SSL"
if [[ -z $certificate_dir ]]; then
  echo "No certificate for $DOMAIN exists yet; requesting the initial certificate."
  certbot certonly --webroot -w /var/www/gameson-acme --non-interactive --agree-tos \
    --email "$ADMIN_EMAIL" --domain "$DOMAIN" --cert-name "$DOMAIN"
  certificate_dir="$(find_certificate_dir)" || fail "certificate not found after issuance."
  configure_nginx
elif openssl x509 -in "$certificate_dir/fullchain.pem" -noout -checkend "$CERT_RENEW_SECONDS"; then
  certificate_expiry="$(openssl x509 -in "$certificate_dir/fullchain.pem" -noout -enddate | cut -d= -f2-)"
  echo "Certificate is valid beyond the renewal window (expires $certificate_expiry); Certbot is not required."
else
  certificate_name="$(basename "$certificate_dir")"
  echo "Certificate expires within $CERT_RENEW_DAYS days; renewing $certificate_name."
  certbot renew --non-interactive --cert-name "$certificate_name"
fi
systemctl enable --now certbot.timer
for path in / /api/account; do
  # Wait for the new Nginx generation, require a trusted certificate and a
  # direct HTTP 200 on this server (a redirect alone does not count).
  for attempt in {1..5}; do
    if [[ $(curl -sS -o /dev/null -w '%{http_code}' --max-time 8 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN$path") == 200 ]]; then
      break
    fi
    (( attempt < 5 )) || fail "local HTTPS health check failed for $path."
    sleep 1
  done
done
HEALTHY=1
if [[ $login_file == /etc/gameson/login.env ]]; then
  # The legacy service needed direct read access until the switch succeeded.
  chown root:root "$login_file"
  chmod 0600 "$login_file"
fi
if [[ -n $ROLLBACK ]]; then rm -rf -- "$ROLLBACK"; fi
bash "$SCRIPT_DIR/install-security-check.sh"
curl -fsS --max-time 15 "https://$DOMAIN/" >/dev/null || fail "public HTTPS health check failed. Check DNS and firewall settings."

# Retain the preceding known-good release until the next successful update.
active="$(readlink "$CURRENT")"
if [[ $active != "$PREVIOUS" ]]; then
  for candidate in "$RUNTIME"/release.????????; do
    if [[ -d $candidate && $candidate != "$active" && $candidate != "$PREVIOUS" ]]; then
      rm -rf -- "$candidate"
    fi
  done
fi
current_revision="$(run_as_checkout_owner git -C "$APP_DIR" rev-parse --short=12 HEAD)"
cat <<EOF

Gameson $current_revision is running at https://$DOMAIN

Service status:     systemctl status $SERVICE_NAME
Live logs:          journalctl -u $SERVICE_NAME -f
Database data:      $DATA_DIR
Encrypted backups:  /var/backups/gameson (14 days)
Recovery key:       /etc/gameson-backup/identity.age (keep a separate offline copy)
Daily jobs:         systemctl list-timers gameson-maintenance.timer gameson-security.timer
Security report:    journalctl -u gameson-security.service -n 50 --no-pager

To install future updates, run the same command again:
  cd $APP_DIR && sudo ./scripts/setup-ubuntu.sh $DOMAIN $ADMIN_EMAIL
EOF
