/* GET/HEAD /icons/<slug>.<ext> — approved icons.
 * Only raster formats are ever accepted (see _shared.readImageLimited):
 * SVG is rejected at upload because an SVG can carry script and this origin
 * also serves the workshop pages themselves.
 */
import { withCors, store, ICON_RE } from "../_shared.js";

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export async function onRequest(context) {
  const name = context.params.name || "";
  if (!ICON_RE.test(name)) {
    return new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } });
  }
  const obj = await store(context.env).get("icons/" + name);
  if (!obj) {
    return withCors(new Response("Not found.", { status: 404, headers: { "content-type": "text/plain" } }));
  }
  const ext = name.split(".").pop().toLowerCase();
  const headers = new Headers({
    "content-type": MIME[ext] || "application/octet-stream",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=600",
    "x-content-type-options": "nosniff",
  });
  if (context.request.method === "HEAD") {
    return withCors(new Response(null, { status: 200, headers }));
  }
  return withCors(new Response(obj.body, { status: 200, headers }));
}