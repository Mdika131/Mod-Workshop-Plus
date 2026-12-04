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
  deleteValueChunks,
  requireModerator,
  baseUrl,
} from "../_shared.js";
import { publishPending } from "../_publish.js";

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
    const result = await publishPending(env, id, base);
    if (result.error) return fail(result.status, result.error);
    const built = result.entry;
    return ok({
      message: built.name + (built.approval === "auto" ? " was published by the automatic check."
        : (result.kind === "update" ? " " + built.version + " is published." : " is published.")),
      file: built.file,
      version: built.version,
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