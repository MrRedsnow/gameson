#!/usr/bin/env bash
# Called with validated values from setup-ubuntu.sh.
set -Eeuo pipefail
domain=$1
port=$2
certificate=$3
version=$4
# Ubuntu 22.04 and 24.04 still use the old syntax.
if dpkg --compare-versions "$version" ge 1.25.1; then
  http2=$'listen 443 ssl;\n    listen [::]:443 ssl;\n    http2 on;'
else
  http2=$'listen 443 ssl http2;\n    listen [::]:443 ssl http2;'
fi
cat <<CONFIG
map \$http_upgrade \$gameson_connection {
    default close;
    websocket upgrade;
}
server {
    listen 80;
    listen [::]:80;
    server_name $domain;
    server_tokens off;
    access_log off;
    error_log /dev/null emerg;
    location ^~ /.well-known/acme-challenge/ { root /var/www/gameson-acme; }
    location / { return 301 https://$domain\$request_uri; }
}
CONFIG
[[ -n $certificate ]] || exit 0
cat <<CONFIG

server {
    $http2
    server_name $domain;
    if (\$host != "$domain") { return 421; }
    server_tokens off;
    access_log off;
    error_log /dev/null emerg;
    ssl_certificate $certificate/fullchain.pem;
    ssl_certificate_key $certificate/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_tickets off;
    ssl_session_cache shared:gamesonSSL:10m;

    client_max_body_size 2m;
    add_header Strict-Transport-Security "max-age=15552000" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "no-referrer" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;
    set \$gameson_csp "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; script-src 'self' 'nonce-\$request_id'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' wss://$domain; worker-src 'self' blob:; form-action 'self'";
    add_header Content-Security-Policy \$gameson_csp always;

    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        # vinext applies the response nonce to the inline hydration scripts.
        proxy_set_header Content-Security-Policy \$gameson_csp;
        proxy_set_header Host $domain;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header CF-Connecting-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Host $domain;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Forwarded "";
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$gameson_connection;
        proxy_hide_header Referrer-Policy;
        proxy_hide_header X-Powered-By;
        proxy_buffering off;
        proxy_read_timeout 120s;
    }
}
CONFIG
