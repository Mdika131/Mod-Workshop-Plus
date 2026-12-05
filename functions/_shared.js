/* Shared helpers for the Mod Workshop backend.
 * Nothing in here is routed: files starting with "_" are not exposed by Pages.
 */

const MAX_BYTES_DEFAULT = 1024 * 1024;
const ICON_MAX_BYTES = 512 * 1024;
const ICON_MAX_BYTES_DEFAULT = ICON_MAX_BYTES;
const CATEGORIES = ["events", "careers", "gameplay", "ui", "graphics", "content", "cheats", "other"];
/* One index serves both games, but their mods are not interchangeable: the
 * classic build installs through FL_MODS_USER, the Overhaul build through
 * MOD_SOURCES, and a mod written for one does nothing on the other. Entries
 * carry the game they are for. Anything without the field predates this and
 * is classic. */
const GAMES = ["nabloolife-classic", "nabloolife-overhaul"];

/* Version format: semantic (major.minor.patch) or custom string.
 * Changelog: array of { version, date, changes: string[] } */
const VERSION_REGEX = /^v?\d+(\.\d+){0,2}(-[a-z0-9.-]+)?$/i;

function parseVersion(v) {
  const s = String(v || "").replace(/^v/, "");
  const parts = s.split(".").map(n => parseInt(n.split("-")[0], 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

export function compareVersion(a, b) {
  const aa = parseVersion(a);
  const bb = parseVersion(b);
  for (let i = 0; i < 3; i++) {
    if (aa[i] !== bb[i]) return aa[i] - bb[i];
  }
  return 0;
}

/* "v1.2.3" -> "v1.2.4". Anything unparseable starts at v1.0.0. */
export function bumpPatch(v) {
  const [maj, min, pat] = parseVersion(v);
  return "v" + maj + "." + min + "." + (pat + 1);
}

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS, POST",
  "access-control-allow-headers": "content-type, authorization",
  "access-control-max-age": "86400",
};

export function json(data, init) {
  const headers = new Headers(init && init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data, null, 2), { ...(init || {}), headers });
}

export function ok(data, init) {
  return json({ ok: true, ...data }, init);
}

export function fail(status, message) {
  return json({ ok: false, error: message }, { status });
}

export function withCors(res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(CORS_HEADERS)) if (!headers.has(k)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

/* https is required in the wild: a mod pulled by <script src> over plain
 * http is blocked as mixed content from an https page anyway. The exception
 * is localhost, so `wrangler pages dev` and the local test server work. */
export function safeUrl(url) {
  const u = String(url || "");
  if (!u) return "";
  try {
    const p = new URL(u);
    if (p.protocol === "https:") return u;
    if (p.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(p.hostname)) return u;
  } catch {}
  return "";
}

export const entryUrlOk = (url) => !!safeUrl(url);

/* ------------------------------------------------------------------ limits */

/* KV allows only 25 MiB in one value. Bigger mods are split into parts and
 * put back together on read, so the 100 MB authorized limit is real. */
export const CHUNK_BYTES = 20 * 1024 * 1024;

/* Storage helpers return either raw bytes (KV) or a small object with .body
 * (R2-like KV wrapper). Accept both so a chunked or a legacy file can be
 * written back out without turning into an empty entry. */
export function asBytes(value) {
  if (value == null) return null;
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value.body !== undefined) return asBytes(value.body);
  return null;
}

function toBytes(value) {
  const bytes = asBytes(value);
  return bytes === null ? value : bytes;
}

export async function putValueChunks(kv, key, value) {
  const bytes = toBytes(value);
  const total = bytes.byteLength;
  const count = Math.max(1, Math.ceil(total / CHUNK_BYTES));
  for (let i = 0; i < count; i++) {
    // a view, not a copy: a 20 MB slice per part adds up fast
    const part = bytes.subarray(i * CHUNK_BYTES, Math.min(total, (i + 1) * CHUNK_BYTES));
    await kv.put(key + ".part." + i, part);
  }
  await kv.put(key + ".meta", JSON.stringify({ chunks: count, size: total }));
}

/* Read one stored value as bytes, whichever backend is bound. The KV shim
 * returns a wrapper, R2 returns an object with arrayBuffer(), and a plain KV
 * returns a string. Chunk reassembly and legacy files both need raw bytes:
 * handing a wrapper to new Response() is what turned five published mods
 * into the text "[object Object]". */
async function readRaw(kv, key) {
  const value = await kv.get(key);
  if (value == null) return null;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (typeof value.arrayBuffer === "function") return new Uint8Array(await value.arrayBuffer());
  if (value.body !== undefined) {
    const body = value.body;
    if (typeof body.arrayBuffer === "function") return new Uint8Array(await body.arrayBuffer());
    return asBytes(body);
  }
  return null;
}

export async function getValueChunks(kv, key) {
  const metaObj = await kv.get(key + ".meta");
  if (!metaObj) return readRaw(kv, key); // older, single-value entry
  const metaRaw = typeof metaObj === "string" ? metaObj : await metaObj.text();
  const meta = JSON.parse(metaRaw);
  const out = new Uint8Array(meta.size);
  let off = 0;
  for (let i = 0; i < meta.chunks; i++) {
    const part = await readRaw(kv, key + ".part." + i);
    if (!part) throw new Error("A chunk of " + key + " is missing.");
    out.set(part, off);
    off += part.byteLength;
  }
  return out;
}

export async function deleteValueChunks(kv, key) {
  const metaObj = await kv.get(key + ".meta");
  await kv.delete(key).catch(() => {});
  if (!metaObj) return;
  try {
    const metaRaw = typeof metaObj === "string" ? metaObj : await metaObj.text();
    const meta = JSON.parse(metaRaw);
    for (let i = 0; i < meta.chunks; i++) await kv.delete(key + ".part." + i).catch(() => {});
  } catch {}
  await kv.delete(key + ".meta").catch(() => {});
}

/* Move a value to another key without ever holding the whole file. Publishing
 * a 40 MB mod used to assemble all of it and write it again, which is more
 * than the free runtime allows; parts are copied one at a time instead. */
export async function copyValueChunks(kv, fromKey, toKey) {
  const metaObj = await kv.get(fromKey + ".meta");
  if (!metaObj) return false;
  const metaRaw = typeof metaObj === "string" ? metaObj : await metaObj.text();
  const meta = JSON.parse(metaRaw);
  for (let i = 0; i < meta.chunks; i++) {
    const part = await readRaw(kv, fromKey + ".part." + i);
    if (!part) throw new Error("A chunk of " + fromKey + " is missing.");
    await kv.put(toKey + ".part." + i, part);
  }
  await kv.put(toKey + ".meta", JSON.stringify(meta));
  return true;
}

/* Last stage reached by a request, kept in KV so it survives the isolate
 * being killed for CPU or memory. Read by /api/diagnostics. */
export async function recordDiag(env, area, data) {
  try {
    const body = JSON.stringify({ ...data, at: new Date().toISOString() });
    await store(env).put("diag/" + area + ".json", body);
  } catch {}
}

export async function readDiag(env, area) {
  try {
    const obj = await store(env).get("diag/" + area + ".json");
    if (!obj) return null;
    return JSON.parse(await obj.text());
  } catch {
    return null;
  }
}

export function limits(env, authorized = false) {
  // Authorized uploads must not be capped by MAX_UPLOAD_BYTES, which is bound
  // to 1 MB for everyone in the Pages project.
  if (authorized) return 100 * 1024 * 1024;
  const n = Number(env.MAX_UPLOAD_BYTES);
  return Number.isFinite(n) && n > 0 ? n : 1024 * 1024;
}

export function iconLimits(env, authorized = false) {
  if (authorized) return 5 * 1024 * 1024;
  const n = Number(env.ICON_MAX_BYTES);
  return Number.isFinite(n) && n > 0 ? n : 512 * 1024;
}

/* --------------------------------------------------------------- validation */

export function slugify(s) {
  return String(s || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function cleanText(s, max) {
  const t = String(s == null ? "" : s)
    // strip control characters, they have no business in a listing
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .trim();
  return t.length > max ? t.slice(0, max) : t;
}

const FILE_RE = /^[a-z0-9][a-z0-9-]{0,58}\.js$/i;
const ICON_RE = /^[a-z0-9][a-z0-9-]{0,58}\.(png|jpe?g|webp|gif)$/i;

/* Everything that ends up in the index is checked here, at the only door
 * where it can be checked: before it is written. The readers (the site and
 * the in-game panel) still re-check what they render, but the index must
 * never hold an entry that could execute by itself. */
/* keepId is used by updates: the display name may change but the id is fixed
 * to the one minted on the first upload, so file URLs never break. */
export function validateDraft(fields, env, opts = {}) {
  const keepId = opts.keepId || "";
  const errors = [];
  const name = cleanText(fields.name, 80);
  const author = cleanText(fields.author, 60);
  const description = cleanText(fields.description, 2000);
  const category = cleanText(fields.category, 24).toLowerCase();
  const game = cleanText(fields.game, 40).toLowerCase() || "nabloolife-classic";

  if (name.length < 2) errors.push("Name is required (2 to 80 characters).");
  if (author.length < 1) errors.push("Author is required.");
  if (description.length < 10) errors.push("Describe the mod in at least 10 characters.");
  if (!CATEGORIES.includes(category)) errors.push("Pick a category from the list.");
  if (!GAMES.includes(game)) errors.push("Pick which game the mod is for.");

  const id = keepId || slugify(name);
  if (!keepId && !/^[a-z0-9][a-z0-9-]{1,58}$/.test(id)) errors.push("Name has to produce a usable name for the file, like yearly-tax-event.");

  return { ok: errors.length === 0, errors, draft: { id, name, author, description, category, game } };
}

/* Version and changelog helpers — web only, not sent to the game */
export function validateVersion(v) {
  const s = String(v || "").trim();
  if (!s) return { ok: true, version: "v1.0.0" };
  // Accept semver (1.0.0, v1.0.0, 1.0.0-beta) or simple numbers (1, 1.2, 1.2.3)
  if (!VERSION_REGEX.test(s)) {
    return { ok: false, error: "Version must be like 1.0.0, v1.2, or 2.0.0-beta" };
  }
  // Build the version from its parts so approval always accepts what upload
  // accepted. A typed "V2.0-BETA" used to become "vV2.0-BETA", which failed
  // entryIsSafe() later with a confusing validation error at approval time.
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([a-z0-9.-]+))?$/i.exec(s);
  if (!m) return { ok: false, error: "Version must be like 1.0.0, v1.2, or 2.0.0-beta" };
  const pre = m[4] ? "-" + m[4].toLowerCase() : "";
  return { ok: true, version: "v" + [m[1], m[2] || "0", m[3] || "0"].join(".") + pre };
}

export function validateChangelog(cl) {
  if (!cl || !Array.isArray(cl)) return { ok: true, changelog: [] };
  const out = [];
  for (const entry of cl) {
    if (!entry || typeof entry !== "object") continue;
    const v = String(entry.version || "").trim();
    const changes = Array.isArray(entry.changes) ? entry.changes.filter(c => typeof c === "string" && c.trim()) : [];
    const date = String(entry.date || "").trim();
    if (!v || !changes.length) continue;
    const vCheck = validateVersion(v);
    if (!vCheck.ok) continue;
    out.push({
      version: vCheck.version,
      changes: changes.slice(0, 20),
      date: date || new Date().toISOString().slice(0, 10)
    });
  }
  // Sort newest first
  out.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return { ok: true, changelog: out };
}

/* Creators write plain text, not JSON. A plain string is one change per line,
 * and this build the changelog entry for the version being uploaded. A JSON
 * array is still accepted, for anyone sending it directly. */
export function normalizeChangelogInput(input, version) {
  if (Array.isArray(input)) return validateChangelog(input);
  const lines = String(input == null ? "" : input)
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
    .filter(Boolean)
    .slice(0, 20);
  if (!lines.length) return { ok: true, changelog: [] };
  const vCheck = validateVersion(version);
  if (!vCheck.ok) return { ok: true, changelog: [] };
  return {
    ok: true,
    changelog: [{ version: vCheck.version, changes: lines, date: new Date().toISOString().slice(0, 10) }],
  };
}

export function mergeChangelog(existing, incoming) {
  const map = new Map();
  for (const e of (existing || [])) map.set(e.version, e);
  for (const e of (incoming || [])) map.set(e.version, e);
  const out = Array.from(map.values());
  out.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return out;
}

/* Heuristics only. They exist to help the human who reviews an upload, never
 * to auto-block: a mod can hide anything it wants inside a string. */
export function scanCode(code) {
  const signals = [];
  const add = (label, re) => {
    if (re.test(code)) signals.push(label);
  };
  add("talks to the network", /\bfetch\s*\(|XMLHttpRequest|\$\.ajax|navigator\.sendBeacon/i);
  add("loads more scripts", /<script[^>]+src\s*=/i);
  add("reads browser storage", /localStorage|sessionStorage|document\.cookie|indexedDB/i);
  add("runs code from strings", /\beval\s*\(|new\s+Function\s*\(/);
  add("rewrites the page", /document\.write\s*\(|innerHTML\s*=/);
  add("decodes base64", /\batob\s*\(|\bbtoa\s*\(/);
  add("mentions credentials", /password|passwd|passphrase|secret|api[_-]?key|bearer\s/i);
  add("changes the save", /localStorage\.setItem|indexedDB|\.save\s*\(|writeFile/i);
  return signals;
}

/* Uploaded .js has to actually be text. Encoded archives, minified binaries
 * and byte-order-marked blobs are rejected here, before they are stored. */
export async function readTextLimited(file, maxBytes) {
  if (file.size > maxBytes) {
    return { error: "That file is " + Math.ceil(file.size / 1024) + " KB. The limit is " + Math.ceil(maxBytes / 1024) + " KB." };
  }
  const buf = await file.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { error: "That file is over the " + Math.ceil(maxBytes / 1024) + " KB limit." };
  }
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return { error: "That file is not UTF-8 text. A mod has to be a plain .js file." };
  }
  if (text.includes("\u0000")) return { error: "That file looks like a binary, not JavaScript." };
  const sample = text.slice(0, 8192);
  let ctrl = 0;
  for (const ch of sample) {
    const c = ch.charCodeAt(0);
    if (c < 9 || (c > 13 && c < 32)) ctrl++;
  }
  if (sample.length && ctrl / sample.length > 0.05) {
    return { error: "That file looks like a binary, not JavaScript." };
  }
  return { text, bytes: buf.byteLength, raw: new Uint8Array(buf) };
}

export async function readImageLimited(file, maxBytes) {
  if (file.size > maxBytes) {
    return { error: "That icon is " + Math.ceil(file.size / 1024) + " KB. The limit is " + Math.ceil(maxBytes / 1024) + " KB." };
  }
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!ICON_RE.test("x." + ext)) {
    return { error: "Icons have to be a .png, .jpg, .webp or .gif image. SVG is not accepted." };
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const types = {
    png: [0x89, 0x50, 0x4e, 0x47],
    jpg: [0xff, 0xd8, 0xff],
    jpeg: [0xff, 0xd8, 0xff],
    webp: null,
    gif: [0x47, 0x49, 0x46, 0x38],
  };
  const want = types[ext];
  if (want && (bytes.length < want.length || !want.every((b, i) => bytes[i] === b))) {
    return { error: "That file is not really a " + ext + " image." };
  }
  if (ext === "webp" && !(String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP")) {
    return { error: "That file is not really a WebP image." };
  }
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/gif";
  return { bytes, ext, mime };
}

/* ---------------------------------------------------------------- storage */
/* R2 is the nicer home, but it asks for a card on file even on the free tier.
 * KV rides on the Workers free plan with no card, so mods and the index live
 * there instead. Bind either one; R2 wins when both are present. Both are used
 * through the same three calls, so nothing above this line has to care.
 *
 * KV is eventually consistent: a write can take up to a minute to show up in
 * another request. For a human-moderated workshop that is irrelevant, but it
 * is why the index is cached for seconds, not forever. */
function r2like(kv) {
  const toBytes = (v) =>
    typeof v === "string" ? new TextEncoder().encode(v)
      : v instanceof ArrayBuffer ? new Uint8Array(v)
        : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return {
    async put(key, value) { await kv.put(key, toBytes(value)); },
    async get(key, type) {
      const v = await kv.get(key, "arrayBuffer");
      if (v == null) return null;
      // chunk readers ask for raw bytes; everything else uses .text()
      if (type === "arrayBuffer") return v;
      return { body: v, httpMetadata: {}, async text() { return new TextDecoder().decode(v); } };
    },
    async delete(key) { await kv.delete(key); },
    async head(key) { return (await kv.get(key, "arrayBuffer")) == null ? null : { key }; },
  };
}

export function store(env) {
  if (env.MODS_BUCKET) return env.MODS_BUCKET;
  if (env.MOD_STORE) return r2like(env.MOD_STORE);
  return {
    async get() { throw new Error("No storage is bound yet: add an R2 bucket (MODS_BUCKET) or a KV namespace (MOD_STORE) in the Pages project settings."); },
    async put() { throw new Error("No storage is bound yet: add an R2 bucket (MODS_BUCKET) or a KV namespace (MOD_STORE) in the Pages project settings."); },
    async delete() {},
    async head() { return null; },
  };
}

/* -------------------------------------------------------------- index store */

/* meta.workshopVersion is what the in-game panels compare against, so they
 * can tell the player a newer workshop is available the next time they load. */
export const WORKSHOP_VERSION = 17;

/* Older entries can hold a bare number (2) or no version at all. Normalizing
 * on read fixes what every consumer sees, and the next index write persists
 * it. Unknown objects are passed through untouched. */
function normalizeMod(mod) {
  if (!mod || typeof mod !== "object") return mod;
  const v = validateVersion(mod.version);
  return v.ok ? { ...mod, version: v.version } : mod;
}

export async function readIndex(env) {
  const obj = await store(env).get("index.json");
  if (!obj) return { version: 1, meta: { workshopVersion: WORKSHOP_VERSION, updatedAt: "" }, mods: [] };
  try {
    const data = JSON.parse(await obj.text());
    if (!data || !Array.isArray(data.mods)) return { version: 1, meta: { workshopVersion: WORKSHOP_VERSION, updatedAt: "" }, mods: [] };
    const meta = data.meta && typeof data.meta === "object" ? data.meta : {};
    // The version comes from code, never from the stored index. Otherwise a
    // deploy that only updates the panel leaves the old number in KV and
    // nobody is ever told there is a newer workshop.
    return {
      version: 1,
      meta: { workshopVersion: WORKSHOP_VERSION, updatedAt: String(meta.updatedAt || "") },
      mods: data.mods.map(normalizeMod),
    };
  } catch {
    return { version: 1, meta: { workshopVersion: WORKSHOP_VERSION, updatedAt: "" }, mods: [] };
  }
}

export async function writeIndex(env, index) {
  const meta = { workshopVersion: WORKSHOP_VERSION, updatedAt: new Date().toISOString() };
  const body = JSON.stringify({ version: 1, meta, mods: index.mods }, null, 2) + "\n";
  await store(env).put("index.json", body);
}

export async function readPending(env) {
  const obj = await store(env).get("pending.json");
  if (!obj) return { version: 1, pending: [] };
  try {
    const data = JSON.parse(await obj.text());
    if (!data || !Array.isArray(data.pending)) return { version: 1, pending: [] };
    return { version: 1, pending: data.pending };
  } catch {
    return { version: 1, pending: [] };
  }
}

export async function writePending(env, pending) {
  const body = JSON.stringify({ version: 1, pending }, null, 2) + "\n";
  await store(env).put("pending.json", body);
}

/* ------------------------------------------------------- creator tokens */
/* A token is shown to the creator once and never stored in plaintext. The
 * digest lives in a private KV object that no read route exposes, and it is
 * checked again on every update submission. Moderation still approves the
 * content, so a stolen token cannot publish anything on its own. */
const OWNERS_KEY = "creators.json";

export function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyToken(plain, hash) {
  if (!plain || !hash) return false;
  const given = await sha256Hex(new TextEncoder().encode(cleanText(plain, 400)));
  return digestsEqual(given, hash);
}

export async function readOwners(env) {
  const obj = await store(env).get(OWNERS_KEY);
  if (!obj) return { version: 1, owners: {} };
  try {
    const data = JSON.parse(await obj.text());
    return data && data.owners && typeof data.owners === "object" ? { version: 1, owners: data.owners } : { version: 1, owners: {} };
  } catch {
    return { version: 1, owners: {} };
  }
}

export async function writeOwners(env, owners) {
  await store(env).put(OWNERS_KEY, JSON.stringify({ version: 1, owners }, null, 2));
}

export function baseUrl(request, env) {
  const b = cleanText(env.PUBLIC_BASE, 200).replace(/\/+$/, "");
  if (b.startsWith("https://")) return b;
  return new URL(request.url).origin;
}

/* --------------------------------------------------------------- moderation */

export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function digestsEqual(a, b) {
  const [x, y] = await Promise.all([
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(a)),
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(b)),
  ]);
  const ax = new Uint8Array(x);
  const ay = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ax.length; i++) diff |= ax[i] ^ ay[i];
  return diff === 0;
}

/* The moderator token is the only key that can publish. It never leaves the
 * backend: it is set as a Worker secret and only ever compared here. */
export async function requireModerator(request, env) {
  const token = cleanText(env.MOD_TOKEN, 400);
  if (!token) {
    return { status: 503, error: "No moderator token is configured for this workshop yet." };
  }
  const header = request.headers.get("authorization") || "";
  const given = header.replace(/^Bearer\s+/i, "").trim();
  if (!given || !(await digestsEqual(given, token))) {
    return { status: 401, error: "That moderator token is not accepted." };
  }
  return null;
}

/* Best-effort burst protection per isolate. A real limiter wants KV or a
 * Durable Object; see the README. */
const hits = new Map();
export function burstLimited(request, perMinute) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now > rec.reset) {
    // keep the map from growing forever inside a warm isolate
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { reset: now + 60000, n: 1 });
    return false;
  }
  rec.n++;
  return rec.n > perMinute;
}

/* Uploads are only accepted from the workshop's own origin, so the form
 * cannot be driven from some other page. */
export function originAllowed(request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = new URL(request.url).host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export { CATEGORIES, GAMES, FILE_RE, ICON_RE };