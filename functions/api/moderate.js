/* POST /api/moderate â€” the only thing that can publish.
 *
 *   { action: "approve", id }  copy pending/<id>.js to mods/<id>.js and add
 *                              the index entry, all validated again here
 *   { action: "reject",  id }  drop the submission and its files
 *   { action: "remove",  id }  pull a published mod out of the index, delete
 *                              its file and icon
 *
 * Moderator token required. Approving always re-runs the same checks the
 * upload path ran, so the index cannot come to hold something that executes
 * by itself (a javascript: URL in "file" would do exactly that once a player
 * clicks it on the browse page).
 */
import {
  ok,
  fail,
  cleanText,
  readIndex,
  writeIndex,
  readPending,
  writePending,
  readOwners,
  writeOwners,
  store,
  putValueChunks,
  getValueChunks,
  deleteValueChunks,
  asBytes,
  sha256Hex,
  validateVersion,
  requireModerator,
  baseUrl,
  slugify,
  CATEGORIES,
  GAMES,
  entryUrlOk,
} from "../_shared.js";

/* One entry shape, stored whole. Version is shown in game and on the web.
 * The changelog is stored too and stripped by /api/mods before it reaches the
 * game, so only the web routes ever hand it out. */
function buildEntry(entry, base, hash) {
  return {
    id: entry.id,
    name: cleanText(entry.name, 80),
    author: cleanText(entry.author, 60),
    description: cleanText(entry.description, 2000),
    category: CATEGORIES.includes(entry.category) ? entry.category : "other",
    game: GAMES.includes(entry.game) ? entry.game : "nabloolife-classic",
    version: (() => { const v = validateVersion(entry.version); return v.ok ? v.version : "v1.0.0"; })(),
    changelog: Array.isArray(entry.changelog) ? entry.changelog : [],
    file: base + "/mods/" + entry.id + ".js",
    sha256: hash,
    size: Number(entry.size) || 0,
    updated: new Date().toISOString().slice(0, 10),
    ...(entry.iconKey ? { icon: base + "/icons/" + entry.id + "." + entry.iconKey.split(".").pop() } : {}),
  };
}

function entryIsSafe(e) {
  if (!/^[a-z0-9][a-z0-9-]{1,58}$/.test(e.id)) return false;
  if (!e.name || !e.author || !e.description) return false;
  if (!/^[a-f0-9]{64}$/.test(e.sha256)) return false;
  if (!/^v\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?$/.test(String(e.version || ""))) return false;
  if (e.changelog && !Array.isArray(e.changelog)) return false;
  return entryUrlOk(e.file) && (!e.icon || entryUrlOk(e.icon));
}

export async function onRequestPost(context) {
  const { request, env } = context;

  const denied = await requireModerator(request, env);
  if (denied) return fail(denied.status, denied.error);

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Send JSON with an action and an id.");
  }
  const action = cleanText(body.action, 20);
  const id = cleanText(body.id, 80);
  if (!["approve", "reject", "remove"].includes(action)) return fail(400, "Unknown action.");
  if (!/^[a-z0-9][a-z0-9-]{1,58}$/.test(id)) return fail(400, "Bad id.");

  const S = store(env);
  const index = await readIndex(env);
  const pending = await readPending(env);
  const base = baseUrl(request, env);

  if (action === "approve") {
    const i = pending.pending.findIndex((p) => p.id === id);
    if (i === -1) return fail(404, "Nothing waiting for review with that id.");
    const entry = pending.pending[i];

    // validate first: nothing may be written until the entry is known to be
    // publishable, or a refusal could still leave a file served from /mods/
    const built = buildEntry(entry, base, entry.sha256);
    if (entry.kind === "update") {
      // a mod removed while its update waited cannot be resurrected by approval
      const prev = index.mods.find((m) => m.id === entry.id);
      if (!prev) return fail(409, "That mod was removed while this update was waiting. Reject it.");
      // The id is fixed, but the creator may have changed the display name.
      // Keep that; only author and game stay locked to the published entry.
      built.author = prev.author;
      built.game = prev.game;
      // version/changelog are web-only, not written to game index
    }
    const fileObj = await S.get(entry.fileKey + ".meta")
      ? await getValueChunks(S, entry.fileKey)
      : await S.get(entry.fileKey);
    const bytes = asBytes(fileObj);
    if (!bytes) return fail(409, "The uploaded file is missing from storage. Reject this one.");
    // An older submission may have a hash upload never recorded. Recompute it
    // from the stored file so it can still be approved.
    if (!/^[a-f0-9]{64}$/.test(String(built.sha256 || ""))) {
      built.sha256 = await sha256Hex(bytes);
    }
    if (!entryIsSafe(built)) return fail(409, "That entry failed validation and will not be published.");

    await putValueChunks(S, "mods/" + entry.id + ".js", bytes);
    if (entry.iconKey) {
      const iconObj = await S.get(entry.iconKey);
      if (iconObj) {
        await S.put("icons/" + entry.id + "." + entry.iconKey.split(".").pop(), iconObj.body, {
          httpMetadata: iconObj.httpMetadata,
        });
      }
    }

    index.mods = index.mods.filter((m) => m.id !== entry.id);
    index.mods.push(built);
    await writeIndex(env, index);

    // an approved new mod establishes its owner; updates keep the same one
    if (entry.kind !== "update" && entry.tokenHash) {
      const owners = await readOwners(env);
      owners.owners[entry.id] = { tokenHash: entry.tokenHash, createdAt: new Date().toISOString() };
      await writeOwners(env, owners.owners);
    }

    pending.pending.splice(i, 1);
    await writePending(env, pending.pending);

    await deleteValueChunks(S, entry.fileKey);
    if (entry.iconKey) await S.delete(entry.iconKey).catch(() => {});

    return ok({
      message: built.name + (entry.kind === "update" ? " " + built.version + " is published." : " is published."),
      file: built.file,
      version: entry.version,
    });
  }

  if (action === "reject") {
    const i = pending.pending.findIndex((p) => p.id === id);
    if (i === -1) return fail(404, "Nothing waiting for review with that id.");
    const entry = pending.pending[i];
    pending.pending.splice(i, 1);
    await writePending(env, pending.pending);
    await deleteValueChunks(S, entry.fileKey);
    if (entry.iconKey) await S.delete(entry.iconKey).catch(() => {});
    return ok({ message: "Rejected " + entry.name + "." });
  }

  const i = index.mods.findIndex((m) => m.id === id);
  if (i === -1) return fail(404, "That mod is not in the index.");
  const entry = index.mods[i];
  index.mods.splice(i, 1);
  await writeIndex(env, index);
  const owners = await readOwners(env);
  if (owners.owners[id]) {
    delete owners.owners[id];
    await writeOwners(env, owners.owners);
  }
  const fileName = String(entry.file || "").split("/").pop();
  if (/^[a-z0-9][a-z0-9-]{1,58}\.js$/i.test(fileName)) {
    await deleteValueChunks(S, "mods/" + fileName);
  }
  if (entry.icon) {
    const iconName = String(entry.icon).split("/").pop();
    if (/^[a-z0-9][a-z0-9-]{1,58}\.(png|jpe?g|webp|gif)$/i.test(iconName)) {
      await S.delete("icons/" + iconName).catch(() => {});
    }
  }
  return ok({ message: "Removed " + (entry.name || id) + " from the workshop." });
}