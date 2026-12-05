#!/usr/bin/env bash
# Builds dist/ from the repository. Cloudflare Pages runs this on push, and
# it is also what you run locally before `wrangler pages deploy dist`.
#
# Layout that matters:
#   functions/     the backend, committed at the repo root (Cloudflare's build
#                  looks for it there), copied into dist/ for manual uploads
#   src/site/      the pages and their scripts
#   mod/           the in-game mod
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/dist"

rm -rf "$DIST"
mkdir -p "$DIST"

# the static site
cp -R "$ROOT/src/site/." "$DIST/"

# the in-game panel, published next to the site so players can reach it.
# Renamed here on purpose: a file name with a space and a "+" is awkward to
# paste into the game's "From a URL" box. The classic panel is retired with
# its game and is no longer built.
cat "$ROOT/mod/overhaul/mw-store.js" "$ROOT/mod/overhaul/Mod Workshop+.js" > "$DIST/mod-workshop-overhaul.js"

# the backend: root copy for Cloudflare's git build, dist copy for
# `wrangler pages deploy dist` and the dashboard's zip upload
cp -R "$ROOT/functions" "$DIST/functions"

# docs
cp "$ROOT/README.md" "$DIST/README.md"

# opening the panel's URL in a browser saves the file instead of showing
# raw JavaScript. The Overhaul build only takes a mod as a device file, and
# this is the simplest way to get it onto the device.
cat > "$DIST/_headers" <<'HDR'
/mod-workshop-overhaul.js
  Content-Disposition: attachment; filename="mod-workshop-overhaul.js"
  X-Content-Type-Options: nosniff
  Cache-Control: public, max-age=0, must-revalidate
HDR

echo
echo "Built:"
find "$DIST" -type f | sed "s|$DIST/||" | sort | sed 's/^/  /'
echo
echo "Deploy:  npx wrangler pages deploy dist"