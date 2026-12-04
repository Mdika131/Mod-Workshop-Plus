/* POST /api/ai-check — moderator only, nothing is published by itself.
 *
 *   { code, name?, game? }  run the automatic check on pasted code
 *   { id }                  re-run it on a waiting upload; publish if it passes
 *
 * The pasted form exists so a false positive can be diagnosed without
 * creating another submission.
 */
import {
  ok,
  fail,
  cleanText,
  readPending,
  writePending,
  store,
  getValueChunks,
  asBytes,
  scanCode,
  requireModerator,
  baseUrl,
} from "../_shared.js";
import { reviewUpload } from "../_ai.js";
import { publishPending } from "../_publish.js";

const MAX_PASTED = 2 * 1024 * 1024;

export async function onRequestPost(context) {
  const { request, env } = context;

  const denied = await requireModerator(request, env);
  if (denied) return fail(denied.status, denied.error);

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Send JSON with code or an id.");
  }

  /* Re-check a submission that is already waiting. */
  if (body.id) {
    const id = cleanText(body.id, 80);
    if (!/^[a-z0-9][a-z0-9-]{1,58}$/.test(id)) return fail(400, "Bad id.");

    const pending = await readPending(env);
    const entry = pending.pending.find((p) => p.id === id);
    if (!entry) return fail(404, "Nothing waiting for review with that id.");

    const S = store(env);
    const obj = await S.get(entry.fileKey + ".meta")
      ? await getValueChunks(S, entry.fileKey)
      : await S.get(entry.fileKey);
    const bytes = asBytes(obj);
    if (!bytes) return fail(409, "The uploaded file is missing from storage.");

    // only a sample is needed; a 100 MB file must not be decoded whole
    const sample = bytes.byteLength > 2 * 1024 * 1024 ? bytes.slice(0, 2 * 1024 * 1024) : bytes;
    const code = new TextDecoder().decode(sample);
    const report = await reviewUpload(env, { entry, code, signals: entry.signals || scanCode(code) });

    // write the new report to a freshly read queue, never a stale copy
    const fresh = await readPending(env);
    const at = fresh.pending.findIndex((p) => p.id === id);
    if (at !== -1) {
      fresh.pending[at].ai = report;
      await writePending(env, fresh.pending);
    }

    if (report.decision === "publish") {
      const result = await publishPending(env, id, baseUrl(request, env), { auto: true });
      if (!result.error) {
        return ok({
          published: true,
          report,
          message: result.entry.name + " passed and is published.",
        });
      }
      return ok({
        published: false,
        report,
        message: "It passed the check, but publishing failed: " + result.error,
      });
    }
    return ok({ published: false, report, message: "Still held: " + report.verdict + "." });
  }

  /* Check pasted code without storing anything. */
  const code = typeof body.code === "string" ? body.code : "";
  if (!code.trim()) return fail(400, "Paste some code first.");
  if (code.length > MAX_PASTED) return fail(413, "That is too much code to check (2 MB max).");

  const entry = {
    name: cleanText(body.name, 80) || "Pasted test",
    author: "test",
    description: cleanText(body.description, 2000) || "Pasted by the moderator for a check.",
    category: "other",
    game: cleanText(body.game, 40) || "nabloolife-overhaul",
    size: code.length,
  };
  const report = await reviewUpload(env, { entry, code, signals: scanCode(code) });
  return ok({ published: false, report });
}
