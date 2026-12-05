/* GET /api/export — moderator-only backup of everything in KV.
 * A restore is manual, but having the bytes beats discovering there are none.
 */
import { ok, fail, requireModerator, readIndex, readPending, readOwners } from "../_shared.js";

export async function onRequestGet(context) {
  const denied = await requireModerator(context.request, context.env);
  if (denied) return fail(denied.status, denied.error);

  const [index, pending, owners] = await Promise.all([
    readIndex(context.env),
    readPending(context.env),
    readOwners(context.env),
  ]);
  return ok({
    exportedAt: new Date().toISOString(),
    index,
    pending,
    owners,
  });
}
