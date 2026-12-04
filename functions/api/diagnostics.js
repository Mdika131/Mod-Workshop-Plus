/* GET /api/diagnostics — the last stage each heavy request reached.
 *
 * A request killed for CPU or memory cannot write an error, so upload and
 * publish record progress as they go. The last record says how far it got.
 * Nothing private is stored: sizes, stage names and our own messages only.
 */
import { ok, readDiag } from "../_shared.js";

export async function onRequestGet(context) {
  const [upload, publish] = await Promise.all([
    readDiag(context.env, "upload"),
    readDiag(context.env, "publish"),
  ]);
  return ok({ upload, publish });
}
