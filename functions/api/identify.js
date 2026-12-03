/* POST /api/identify — tell a creator which mod their token belongs to.
 * Avoids making them pick from a long list on the update form. The token is
 * the only input; without it nothing is revealed.
 */
import { ok, fail, cleanText, readOwners, readIndex, verifyToken, originAllowed, burstLimited } from "../_shared.js";

export async function onRequestPost(context) {
  const { request, env } = context;
  if (!originAllowed(request)) return fail(403, "Only the workshop site can look up tokens.");
  if (burstLimited(request, 10)) return fail(429, "Too many attempts. Wait a minute and try again.");

  let body;
  try {
    body = await request.json();
  } catch {
    return fail(400, "Send the token as JSON.");
  }
  const token = cleanText(body.token, 200);
  if (!token) return fail(400, "Enter your update token first.");

  const owners = await readOwners(env);
  const index = await readIndex(env);
  for (const id of Object.keys(owners.owners)) {
    if (!(await verifyToken(token, owners.owners[id].tokenHash))) continue;
    const mod = index.mods.find((m) => m.id === id);
    const version = mod && mod.version ? String(mod.version) : "v1.0.0";
    return ok({
      id,
      name: mod ? mod.name : id,
      version,
      game: mod ? mod.game : "",
      message: "Token belongs to " + (mod ? mod.name : id) + " " + version + ".",
    });
  }
  return fail(404, "No mod matches that token. Check the token you saved when you uploaded the mod.");
}
