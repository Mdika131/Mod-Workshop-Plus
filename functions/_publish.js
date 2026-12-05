/* The one place that turns a pending entry into a published mod.
 *
 * Both the moderator button and the automatic reviewer call this, so an
 * auto-approval goes through exactly the same validation, file copy, index
 * write and ownership steps as a human approval.
 */
import {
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
  copyValueChunks,
  recordDiag,
  asBytes,
  sha256Hex,
  validateVersion,
  CATEGORIES,
  GAMES,
  entryUrlOk,
} from "./_shared.js";

/* One entry shape, stored whole. The changelog is stripped by /api/mods
 * before it reaches the game. */
function buildEntry(entry, base, hash, auto) {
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
    approvedAt: new Date().toISOString(),
    approvedBy: auto ? "auto" : "moderator",
    ...(entry.iconKey ? { icon: base + "/icons/" + entry.id + "." + entry.iconKey.split(".").pop() } : {}),
    ...(auto ? { approval: "auto" } : {}),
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

/* Returns { entry } on success, or { status, error } without writing
 * anything. Nothing is written until the entry and the file are confirmed. */
export async function publishPending(env, id, base, opts = {}) {
  const S = store(env);
  const index = await readIndex(env);
  const pending = await readPending(env);
  const i = pending.pending.findIndex((p) => p.id === id);
  if (i === -1) return { status: 404, error: "Nothing waiting for review with that id." };
  const entry = pending.pending[i];

  const built = buildEntry(entry, base, entry.sha256, !!opts.auto);
  let previous = null;
  if (entry.kind === "update") {
    // a mod removed while its update waited cannot be resurrected by approval
    previous = index.mods.find((m) => m.id === entry.id);
    if (!previous) return { status: 409, error: "That mod was removed while this update was waiting. Reject it." };
    // The display name and category may change, but author, game and icon
    // belong to the published entry unless the creator sent a new icon.
    built.author = previous.author;
    built.game = previous.game;
    if (!entry.iconKey && previous.icon) built.icon = previous.icon;
  }

  const fileHasChunks = !!(await S.get(entry.fileKey + ".meta"));
  const needHash = !/^[a-f0-9]{64}$/.test(String(built.sha256 || ""));
  let bytes = null;
  if (!fileHasChunks || needHash) {
    const fileObj = fileHasChunks ? await getValueChunks(S, entry.fileKey) : await S.get(entry.fileKey);
    bytes = asBytes(fileObj);
    if (!bytes) {
      await recordDiag(env, "publish", { id, stage: "error", message: "file missing" });
      return { status: 409, error: "The uploaded file is missing from storage. Reject this one." };
    }
    if (needHash) built.sha256 = await sha256Hex(bytes);
  }
  if (!entryIsSafe(built)) {
    await recordDiag(env, "publish", { id, stage: "invalid", size: Number(entry.size) || 0 });
    return { status: 409, error: "That entry failed validation and will not be published." };
  }

  await recordDiag(env, "publish", { id, stage: "copying", size: Number(entry.size) || 0, chunked: fileHasChunks });
  try {
    if (fileHasChunks) {
      // copy part by part: never assemble a 40 MB file just to write it again
      const copied = await copyValueChunks(S, entry.fileKey, "mods/" + entry.id + ".js");
      if (!copied) throw new Error("the pending file has no parts");
    } else {
      await putValueChunks(S, "mods/" + entry.id + ".js", bytes);
    }
  } catch (e) {
    await recordDiag(env, "publish", { id, stage: "error", message: String((e && e.message) || e).slice(0, 200) });
    return { status: 500, error: "Publishing failed while copying the file. Try again; if it keeps failing, reject and re-upload." };
  }
  await recordDiag(env, "publish", { id, stage: "copied", size: Number(entry.size) || 0 });
  if (entry.iconKey) {
    const iconObj = await S.get(entry.iconKey);
    if (iconObj) {
      await S.put("icons/" + entry.id + "." + entry.iconKey.split(".").pop(), iconObj.body, {
        httpMetadata: iconObj.httpMetadata,
      });
      // replacing an icon leaves the old file behind unless it is removed
      if (previous && previous.icon) {
        const oldName = String(previous.icon).split("/").pop();
        const newName = entry.id + "." + entry.iconKey.split(".").pop();
        if (oldName !== newName && /^[a-z0-9][a-z0-9-]{1,58}\.(png|jpe?g|webp|gif)$/i.test(oldName)) {
          await S.delete("icons/" + oldName).catch(() => {});
        }
      }
    }
  }

  index.mods = index.mods.filter((m) => m.id !== entry.id);
  index.mods.push(built);
  await writeIndex(env, index);

  // a new mod establishes its owner; updates keep the same one
  if (entry.kind !== "update" && entry.tokenHash) {
    const owners = await readOwners(env);
    owners.owners[entry.id] = { tokenHash: entry.tokenHash, createdAt: new Date().toISOString() };
    await writeOwners(env, owners.owners);
  }

  pending.pending.splice(i, 1);
  await writePending(env, pending.pending);

  await deleteValueChunks(S, entry.fileKey);
  if (entry.iconKey) await S.delete(entry.iconKey).catch(() => {});
  await recordDiag(env, "publish", { id, stage: "done", size: Number(entry.size) || 0 });

  return { entry: built, kind: entry.kind };
}
