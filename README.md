# NaBlooLife Mod Workshop

A third-party workshop for the NaBlooLife mod loader. Two halves, one index:

- **The site** (`index.html`, `submit.html`, `admin.html`) — creators upload a `.js` from their
  device, a moderator approves it, and it appears in the public index.
- **The in-game mod** (`Mod Workshop+.js`) — a draggable panel inside the game that reads the same
  index, lets a player search, and installs with one tap.

Everything runs on Cloudflare's free tier. The site is static Pages, the API is Pages Functions,
and the files and the index live in a **KV namespace**. No build step, no server to babysit, and
no credit card: KV, Pages and Pages Functions are all on the Workers free plan. Free limits are
100,000 requests a day, 1,000 KV writes a day and 1 GiB stored, which is far more than a
moderated workshop uses. (R2 would be the nicer store, but it asks for a card on file even on its
free tier. If you ever get one, create a bucket, bind it as `MODS_BUCKET`, and the code uses it
instead — nothing else changes.)

```
functions/              the backend (/api/*, /mods/*, /icons/*), committed at the
                        repo root: Cloudflare's Pages build looks for it HERE,
                        not inside dist/
src/site/               the pages and their scripts
mod/
  Mod Workshop+.js            the panel for the classic build
  overhaul/Mod Workshop+.js  the panel for NaBlooLife Overhaul
build.ps1 / build.sh    assemble dist/ from all of the above
wrangler.jsonc          bindings and limits
dist/                   what you deploy   (generated, gitignored)
```

`functions/` lives at the root because Cloudflare's Pages build ("v2 root directory
strategy") discovers it next to `wrangler.jsonc`. The build copies it into `dist/` too, so
`wrangler pages deploy dist` and the dashboard's zip upload keep working.

## How a mod gets to a player

1. A creator opens `submit.html`, picks a `.js` from their device, fills in the listing, uploads.
2. The file is stored **unapproved** in KV under `pending/`, with a `pending.json` entry carrying
   its size, SHA-256, and the patterns a reviewer should look at. It is invisible to players.
3. A moderator opens `admin.html`, reads the code, and approves or rejects.
4. Approving copies it to `mods/<id>.js` and writes the index entry. The game panel and the browse
   page both read that index, so a mod becomes installable the moment it is approved.

## Two games, one index

NaBlooLife and NaBlooLife Overhaul take mods through different APIs, so their
mods are not interchangeable. One index serves both: every entry carries
`game` (`nabloolife-classic` or `nabloolife-overhaul`), the creators pick it on
the submit form, and each panel only offers its own game's mods. Entries without
the field are from before this existed and count as classic.

| | classic | Overhaul |
|---|---|---|
| Panel file | `mod-workshop-plus.js` | `mod-workshop-overhaul.js` |
| How the player adds the panel | Mod Loader → From a URL | open `…/mod-workshop-overhaul.js` in a browser (it downloads itself), then Settings → Custom Mod Sources → pick the file |
| How a mod is installed | the game's `FL_MODS_USER.add` | the game's own file store, `MOD_SOURCES.addFile` |
| The Overhaul build has no "install from URL" any more, so the panel cannot hand it a link. It fetches the mod's text from the workshop and registers it in the game's own source list, which is the same thing picking the file by hand does. | | |

Both panel URLs send `Content-Disposition: attachment`, so opening one in a
browser saves the file rather than displaying it as text. That is only about how
a browser treats the link: `<script src>` and `fetch()` ignore the header, which
is how the game itself and the panel load those files.

## Updates and auto-update

Every new mod gets an **update token** in the upload response, shown once. Only
the digest is stored, in a private KV object (`creators.json`) that no read route
exposes. To update a mod, the creator enters that token on the submit page and
uploads the new file. The token identifies the mod, so there is no list to pick
from; "Find my mod" shows which one it belongs to first. Wrong token, no queue.
Moderation still applies to updates: a moderator reads the new code and sees the
previous version and hash beside it. Approving bumps `version`, replaces the
file and keeps the original name, author and game. Removing a mod deletes its
owner record too.

The public index carries `meta.workshopVersion` and each entry carries a
`version`. Both panels check it at game start and whenever they open. With
auto-update on (the default, stored as `mw-auto-update`), a newer mod is
replaced through the game's own loader or source store and a toast says what
changed. With it off, nothing is touched until the player taps "Update now".
The `Auto: on/off` button in the panel header is the setting, and it persists.

The panels themselves update the same way, minus the silent part: a newer
`workshopVersion` produces "reload the game to apply". The panel files are
served with `Cache-Control: max-age=0, must-revalidate`, so the next game boot
actually fetches the new file. A mod update that already changed save data may
need a reload to clear the old version's effects; the game's own loader says so
too.

The puzzle button starts a little in from the right edge, and wherever the
player drags it is saved (`mw-fab-position`) and restored on every game start.
The panel opens relative to that saved spot.

## Setup

No domain and no GitHub needed. Cloudflare hands out a free `https://<project>.pages.dev`
hostname, and that is all this needs. A custom domain can be added later under Pages →
Custom domains.

Fastest path from this folder:

    npx wrangler login
    npx wrangler kv namespace create mod-store   # paste the id it prints into wrangler.jsonc
    .\build.ps1
    npx wrangler pages deploy dist --project-name nabloo-mods

After the first deploy, set the KV binding and `MOD_TOKEN` in the dashboard (Pages → project →
Settings → Functions), then deploy again. Every change after that is: edit `src/`, `.\build.ps1`,
`npx wrangler pages deploy dist`.

You need a Cloudflare account. Nothing here is paid, and nothing asks for a card.

1. **Create the KV namespace.** Workers & Pages → KV → create namespace, call it `mod-store`.
   Copy the namespace id it gives you.
2. **Create the Pages project.** Workers & Pages → create → Pages → **Upload assets**. Build
   locally and upload `dist/`. Repeat the upload whenever you change the site.
3. **Bind the namespace.** Pages project → Settings → Functions → KV namespace bindings:
   `MOD_STORE` → `mod-store`. For local dev, paste the same id into `wrangler.jsonc`.
4. **Set the variables.** Settings → Functions → Environment variables (production):
   - `MOD_TOKEN` — a long random string. This is the only key that can publish. Treat it like a
     password; it is compared inside the worker and never sent to a browser. Make it an encrypted
     variable if the dashboard offers it.
   - `PUBLIC_BASE` — optional, the full origin players use, e.g. `https://nabloo-mods.pages.dev`.
     If it is empty, the worker guesses from the request, which is right as long as nobody reaches
     the site through a second origin.
   - `MAX_UPLOAD_BYTES`, `ICON_MAX_BYTES` — optional, 1 MB and 512 KB by default.
5. **Point the mod at the index.** Open `Mod Workshop+.js`, set `DEFAULT_INDEX` to
   `https://<your-pages-domain>/api/mods`, run `.\build.ps1`, redeploy.
6. **Tell players.** In the game: Mod Loader → Install → From a URL, paste
   `https://<your-pages-domain>/mod-workshop-plus.js`. After a reload the puzzle-tile button opens
   the workshop.

Local testing: `npm install` then `npm run dev` runs the whole thing on `localhost:8788` with KV
emulated, uploads and moderation included. Writes propagate in about a minute on real KV
(eventual consistency); local dev is instant.

## Endpoints

| Route | What it does |
|---|---|
| `GET /api/mods` | The public index: `{ "version": 1, "mods": [ ... ] }`. |
| `GET /mods/<id>.js` | An approved mod, served as `application/javascript`. |
| `GET /icons/<id>.<ext>` | An approved icon. Raster only. |
| `POST /api/upload` | A creator sends `name`, `author`, `description`, `category`, `file`, optional `icon`. Same-origin only. |
| `GET /api/pending` | The review queue. **Moderator token.** |
| `GET /api/pending-file?id=<id>.js` | A submission as `text/plain` for reading. **Moderator token.** |
| `POST /api/moderate` | `{action: "approve"|"reject"|"remove", id}`. **Moderator token.** |

## Who is allowed to publish

Only the moderator. Anyone can upload; nothing reaches players until a moderator moves it. The
token path that the earlier static version had, where a token saved in a browser could write the
index straight into a GitHub repo, is gone on purpose: a token readable by any script on the page
had no business being able to publish.

## Truthful notes on the risks

- **A mod is not sandboxed.** It runs in the same page as the game, with the same access to the
  save. The workshop tells players that on the browse page, on the submit page, on the review page
  and inside the panel, because it is the only real protection there is.
- **The moderation is manual, not a guarantee.** The upload path stores heuristic signals
  (`scanCode` in `functions/_shared.js`): network calls, `eval`, storage reads, extra script loads,
  credentials mentioned. A reviewer reads the actual file. `admin.html` opens it as `.txt` on
  purpose so it cannot run while being reviewed.
- **`sha256` is an integrity check, not a trust check.** It was recorded at approval. It answers
  "is this the file that was approved", not "is this file safe".
- **The index is the trust boundary.** Entries are validated when written *and* when rendered:
  `file` and `icon` must be plain `https:` URLs, everything is escaped, `javascript:` never becomes
  a link. Server-side, `api/moderate.js` re-runs the same validation before publishing.
- **SVG icons are rejected** because the same origin serves pages; SVG can carry script.
- **What this build still lacks:** a durable rate limiter (burst protection is per-isolate only),
  per-identity accounts (attribution is whatever the author types), and a signature on the index.
  A setting that said *more* about tamper-proofing than that would be a lie. If traffic grows, add
  KV-based limits and an HMAC over the index; the hooks are in `_shared.js`.

## Index schema

```json
{
  "version": 1,
  "mods": [
    {
      "id": "yearly-tax-event",
      "name": "Yearly Tax Event",
      "author": "yourhandle",
      "description": "Fires a tax event every five years.",
      "category": "events",
      "file": "https://<your-domain>/mods/yearly-tax-event.js",
      "version": 1,
      "sha256": "64 hex characters, recorded at approval",
      "size": 12345,
      "updated": "2026-12-02",
      "icon": "https://<your-domain>/icons/yearly-tax-event.png"
    }
  ]
}
```

`id` is the slug of the mod name and it is the file name, so it has to be unique. Both readers
accept a missing `icon`, `sha256` and `size`.