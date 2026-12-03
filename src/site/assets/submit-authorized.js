/* Authorized submit page: higher limits, hidden from public.
 * Same logic as submit.js but with 5 MB code / 2 MB icon limits. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const MAX_CODE = 100 * 1024 * 1024;   // 100 MB
  const MAX_ICON = 5 * 1024 * 1024;     // 5 MB

  const slug = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);

  let picked = null;
  let pickedIcon = null;

  function setMsg(text, isError) {
    const el = $("msg");
    el.textContent = text || "";
    el.className = "status" + (isError ? " error" : "");
  }

  async function sha256(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  function localProblems() {
    const out = [];
    if (!picked) out.push("Pick a .js file from your device.");
    if ($("f-name").value.trim().length < 2) out.push("Give the mod a name.");
    if ($("f-author").value.trim().length < 1) out.push("Say who made it.");
    if ($("f-desc").value.trim().length < 10) out.push("Describe the mod in at least a sentence.");
    return out;
  }

  async function preview() {
    const problems = localProblems();
    $("send").disabled = problems.length > 0;
    if (problems.length) {
      $("preview").textContent = problems.join(" ");
      return;
    }
    const entry = {
      id: slug($("f-name").value),
      name: $("f-name").value.trim(),
      author: $("f-author").value.trim(),
      description: $("f-desc").value.trim(),
      category: $("f-cat").value,
      game: $("f-game").value,
      file: "/mods/" + slug($("f-name").value) + ".js",
      size: picked.size,
      updated: new Date().toISOString().slice(0, 10),
    };
    try {
      entry.sha256 = await sha256(new Uint8Array(await picked.arrayBuffer()));
    } catch {
      entry.sha256 = "computed by the server";
    }
    $("preview").textContent = JSON.stringify(entry, null, 2);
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
    if (!$("f-name").value.trim()) $("f-name").value = file.name.replace(/\.js$/i, "");
    const displaySize = file.size >= 1024 * 1024
      ? (file.size / (1024 * 1024)).toFixed(1) + " MB"
      : Math.max(1, Math.round(file.size / 1024)) + " KB";
    $("drop-hint").textContent = file.name + " · " + displaySize;
    setMsg("");
    preview();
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
      setMsg("That icon is over the 2 MB limit.", true);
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

  ["f-name", "f-author", "f-desc", "f-cat", "f-game"].forEach((id) => $(id).addEventListener("input", preview));

  $("send").onclick = async () => {
    const problems = localProblems();
    if (problems.length) return setMsg(problems.join(" "), true);

    const body = new FormData();
    body.set("name", $("f-name").value.trim());
    body.set("author", $("f-author").value.trim());
    body.set("description", $("f-desc").value.trim());
    body.set("category", $("f-cat").value);
    body.set("game", $("f-game").value);
    body.set("file", picked, picked.name);
    body.set("authorized", "true");
    if (pickedIcon) body.set("icon", pickedIcon, pickedIcon.name);

    $("send").disabled = true;
    setMsg("Uploading...");
    try {
      const res = await fetch("api/upload", { method: "POST", body });
      const type = res.headers.get("content-type") || "";
      const data = /json/i.test(type) ? await res.json().catch(() => ({})) : {};
      if (!res.ok) throw new Error(data.error || "The workshop answered with " + res.status + ".");
      setMsg(data.message || "Uploaded for review.");
      $("preview").textContent = JSON.stringify(data, null, 2);
      if (data.updateToken) {
        $("token-value").textContent = data.updateToken;
        $("token-box").hidden = false;
      }
    } catch (e) {
      setMsg(String((e && e.message) || e), true);
    } finally {
      preview();
    }
  };

  preview();
})();