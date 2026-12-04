/* GET /api/pending-file?id=<slug>.js â€” lets a reviewer read a submission
 * before approving it. Moderator token required. Served as text so it
 * renders in a browser tab instead of executing.
 */
import { fail, cleanText, readPending, requireModerator, store, getValueChunks, asBytes } from "../_shared.js";

export async function onRequestGet(context) {
  const denied = await requireModerator(context.request, context.env);
  if (denied) return fail(denied.status, denied.error);

  const id = cleanText(new URL(context.request.url).searchParams.get("id"), 80);
  if (!/^[a-z0-9][a-z0-9-]{1,58}\.js$/i.test(id)) return fail(400, "Bad id.");

  const pending = await readPending(context.env);
  // the queue is keyed by the mod id without the extension
  const entry = pending.pending.find((p) => p.id === id.replace(/\.js$/i, ""));
  if (!entry) return fail(404, "Nothing waiting for review with that id.");

  const S = store(context.env);
  const hasMeta = !!(await S.get(entry.fileKey + ".meta"));
  const obj = hasMeta ? await getValueChunks(S, entry.fileKey) : await S.get(entry.fileKey);
  if (!obj) return fail(404, "The uploaded file is missing from storage.");

  return new Response(new TextDecoder().decode(asBytes(obj)), {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "content-disposition": 'inline; filename="' + id + '.txt"',
      "cache-control": "no-store",
    },
  });
}