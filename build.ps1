# Builds dist/ from src/. Run it, deploy dist/ to Cloudflare Pages.
#
#   .\build.ps1
#   npx wrangler pages deploy dist      (or: npm run deploy)
#
# Everything that is generated lives in dist/. Edit files under src/, never dist/.

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$dist = Join-Path $root "dist"

if (Test-Path $dist) { Remove-Item $dist -Recurse -Force }
New-Item -ItemType Directory -Path $dist | Out-Null

# the static site + its Pages Functions
Copy-Item (Join-Path $root "src\site\*") $dist -Recurse -Force

# the in-game mod, published next to the site so players can install it by URL.
# Renamed here on purpose: a file name with a space and a "+" is awkward to
# paste into the game's "From a URL" box.
Copy-Item (Join-Path $root "mod\Mod Workshop+.js") (Join-Path $dist "mod-workshop-plus.js") -Force

# deploy config + docs
Copy-Item (Join-Path $root "README.md") (Join-Path $dist "README.md") -Force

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
"Next: edit DEFAULT_INDEX in Mod Workshop+.js, run .\build.ps1, then:"
"  npx wrangler pages deploy dist"
