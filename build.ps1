# Builds dist/ from the repository. Run it, then deploy dist/ to Cloudflare Pages.
#
#   .\build.ps1
#   npx wrangler pages deploy dist      (or: npm run deploy)
#
# Layout that matters:
#   functions/     the backend, committed at the repo root (Cloudflare's build
#                  looks for it there), copied into dist/ for manual uploads
#   src/site/      the pages and their scripts
#   mod/           the in-game mod
#
# Edit sources, never dist/: this script regenerates it from scratch.

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$dist = Join-Path $root "dist"

if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Path $dist | Out-Null

# the static site
Copy-Item (Join-Path $root "src\site\*") $dist -Recurse -Force

# the in-game panels, published next to the site so players can reach them.
# Renamed here on purpose: a file name with a space and a "+" is awkward to
# paste into the game's "From a URL" box.
Copy-Item (Join-Path $root "mod\Mod Workshop+.js") (Join-Path $dist "mod-workshop-plus.js") -Force
# the Overhaul panel bundles its storage backend first: IndexedDB + Blobs so
# large mods can be installed in game
$overhaulJs = [System.IO.File]::ReadAllText((Join-Path $root "mod\overhaul\mw-store.js")) + "`n" +
  [System.IO.File]::ReadAllText((Join-Path $root "mod\overhaul\Mod Workshop+.js"))
[System.IO.File]::WriteAllText((Join-Path $dist "mod-workshop-overhaul.js"), $overhaulJs)

# the backend: root copy for Cloudflare's git build, dist copy for
# `wrangler pages deploy dist` and the dashboard's zip upload
Copy-Item (Join-Path $root "functions") (Join-Path $dist "functions") -Recurse -Force

# docs
Copy-Item (Join-Path $root "README.md") (Join-Path $dist "README.md") -Force

# opening either panel's URL in a browser saves the file instead of showing
# raw JavaScript. The Overhaul build only takes a mod as a device file, and
# this is the simplest way to get it onto the device.
$headers = @"
/mod-workshop-plus.js
  Content-Disposition: attachment; filename="mod-workshop-plus.js"
  X-Content-Type-Options: nosniff
  Cache-Control: public, max-age=0, must-revalidate
/mod-workshop-overhaul.js
  Content-Disposition: attachment; filename="mod-workshop-overhaul.js"
  X-Content-Type-Options: nosniff
  Cache-Control: public, max-age=0, must-revalidate
/submit-authorized
  Cache-Control: no-store
/submit-authorized.html
  Cache-Control: no-store
/assets/submit-authorized.js
  Cache-Control: no-store
"@
[System.IO.File]::WriteAllText((Join-Path $dist "_headers"), $headers)

Push-Location $root
try {
  if (Get-Command Compress-Archive -ErrorAction SilentlyContinue) {
    $zip = Join-Path $root "dist.zip"
    if (Test-Path $zip) { Remove-Item $zip -Force }
    Compress-Archive -Path $dist -DestinationPath $zip -CompressionLevel Optimal
    "Wrote dist.zip"
  }
} finally { Pop-Location }

""
"Built:"
Get-ChildItem $dist -Recurse -File | ForEach-Object { "  " + $_.FullName.Substring($dist.Length + 1) }
""
"Deploy:  npx wrangler pages deploy dist"