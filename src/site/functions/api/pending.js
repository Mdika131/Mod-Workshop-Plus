/* GET /api/pending — the review queue. Moderator token required.
 */
import { ok, fail, readPending, requireModerator } from "../_shared.js";

export async function onRequestGet(context) {
  const denied = await requireModerator(context.request, context.env);
  if (denied) return fail(denied.status, denied.error);
  const pending = await readPending(context.env);
  return ok({ pending: pending.pending });
}