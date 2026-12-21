#!/usr/bin/env bash
# Runs under a dedicated build account without access to the live database.
set -Eeuo pipefail
cd -- "$HOME"
umask 022
# Source files arrive via tar, including local tracked edits when requested.
# Keep the npm cache and reuse node_modules only for precisely the same lock.
work="$(mktemp -d "$HOME/checkout.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
cd -- "$work"
tar --no-same-owner -xf -
if [[ -x ../modules/.bin/workerd && -f ../modules/.gameson-dependency-hash && $(<../modules/.gameson-dependency-hash) == "$1" ]]; then
  echo "Dependencies match package-lock.json; npm ci is not required."
  mv ../modules node_modules
else
  npm ci --no-fund --no-audit
  printf '%s\n' "$1" > node_modules/.gameson-dependency-hash
fi
npm run build
node scripts/production.mjs "$2"
mkdir release
cp -R dist/client dist/server release/
cp -L "$(node -p "require('workerd').default")" release/workerd
cp package.json package-lock.json release/
# Development source maps and local configuration have no place in an installed release.
find release -type f \( -name '*.map' -o -name '.env*' -o -name '.dev.vars*' \) -delete
if [[ -n $(find release ! -type f ! -type d -print -quit) ]]; then
  echo "Unexpected special file in release." >&2
  exit 1
fi
rm -rf -- ../modules ../release
mv node_modules ../modules
mv release ../release
