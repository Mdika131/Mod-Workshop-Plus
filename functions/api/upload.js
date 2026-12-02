/* POST /api/upload — a creator sends a .js from their device.
 *
 * The file is stored unapproved, under pending/, with a pending.json entry
 * carrying what the moderator needs (size, sha256, scan signals). Nothing
 * here is public: only POST /api/moderate with the moderator token moves a
 * submission into the index that the game and the browse page read.
 */
import {
  ok,
  fail,
  limits,
  iconLimits,
  validateDraft,
  readTextLimited,
  readImageLimited,
  scanCode,
  slugify,
  cleanText,
  readIndex,
  readPending,
  writePending,
  store,
  sha256Hex,
  baseUrl,
  originAllowed,
  burstLimited,
  withCors,
  FILE_RE,
  ICON_RE,
} from "../_shared.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!originAllowed(request)) return fail(403, "Uploads have to be sent from the workshop site itself.");
  if (burstLimited(request, 6)) return fail(429, "Too many uploads in a row. Wait a minute and try again.");

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "The upload could not be read. Send it as a normal form.");
  }

  const name = cleanText(form.get("name"), 80);
  const author = cleanText(form.get("author"), 60);
  const description = cleanText(form.get("description"), 2000);
  const category = cleanText(form.get("category"), 24).toLowerCase();
  const game = cleanText(form.get("game"), 40).toLowerCase();
  const file = form.get("file");
  const icon = form.get("icon");

  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) {
    return fail(400, "Pick a .js file from your device first.");
  }
  if (!FILE_RE.test(slugify(name) + ".js") && !FILE_RE.test(name + ".js")) {
    return fail(400, "The mod name has to produce a plain file name, like yearly-tax-event.js.");
  }

  const check = validateDraft({ name, author, description, category, game }, env);
  if (!check.ok) return fail(400, check.errors.join(" "));
  const { id } = check.draft;

  const code = await readTextLimited(file, limits(env));
  if (code.error) return fail(400, code.error);
  if (code.bytes < 8) return fail(400, "That .js file is empty.");

  let iconInfo = null;
  if (icon && typeof icon === "object" && "arrayBuffer" in icon && icon.size) {
    iconInfo = await readImageLimited(icon, iconLimits(env));
    if (iconInfo.error) return fail(400, iconInfo.error);
  }

  const index = await readIndex(env);
  const pending = await readPending(env);
  if (index.mods.some((m) => m.id === id)) {
    return fail(409, 'A mod called "' + id + '" is already published. Pick a different name.');
  }
  if (pending.pending.some((p) => p.id === id)) {
    return fail(409, 'A mod called "' + id + '" is already waiting for review. Pick a different name.');
  }

  const hash = await sha256Hex(new TextEncoder().encode(code.text));
  const S = store(env);
  const fileKey = "pending/" + id + ".js";
  await S.put(fileKey, code.text);

  let iconKey = null;
  if (iconInfo) {
    iconKey = "pending/icons/" + id + "." + iconInfo.ext;
    await S.put(iconKey, iconInfo.bytes);
  }

  const entry = {
    id,
    name: check.draft.name,
    author: check.draft.author,
    description: check.draft.description,
    category: check.draft.category,
    game: check.draft.game,
    fileKey,
    iconKey,
    sha256: hash,
    size: code.bytes,
    signals: scanCode(code.text),
    uploadedAt: new Date().toISOString(),
  };
  pending.pending.push(entry);
  await writePending(env, pending.pending);

  const base = baseUrl(request, env);
  return ok({
    id,
    message:
      "Uploaded. It is waiting for review and is not public yet. Once a moderator approves it, " +
      "players install it from " + base + "/mods/" + id + ".js",
    file: base + "/mods/" + id + ".js",
    sha256: hash,
    review: "pending",
  });
}

export async function onRequestOptions() {
  return withCors(new Response(null, { status: 204 }));
}