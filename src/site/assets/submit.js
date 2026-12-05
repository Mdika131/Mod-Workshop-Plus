/* Submit page: sends the .js from the creator's device to /api/upload.
 * A new upload returns a one-time update token. Updates need that token and
 * still go through the moderator before players get the new code. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const MAX_CODE = 1024 * 1024;
  const MAX_ICON = 512 * 1024;

  const slug = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);

  let picked = null;
  let pickedIcon = null;

  const mode = () => $("f-mode").value;
  const isUpdate = () => mode() === "update";

  function setMsg(text, isError) {
    const el = $("msg");
    el.textContent = text || "";
    el.className = "status" + (isError ? " error" : "");
  }

  async function sha256(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  /* Plain text, one change per line. The server composes the changelog entry
   * for the version being uploaded, so there is no JSON to write by hand. */
  const changelogLines = () =>
    $("f-changelog").value
      .split(/\r?\n/)
      .map((l) => l.replace(/^\s*[-*•]\s*/, "").trim())
      .filter(Boolean);

  /* Versions are stored as v1.0.0. Number("v1.0.0") is NaN and a typed
   * "1.0.0" lacks the v, so show one shape in the preview. */
  const showVer = (v) => {
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([a-z0-9.-]+))?$/i.exec(String(v == null ? "" : v).trim());
    if (!m) return String(v || "v1.0.0");
    return "v" + [m[1], m[2] || "0", m[3] || "0"].join(".") + (m[4] ? "-" + m[4] : "");
  };

  function localProblems() {
    const out = [];
    if (!picked) out.push("Pick a .js file from your device.");
    // an update with an empty description keeps the published one, so it is
    // only required for a new mod
    if (!isUpdate() && $("f-desc").value.trim().length < 10) {
      out.push("Describe the mod in at least a sentence.");
    }
    if (isUpdate()) {
      if (!$("f-token").value.trim()) out.push("Enter your update token.");
      const rename = $("f-update-name").value.trim();
      if (rename && rename.length < 2) out.push("The display name must be at least 2 characters.");
    } else {
      if ($("f-name").value.trim().length < 2) out.push("Give the mod a name.");
      if ($("f-author").value.trim().length < 1) out.push("Say who made it.");
    }
    // version is optional on both: an update bumps it automatically
    const version = $("f-version").value.trim();
    if (version && !/^v?\d+(\.\d+){0,2}(-[a-z0-9.-]+)?$/i.test(version)) {
      out.push("Version must be like 1.0.0, v1.2, or 2.0.0-beta");
    }
    return out;
  }

  async function preview() {
    const problems = localProblems();
    $("send").disabled = problems.length > 0;
    const entry = isUpdate()
      ? {
        updateToken: "•••• saved token ••••",
        mod: $("found-mod").dataset.mod || "checked below",
        name: $("f-update-name").value.trim() || $("found-mod").dataset.mod || "unchanged",
        description: $("f-desc").value.trim() || "kept from the published mod",
        category: $("f-update-cat").value || "unchanged",
        version: $("f-version").value.trim() ? showVer($("f-version").value.trim()) : "bumped automatically",
        changes: changelogLines(),
      }
      : {
        id: slug($("f-name").value),
        name: $("f-name").value.trim(),
        author: $("f-author").value.trim(),
        description: $("f-desc").value.trim(),
        category: $("f-cat").value,
        game: $("f-game").value,
        version: showVer($("f-version").value.trim() || "1.0.0"),
        changes: changelogLines(),
        file: "/mods/" + slug($("f-name").value) + ".js",
        size: picked ? picked.size : 0,
        updated: new Date().toISOString().slice(0, 10),
      };
    try {
      if (picked) entry.sha256 = await sha256(new Uint8Array(await picked.arrayBuffer()));
      else entry.sha256 = "computed on upload";
    } catch {
      entry.sha256 = "computed by the server instead";
    }
    $("preview").textContent =
      (problems.length ? "Still needed: " + problems.join(" ") + "\n\n" : "") + JSON.stringify(entry, null, 2);
  }

  function takeFile(file) {
    if (!file) return;
    if (!/\.js$/i.test(file.name)) {
      setMsg("That is not a .js file. A mod has to be plain JavaScript.", true);
      return;
    }
    if (file.size > MAX_CODE) {
      setMsg("That file is " + Math.ceil(file.size / 1024) + " KB. The limit is " + Math.ceil(MAX_CODE / 1024) + " KB.", true);
      return;
    }
    picked = file;
    if (!isUpdate() && !$("f-name").value.trim()) $("f-name").value = file.name.replace(/\.js$/i, "");
    $("drop-hint").textContent = file.name + " · " + Math.max(1, Math.round(file.size / 1024)) + " KB";
    setMsg("");
    preview();
  }

  function applyMode() {
    const update = isUpdate();
    $("new-fields").hidden = update;
    $("update-fields").hidden = !update;
    $("drop-label").textContent = update ? "New version of your mod (.js file)" : "Your mod (.js file)";
    $("send").textContent = update ? "Upload update for review" : "Upload for review";
    $("token-box").hidden = true;
    $("found-mod").textContent = "Enter the token and check which mod it belongs to.";
    delete $("found-mod").dataset.mod;
    setMsg("");
    preview();
  }

  async function findMod() {
    const token = $("f-token").value.trim();
    if (!token) return setMsg("Enter your update token first.", true);
    setMsg("Looking up that token...");
    try {
      const res = await fetch("api/identify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const type = res.headers.get("content-type") || "";
      const data = /json/i.test(type) ? await res.json().catch(() => ({})) : {};
      if (!res.ok) throw new Error(data.error || "Could not check that token.");
      $("found-mod").textContent = data.message || data.name || "Token accepted.";
      $("found-mod").dataset.mod = data.name || "";
      $("f-update-name").placeholder = data.name
        ? "Leave blank to keep " + data.name : "Leave blank to keep the current name";
      setMsg("");
      preview();
    } catch (e) {
      $("found-mod").textContent = "Not found. Check the token you saved.";
      delete $("found-mod").dataset.mod;
      setMsg(String((e && e.message) || e), true);
    }
  }

  const input = $("f-file");
  input.addEventListener("change", () => takeFile(input.files && input.files[0]));

  const iconInput = $("f-icon");
  iconInput.addEventListener("change", () => {
    const f = iconInput.files && iconInput.files[0];
    if (!f) return;
    if (!/\.(png|jpe?g|webp|gif)$/i.test(f.name)) {
      setMsg("Icons have to be a .png, .jpg, .webp or .gif image.", true);
      return;
    }
    if (f.size > MAX_ICON) {
      setMsg("That icon is over the 512 KB limit.", true);
      return;
    }
    pickedIcon = f;
  });

  const drop = $("drop");
  ["dragenter", "dragover"].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.dataset.over = "1";
    }),
  );
  ["dragleave", "drop"].forEach((ev) =>
    drop.addEventListener(ev, () => {
      drop.dataset.over = "0";
    }),
  );
  drop.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      input.files = e.dataTransfer.files;
      takeFile(e.dataTransfer.files[0]);
    }
  });

  ["f-name", "f-author", "f-desc", "f-cat", "f-game", "f-token", "f-update-name", "f-update-cat"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("input", preview);
    if (el && el.tagName === "SELECT") el.addEventListener("change", preview);
  });
  $("f-mode").addEventListener("change", applyMode);
  $("find-mod").addEventListener("click", findMod);

  $("copy-token").onclick = async () => {
    const text = $("token-value").textContent;
    try {
      await navigator.clipboard.writeText(text);
      setMsg("Token copied. Keep it somewhere you will find it again.");
    } catch {
      window.prompt("Copy this token:", text);
    }
  };

  $("send").onclick = async () => {
    const problems = localProblems();
    if (problems.length) return setMsg(problems.join(" "), true);

    const body = new FormData();
    // an update with no description typed keeps the published one
    if (!isUpdate()) body.set("description", $("f-desc").value.trim());
    body.set("file", picked, picked.name);
    if (pickedIcon) body.set("icon", pickedIcon, pickedIcon.name);
    // version and changelog are set on new mods and on updates: an update leaves
    // the version blank to bump it, or types one to jump
    body.set("version", $("f-version").value.trim());
    body.set("changelog", $("f-changelog").value.trim());
    if (isUpdate()) {
      body.set("updateToken", $("f-token").value.trim());
      body.set("displayName", $("f-update-name").value.trim());
      body.set("updateCategory", $("f-update-cat").value);
    } else {
      body.set("name", $("f-name").value.trim());
      body.set("author", $("f-author").value.trim());
      body.set("game", $("f-game").value);
      body.set("category", $("f-cat").value);
    }

    $("send").disabled = true;
    setMsg("Uploading...");
    try {
      const res = await fetch("api/upload", { method: "POST", body });
      const type = res.headers.get("content-type") || "";
      const data = /json/i.test(type) ? await res.json().catch(() => ({})) : {};
      if (res.status === 405) {
        throw new Error("The upload endpoint is not available (405), so the Pages Functions are not running on this deployment. Check that the Pages build output directory is dist and that functions/ is in the repository.");
      }
      if (!res.ok) throw new Error(data.error || "The workshop answered with " + res.status + ".");
      setMsg(data.message || "Uploaded for review.");
      $("preview").textContent = JSON.stringify(data, null, 2);
      if (data.updateToken) {
        $("token-value").textContent = data.updateToken;
        $("token-box").hidden = false;
      }
      if (isUpdate()) {
        // the token stays valid, but no need to leave it sitting on screen
        $("f-token").value = "";
      }
    } catch (e) {
      setMsg(String((e && e.message) || e), true);
    } finally {
      preview();
    }
  };

  applyMode();
})();
