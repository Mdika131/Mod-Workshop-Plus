/* Browse page. Reads /api/mods-web for full data with version/changelog.
 * The in-game panel reads /api/mods which only has game-required fields. */
(() => {
  "use strict";

  const INDEX_URL = "api/mods-web";
  const $ = (id) => document.getElementById(id);
  const PLACEHOLDER = "assets/placeholder.svg";
  const FALLBACK_ICON =
    "data:image/svg+xml;utf8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="#242429"/><path d="M12 18h12M18 12v12" stroke="#9aa0a8" stroke-width="2" stroke-linecap="round"/></svg>');

  const state = { mods: [], loading: false, error: null, q: "", cat: "all" };

  const ENT = { "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" };
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&" + ENT[c] + ";");

  /* An entry in the index is data, never a link, until it is proven to be an
   * ordinary https address (or localhost, so local dev works). This is the
   * guard that keeps a bad index entry from becoming a link or a script. */
  const safeHref = (url) => {
    const u = String(url || "");
    if (/^https:\/\//i.test(u)) return u;
    if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(u)) return u;
    return "";
  };
  const safeSrc = safeHref;

  async function load() {
    state.loading = true;
    state.error = null;
    render();
    try {
      const res = await fetch(INDEX_URL, { cache: "no-cache" });
      const type = res.headers.get("content-type") || "";
      if (!/json/i.test(type)) {
        throw new Error(
          "The workshop backend is not answering. Got " + (type || "no content-type") +
          " instead of JSON, which means the /api functions are not running on this deployment. " +
          "Check that the Pages build output directory is \"dist\" and that functions/ is in the repository."
        );
      }
      if (!res.ok) throw new Error("The index answered with " + res.status + ".");
      const data = await res.json();
      const mods = Array.isArray(data && data.mods) ? data.mods : [];
      state.mods = mods.filter((m) => m && m.id && m.name && m.file && safeHref(m.file));
      const dropped = mods.length - state.mods.length;
      if (dropped > 0) {
        console.warn("[workshop] skipped " + dropped + " index entr" + (dropped === 1 ? "y" : "ies") + " without a plain https file link.");
      }
    } catch (e) {
      state.error = String((e && e.message) || e) || "Could not load the index.";
      state.mods = [];
    } finally {
      state.loading = false;
      render();
    }
  }

  function categories() {
    return ["all", ...new Set(state.mods.map((m) => m.category || "other"))];
  }

  function filtered() {
    const q = state.q.trim().toLowerCase();
    return state.mods.filter((m) => {
      if (state.cat !== "all" && (m.category || "other") !== state.cat) return false;
      if (!q) return true;
      return [m.name, m.author, m.description].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }

  function setStatus(text, isError) {
    const el = $("status");
    el.textContent = text || "";
    el.className = "status" + (isError ? " error" : "");
  }

  function renderCats() {
    const box = $("cats");
    box.innerHTML = "";
    categories().forEach((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cat";
      b.textContent = c;
      b.setAttribute("aria-pressed", String(state.cat === c));
      b.onclick = () => {
        state.cat = c;
        render();
      };
      box.appendChild(b);
    });
  }

  const size = (n) => (!n ? "" : n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  const gameLabel = (g) => (g === "nabloolife-overhaul" ? "Overhaul" : "Classic");
  /* Versions are strings like "v2.5.0". Reading one as a number gives NaN,
   * which used to silently render every mod as v1. */
  const ver = (v) => String(v || "v1.0.0").replace(/^v?/, "v");

  /* Web-only: the changelog never reaches the game's index, so it is drawn
   * here or nowhere. */
  function renderChangelog(m) {
    const box = $("changelog");
    if (!box) return;
    const entries = Array.isArray(m.changelog) ? m.changelog : [];
    if (!entries.length) {
      box.hidden = true;
      box.innerHTML = "";
      return;
    }
    const items = entries
      .slice(0, 12)
      .map((c) => {
        const list = Array.isArray(c.changes) ? c.changes : [];
        return (
          '<li class="cl-entry">' +
          '<div class="cl-head"><span class="cl-ver">' + esc(ver(c.version)) + "</span>" +
          (c.date ? '<span class="cl-date">' + esc(c.date) + "</span>" : "") + "</div>" +
          (list.length ? '<ul class="cl-changes">' + list.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "") +
          "</li>"
        );
      })
      .join("");
    box.hidden = false;
    box.innerHTML = '<h3 class="cl-title">Changelog</h3><ul class="cl-list">' + items + "</ul>";
  }

  function renderList() {
    const list = $("list");
    list.innerHTML = "";
    const items = filtered();
    if (state.loading) return setStatus("Loading mods...");
    if (state.error) return setStatus(state.error, true);
    if (!state.mods.length) return setStatus("The workshop is empty right now.");
    if (!items.length) return setStatus("No mods match your search.");
    setStatus(items.length + " mod" + (items.length === 1 ? "" : "s"));
    items.forEach((m) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = "#" + encodeURIComponent(m.id);
      const img = document.createElement("img");
      img.className = "thumb";
      img.alt = "";
      img.loading = "lazy";
      img.src = safeSrc(m.icon) || PLACEHOLDER;
      img.onerror = () => {
        img.onerror = null;
        img.src = FALLBACK_ICON;
      };
      const main = document.createElement("span");
      main.className = "row-main";
      main.innerHTML =
        '<span class="row-name">' + esc(m.name) + "</span>" +
        '<span class="row-sub">' + esc(m.author || "Unknown") + " · " + esc(m.category || "other") +
        (m.size ? " · " + esc(size(m.size)) : "") + "</span>";
      a.appendChild(img);
      a.appendChild(main);
      if (m.updated) {
        const b = document.createElement("span");
        b.className = "badge";
        b.textContent = gameLabel(m.game) + " · " + ver(m.version) + " · " + m.updated;
        a.appendChild(b);
      }
      li.appendChild(a);
      list.appendChild(li);
    });
  }

  function renderDetail(m) {
    $("list").innerHTML = "";
    $("cats").innerHTML = "";
    setStatus("");
    $("detail").hidden = false;
    document.title = m.name + " · NaBlooLife Mod Workshop+";
    $("detail-title").textContent = m.name;
    $("detail-author").textContent = "by " + (m.author || "Unknown");
    $("detail-desc").textContent = m.description || "No description.";
    $("detail-cat").textContent = (m.category || "other") + (m.size ? " · " + size(m.size) : "");
    $("detail-updated").textContent = gameLabel(m.game) + " · " + ver(m.version) + (m.updated ? " · " + m.updated : "");
    renderChangelog(m);
    const link = $("detail-file");
    const href = safeHref(m.file);
    link.href = href || "#";
    link.textContent = href || "(no safe link in this entry)";
    link.rel = "noopener";
    $("detail-integrity").textContent = m.sha256 ? "Not checked yet." : "No hash recorded for this mod.";
    $("detail-install").onclick = () => copyInstall(m, href);
    $("detail-check").onclick = () => verifyHash(m, href);
  }

  function render() {
    // a malformed hash (for example "#%") must not stop the list from drawing
    let id = "";
    try {
      id = decodeURIComponent((location.hash || "").replace(/^#/, ""));
    } catch {
      id = "";
    }
    const mod = state.mods.find((m) => m.id === id);
    if (mod) return renderDetail(mod);
    $("detail").hidden = true;
    document.title = "NaBlooLife Mod Workshop+";
    renderCats();
    renderList();
  }

  async function copyInstall(m, href) {
    if (!href) return setStatus("This entry has no usable file link.", true);
    const text = href;
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Link copied. In the game, open Mod Loader, Install, From URL, and paste it.");
    } catch {
      window.prompt("Copy this link, then use Mod Loader, Install, From URL:", text);
    }
  }

  async function verifyHash(m, href) {
    const out = $("detail-integrity");
    if (!m.sha256) {
      out.textContent = "No hash recorded for this mod, nothing to compare.";
      return;
    }
    out.textContent = "Fetching the file...";
    try {
      const res = await fetch(href, { cache: "no-store" });
      if (!res.ok) throw new Error("The file answered with " + res.status + ".");
      const buf = await res.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buf);
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      out.textContent =
        hex === m.sha256.toLowerCase()
          ? "Matches the hash recorded when the mod was approved."
          : "Does not match. Recorded " + m.sha256.slice(0, 12) + "..., the file is " + hex.slice(0, 12) + "...";
    } catch (e) {
      out.textContent = "Could not check: " + String((e && e.message) || e);
    }
  }

  $("q").oninput = (e) => {
    state.q = e.target.value;
    renderList();
  };
  $("reload").onclick = () => load();
  $("back").onclick = () => {
    history.pushState("", document.title, location.pathname);
    render();
  };
  window.addEventListener("hashchange", render);

  load();
})();