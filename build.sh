#!/usr/bin/env bash
# Builds dist/ from src/. Run it, deploy dist/ to Cloudflare Pages.
#
#   ./build.sh
#   npx wrangler pages deploy dist
#
# Everything that is generated lives in dist/. Edit files under src/, never dist/.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
DIST="$ROOT/dist"

rm -rf "$DIST"
mkdir -p "$DIST"

# the static site + its Pages Functions
cp -R "$ROOT/src/site/." "$DIST/"

# the in-game mod, published next to the site so players can install it by URL.
# Renamed here on purpose: a file name with a space and a "+" is awkward to
# paste into the game's "From a URL" box.
cp "$ROOT/mod/Mod Workshop+.js" "$DIST/mod-workshop-plus.js"

# deploy config + docs
cp "$ROOT/README.md" "$DIST/README.md"

if command -v zip >/dev/null 2>&1; then
  (cd "$ROOT" && rm -f dist.zip && zip -qr dist.zip dist)
  echo "Wrote dist.zip"
fi

echo
echo "Built:"
find "$DIST" -type f | sed "s|$DIST/||" | sort | sed 's/^/  /'
echo
echo "Next: edit DEFAULT_INDEX in Mod Workshop+.js, run ./build.sh, then:"
echo "  npx wrangler pages deploy dist"
