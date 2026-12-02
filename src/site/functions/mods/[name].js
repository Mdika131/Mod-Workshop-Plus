/* GET/HEAD /mods/<slug>.js — approved mod files.
 * Served straight from R2 with a JavaScript content type, which is what lets
 * the game's loader pull them as <script src> from another origin. GitHub raw
 * cannot serve these: it sends text/plain with nosniff and browsers refuse
 * to run it as a script.
 */
import { withCors, store, FILE_RE } from "../_shared.js";

export async function onRequest(context) {
  const name = context.params.name || "";
  if (!FILE_RE.test(name)) {
    return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } });
  }
  const obj = await store(context.env).get("mods/" + name);
  if (!obj) {
    return withCors(new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } }));
  }
  const headers = new Headers({
    "content-type": obj.httpMetadata && obj.httpMetadata.contentType ? obj.httpMetadata.contentType : "application/javascript; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=600",
  });
  if (context.request.method === "HEAD") {
    return withCors(new Response(null, { status: 200, headers }));
  }
  return withCors(new Response(obj.body, { status: 200, headers }));
}