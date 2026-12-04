/* GET/HEAD /mods/<slug>.js — approved mod files.
 * Served straight from R2 with a JavaScript content type, which is what lets
 * the game's loader pull them as <script src> from another origin. GitHub raw
 * cannot serve these: it sends text/plain with nosniff and browsers refuse
 * to run it as a script.
 */
import { withCors, store, getValueChunks, FILE_RE } from "../_shared.js";

export async function onRequest(context) {
  const name = context.params.name || "";
  if (!FILE_RE.test(name)) {
    return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } });
  }
  const S = store(context.env);
  const meta = await S.get("mods/" + name + ".meta");
  if (!meta && !(await S.get("mods/" + name))) {
    return withCors(new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } }));
  }
  const headers = new Headers({
    "content-type": "application/javascript; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=600",
  });
  if (context.request.method === "HEAD") {
    return withCors(new Response(null, { status: 200, headers }));
  }
  const body = await getValueChunks(S, "mods/" + name).catch(() => null);
  if (!body || !body.byteLength) {
    return withCors(new Response("The file is incomplete.", { status: 500, headers: { "content-type": "text/plain" } }));
  }
  return withCors(new Response(body, { status: 200, headers }));
}