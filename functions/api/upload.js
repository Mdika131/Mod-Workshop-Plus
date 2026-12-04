/* POST /api/upload — a creator sends a .js from their device.
 *
 * New mods mint a one-time update token, stored here only as a digest. Updates
 * carry that token and the id of the published mod; the token is checked here
 * before the file is accepted, but a moderator still has to approve the new
 * code before anything changes for players.
 *
 * The file is stored unapproved under pending/, with a pending.json entry
 * carrying what the moderator needs (size, sha256, scan signals, and for
 * updates the previous version and hash). Nothing here is public.
 */
import {
  ok,
  fail,
  limits,
  iconLimits,
  validateDraft,
  validateVersion,
  validateChangelog,
  normalizeChangelogInput,
  mergeChangelog,
  compareVersion,
  bumpPatch,
  readTextLimited,
  readImageLimited,
  scanCode,
  cleanText,
  readIndex,
  readPending,
  writePending,
  readOwners,
  verifyToken,
  store,
  putValueChunks,
  sha256Hex,
  newToken,
  baseUrl,
  originAllowed,
  burstLimited,
  withCors,
  FILE_RE,
  ICON_RE,
  CATEGORIES,
  recordDiag,
} from "../_shared.js";
import { reviewUpload } from "../_ai.js";
import { publishPending } from "../_publish.js";

export async function onRequestPost(context) {
  const { request, env } = context;

  if (!originAllowed(request)) return fail(403, "Uploads have to be sent from the workshop site itself.");
  if (burstLimited(request, 6)) return fail(429, "Too many uploads in a row. Wait a minute and try again.");

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "The upload could not be read. Send it as a normal form.");
  }

  const index = await readIndex(env);
  const pending = await readPending(env);
  const owners = await readOwners(env);

  let updateId = cleanText(form.get("updateId"), 80).toLowerCase();
  const updateToken = cleanText(form.get("updateToken"), 200);

  /* The token alone identifies the mod, so there is nothing to pick from a
   * list. An explicit id is still accepted, but the token always decides. */
  if (!updateId && updateToken) {
    for (const id of Object.keys(owners.owners)) {
      if (await verifyToken(updateToken, owners.owners[id].tokenHash)) {
        updateId = id;
        break;
      }
    }
    if (!updateId) return fail(403, "No mod matches that token. Use the token from your original upload.");
  }

  const target = updateId ? index.mods.find((m) => m.id === updateId) : null;
  const isUpdate = !!target;

  if (updateId && !target) {
    return fail(404, "That mod is not in the workshop. Ask a moderator if it was removed.");
  }
  if (isUpdate) {
    const owner = owners.owners[updateId];
    if (!owner || !(await verifyToken(updateToken, owner.tokenHash))) {
      return fail(403, "That update token does not match this mod. The token comes from the original upload.");
    }
    if (pending.pending.some((p) => p.id === updateId)) {
      return fail(409, "An update to this mod is already waiting for review.");
    }
  }

  const file = form.get("file");
  const icon = form.get("icon");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file)) {
    return fail(400, "Pick a .js file from your device first.");
  }

  /* An update keeps the published author, game and category. The creator may
   * supply a new display name, but the id minted on first upload is always
   * kept: that is the file name, so changing it would break every installed
   * copy. Category is not sent by the update form at all. */
  const requestedName = isUpdate ? cleanText(form.get("displayName"), 80) : "";
  const name = isUpdate ? (requestedName || cleanText(target.name, 80)) : cleanText(form.get("name"), 80);
  const author = isUpdate ? cleanText(target.author, 60) : cleanText(form.get("author"), 60);
  const game = isUpdate ? cleanText(target.game, 40) : cleanText(form.get("game"), 40).toLowerCase();
  /* An update with no description typed keeps the published one, so the store
   * still shows what the mod does rather than a blank. */
  const descriptionInput = cleanText(form.get("description"), 2000);
  const description =
    isUpdate && descriptionInput.length < 10 ? cleanText(target.description, 2000) : descriptionInput;
  const category = isUpdate
    ? (() => {
      // explicit opt-in only; the old form field stays ignored so an update
      // cannot change the category by accident
      const asked = cleanText(form.get("updateCategory"), 24).toLowerCase();
      const current = cleanText(target.category, 24).toLowerCase();
      return asked || (CATEGORIES.includes(current) ? current : "other");
    })()
    : cleanText(form.get("category"), 24).toLowerCase();

  const versionInput = cleanText(form.get("version"), 32);
  // The changelog arrives as plain text: one change per line. The version it
  // belongs to is only known below, so the entry is composed after that.
  const changelogText = form.get("changelog");

  const check = validateDraft({ name, author, description, category, game }, env,
    isUpdate ? { keepId: updateId } : {});
  if (!check.ok) return fail(400, check.errors.join(" "));
  const id = check.draft.id;

  const authorized = cleanText(form.get("authorized"), 10) === "true";

  /* Stage trail. A request killed for CPU or memory never reaches a catch
   * block, so the last record written is the only clue. Read it at
   * /api/diagnostics. */
  const rid = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())).slice(0, 8);
  const started = Date.now();
  const KEEP = new Set(["parsed", "stored", "checked", "done", "error", "rejected"]);
  const mark = async (stage, extra) => {
    const rec = { rid, stage, ms: Date.now() - started, id, ...(extra || {}) };
    // console goes to the Pages Functions log; KV survives a killed request
    console.log("[upload]", JSON.stringify(rec));
    if (KEEP.has(stage)) await recordDiag(env, "upload", rec);
  };
  await mark("parsed", { fileBytes: Number(file.size) || 0, authorized, update: isUpdate });

  const code = await readTextLimited(file, limits(env, authorized));
  if (code.error) {
    await mark("rejected", { message: String(code.error).slice(0, 160) });
    return fail(400, code.error);
  }
  if (code.bytes < 8) return fail(400, "That .js file is empty.");
  await mark("read", { bytes: code.bytes });

  let iconInfo = null;
  if (icon && typeof icon === "object" && "arrayBuffer" in icon && icon.size) {
    iconInfo = await readImageLimited(icon, iconLimits(env, authorized));
    if (iconInfo.error) return fail(400, iconInfo.error);
  }

  if (!isUpdate && index.mods.some((m) => m.id === id)) {
    return fail(409, 'A mod called "' + id + '" is already published. Use "Update a mod" instead.');
  }
  if (pending.pending.some((p) => p.id === id)) {
    return fail(409, 'A mod called "' + id + '" is already waiting for review. Pick a different name.');
  }

  let codeBytes = code.raw;
  let hash;
  try {
    hash = await sha256Hex(codeBytes);
    await mark("hashed", { bytes: code.bytes });
    const S = store(env);
    const fileKey = "pending/" + id + ".js";
    await putValueChunks(S, fileKey, codeBytes);
    await mark("stored", { bytes: code.bytes });
  } catch (e) {
    await mark("error", { stage: "store", message: String((e && e.message) || e).slice(0, 200) });
    return fail(500, "The file could not be stored. Reference " + rid + ".");
  }
  codeBytes = null;
  const S = store(env);
  const fileKey = "pending/" + id + ".js";

  let iconKey = null;
  if (iconInfo) {
    iconKey = "pending/icons/" + id + "." + iconInfo.ext;
    await S.put(iconKey, iconInfo.bytes);
  }

  /* Version handling:
   * - New mod: use the version the creator entered, default v1.0.0
   * - Update: bump the patch of the published version, or take the creator's
   *   version when it is a valid one that is not older */
  let version = "v1.0.0";
  let changelog = [];
  const entered = validateVersion(versionInput);
  if (isUpdate) {
    const previous = target.version || "v1.0.0";
    version = entered.ok && compareVersion(entered.version, previous) > 0 ? entered.version : bumpPatch(previous);
    // Merge changelogs: the lines sent here become the entry for this version,
    // the older entries from the published mod are kept as they are
    const existingCl = Array.isArray(target.changelog) ? target.changelog : [];
    const newEntry = normalizeChangelogInput(changelogText, version);
    changelog = newEntry.ok && newEntry.changelog.length
      ? mergeChangelog(existingCl.filter((c) => c.version !== version), newEntry.changelog)
      : existingCl;
  } else {
    version = entered.ok ? entered.version : "v1.0.0";
    const newEntry = normalizeChangelogInput(changelogText, version);
    changelog = newEntry.ok ? newEntry.changelog : [];
  }

  const token = isUpdate ? null : newToken();
  const tokenHash = token ? await sha256Hex(new TextEncoder().encode(token)) : null;

  /* Scanning or asking the model about 40 MB costs more CPU and memory than
   * the free runtime allows, so large files get a sampled signal list and are
   * always left for a human. */
  const AI_MAX_BYTES = 2 * 1024 * 1024;
  const SCAN_SAMPLE = 200 * 1024;
  const tooBigForAi = code.bytes > AI_MAX_BYTES;
  const scanText = tooBigForAi
    ? code.text.slice(0, SCAN_SAMPLE) + "\n" + code.text.slice(-SCAN_SAMPLE)
    : code.text;

  const entry = {
    id,
    name: check.draft.name,
    author: check.draft.author,
    description: check.draft.description,
    category: check.draft.category,
    game: check.draft.game,
    version,
    changelog,
    kind: isUpdate ? "update" : "new",
    ...(isUpdate ? {
      previousVersion: target.version || "v1.0.0",
      previousSha: target.sha256 || "",
    } : { tokenHash }),
    fileKey,
    iconKey,
    sha256: hash,
    size: code.bytes,
    signals: scanCode(scanText),
    uploadedAt: new Date().toISOString(),
  };
  const base = baseUrl(request, env);
  pending.pending.push(entry);
  await writePending(env, pending.pending);
  await mark("queued", { bytes: code.bytes });

  /* Automatic first pass. A clearly safe upload is published here, so a
   * creator is not stuck waiting for a moderator who is offline. Anything
   * risky or unclear stays in the queue with a written report. */
  let published = false;
  try {
    if (tooBigForAi) {
      entry.ai = {
        verdict: "skipped",
        reasons: ["This file is too large for the automatic check, so a moderator reviews it."],
        confidence: 0,
        checkedAt: new Date().toISOString(),
        signals: entry.signals,
        hard: [],
        decision: "hold",
      };
    } else {
      entry.ai = await reviewUpload(env, { entry, code: scanText, signals: entry.signals });
    }
    await mark("checked", { decision: entry.ai.decision, verdict: entry.ai.verdict });
    if (entry.ai.decision === "publish") {
      const result = await publishPending(env, id, base, { auto: true });
      if (!result.error) {
        published = true;
      } else {
        entry.ai.decision = "hold";
        entry.ai.reasons.push("Automatic publish was refused: " + result.error);
      }
    }
  } catch (e) {
    entry.ai = {
      verdict: "error", reasons: ["The automatic check failed: " + String((e && e.message) || e).slice(0, 160)],
      confidence: 0, checkedAt: new Date().toISOString(), decision: "hold",
    };
    await mark("error", { stage: "ai", message: String((e && e.message) || e).slice(0, 200) });
  }
  if (!published) await writePending(env, pending.pending);
  await mark("done", { published, bytes: code.bytes });
  // release the decoded text before building the response
  code.text = "";

  return ok({
    id,
    kind: entry.kind,
    version: entry.version,
    message: published
      ? (isUpdate ? "Update checked and published. It is live for players now." : "Checked and published. It is live for players now.")
      : (isUpdate
        ? "Update received and checked. It goes live after a moderator reviews it."
        : "Uploaded and checked. It is waiting for review and is not public yet."),
    file: base + "/mods/" + id + ".js",
    sha256: hash,
    review: published ? "published" : "pending",
    ...(entry.ai ? { ai: { verdict: entry.ai.verdict, reasons: entry.ai.reasons, decision: entry.ai.decision } } : {}),
    ...(token ? {
      updateToken: token,
      tokenWarning: "Save this token somewhere safe. You need it to update this mod later. Nobody can show it to you again, not even the moderator.",
    } : {}),
  });
}

export async function onRequestOptions() {
  return withCors(new Response(null, { status: 204 }));
}