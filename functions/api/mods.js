/* GET/HEAD /api/mods — the public index the in-game panel reads.
 *
 * The version shows here, because the game displays it. The changelog does
 * not: only the web reads /api/mods-web for that.
 */
import { readIndex, withCors } from "../_shared.js";

const HEADERS = new Headers({
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=30, stale-while-revalidate=300",
});

/* Web-only fields. The game has no use for them and they only make the index
 * bigger to fetch on every game start. */
const WEB_ONLY = ["changelog", "kind", "previousVersion", "previousSha", "reviewedBy", "reviewNote"];

export async function onRequest(context) {
  const index = await readIndex(context.env);
  const mods = (index.mods || []).map((m) => {
    const out = { ...m };
    for (const k of WEB_ONLY) delete out[k];
    return out;
  });
  const body = JSON.stringify({ version: index.version, meta: index.meta, mods }, null, 2) + "\n";
  if (context.request.method === "HEAD") {
    return new Response(null, { status: 200, headers: HEADERS });
  }
  return withCors(new Response(body, { status: 200, headers: HEADERS }));
}