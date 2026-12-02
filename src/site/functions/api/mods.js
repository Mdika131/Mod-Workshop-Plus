/* GET/HEAD /api/mods — the public index the browse page and the in-game panel read.
 * Approved entries only, served from R2, CORS-open so any client can read it.
 */
import { readIndex, withCors } from "../_shared.js";

const HEADERS = new Headers({
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=30, stale-while-revalidate=300",
});

export async function onRequest(context) {
  const index = await readIndex(context.env);
  const body = JSON.stringify(index, null, 2) + "\n";
  if (context.request.method === "HEAD") {
    return new Response(null, { status: 200, headers: HEADERS });
  }
  return withCors(new Response(body, { status: 200, headers: HEADERS }));
}