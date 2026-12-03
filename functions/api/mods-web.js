/* GET/HEAD /api/mods-web — the full index with version/changelog for the web UI.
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