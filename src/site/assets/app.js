/* Browse page. Reads /api/mods-web for full data with version/changelog.
 * The in-game panel reads /api/mods which only has game-required fields.
 * The workshop is for NaBlooLife Overhaul; classic was shut down. */
(() => {
  "use strict";

  const INDEX_URL = "api/mods-web";
  const $ = (id) => document.getElementById(id);
  const FALLBACK_ICON =
    "data:image/svg+xml;utf8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="#242424"/><path d="M12 18h12M18 12v12" stroke="#949494" stroke-width="2" stroke-linecap="round"/></svg>');

  const state = { mods: [], loading: false, error: null, q: "", cat: "all", sort: "newest", view: "cards" };
  const VIEW_KEY = "mw-browse-view";
  try {
    const params = new URLSearchParams(location.search);
    const asked = params.get("view");
    state.view = asked === "rows" || asked === "cards"
      ? asked
      : (localStorage.getItem(VIEW_KEY) === "rows" ? "rows" : "cards");
    state.q = params.get("q") || "";
    state.cat = params.get("cat") || "all";
    const sort = params.get("sort");
    state.sort = sort === "name" || sort === "size" ? sort : "newest";
  } catch {}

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

  const ver = (v) => {
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([a-z0-9.-]+))?$/i.exec(String(v == null ? "" : v).trim());
    if (!m) return String(v || "v1.0.0");
    return "v" + [m[1], m[2] || "0", m[3] || "0"].join(".") + (m[4] ? "-" + m[4] : "");
  };
  const gameLabel = (g) => (g === "nabloolife-overhaul" ? "Overhaul" : "Classic");
  const size = (n) => {
    if (!n) return "Unknown";
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + " GB";
    if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
    return Math.max(1, Math.round(n / 1024)) + " KB";
  };

  async function load() {
    state.loading = true;
    state.error = null;
    render();
    try {
      const res = await fetch(INDEX_URL, { cache: "no-cache" });
      const type = res.headers.get("content-type") || "";
      if (!/json/i.test(type)) {
        throw new Error("The workshop backend is not answering with JSON. Check that functions/ is deployed with the site.");
      }
      if (!res.ok) throw new Error("The index answered with " + res.status + ".");
      const data = await res.json();
      const mods = Array.isArray(data && data.mods) ? data.mods : [];
      state.mods = mods.filter((m) =>
        m && m.id && m.name && m.file && safeHref(m.file),
      );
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
    const items = state.mods.filter((m) => {
      if (state.cat !== "all" && (m.category || "other") !== state.cat) return false;
      if (!q) return true;
      return [m.name, m.author, m.description].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
    const byName = (a, b) => String(a.name || "").localeCompare(String(b.name || ""));
    if (state.sort === "name") items.sort(byName);
    else if (state.sort === "size") items.sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0) || byName(a, b));
    else items.sort((a, b) => String(b.updated || "").localeCompare(String(a.updated || "")) || byName(a, b));
    return items;
  }

  function syncUrl() {
    try {
      const current = new URLSearchParams(location.search);
      const p = new URLSearchParams();
      if (state.q) p.set("q", state.q);
      if (state.cat !== "all") p.set("cat", state.cat);
      if (state.sort !== "newest") p.set("sort", state.sort);
      if (state.view === "rows") p.set("view", "rows");
      else if (current.get("view") === "cards") p.set("view", "cards");
      const qs = p.toString();
      history.replaceState(null, "", location.pathname + (qs ? "?" + qs : "") + location.hash);
    } catch {}
  }

  function setStatus(text, isError) {
    const el = $("status");
    if (!el) return;
    el.textContent = text || "";
    el.className = "status" + (isError ? " error" : "");
  }

  function renderCats() {
    const box = $("cats");
    if (!box) return;
    const cats = categories();
    if (!cats.includes(state.cat)) state.cat = "all";
    box.innerHTML = "";
    cats.forEach((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cat";
      b.textContent = c;
      b.setAttribute("aria-pressed", String(state.cat === c));
      b.onclick = () => {
        state.cat = c;
        syncUrl();
        renderCats();
        renderList();
      };
      box.appendChild(b);
    });
  }

  function renderStats() {
    const creators = new Set(state.mods.map((m) => m.author || "Unknown"));
    const bytes = state.mods.reduce((sum, m) => sum + (Number(m.size) || 0), 0);
    const dates = state.mods.map((m) => m.updated).filter(Boolean).sort();
    if ($("stat-mods")) $("stat-mods").textContent = state.mods.length || "0";
    if ($("stat-creators")) $("stat-creators").textContent = creators.size || "0";
    if ($("stat-size")) $("stat-size").textContent = size(bytes);
    if ($("stat-updated")) $("stat-updated").textContent = dates.length ? dates[dates.length - 1] : "-";
  }

  function applyView() {
    const list = $("list");
    if (!list) return;
    list.classList.toggle("rows", state.view === "rows");
    document.querySelectorAll("[data-view]").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.view === state.view));
    });
  }

  function renderList() {
    const list = $("list");
    if (!list) return;
    applyView();
    list.innerHTML = "";
    const items = filtered();
    if ($("count")) $("count").textContent = items.length + " of " + state.mods.length;
    if (state.loading) return setStatus("Loading mods…");
    if (state.error) return setStatus(state.error, true);
    setStatus("");
    if (!items.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = state.mods.length ? "No mods match that search." : "The workshop is empty right now.";
      list.appendChild(empty);
      return;
    }
    items.forEach((m) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "mod";
      b.innerHTML =
        '<img src="' + esc(safeSrc(m.icon) || FALLBACK_ICON) + '" alt="" loading="lazy" onerror="this.onerror=null;this.src=\'' + FALLBACK_ICON + '\'">' +
        '<span class="mod-main">' +
        '<span class="mod-name">' + esc(m.name) + "</span>" +
        '<span class="mod-author">by ' + esc(m.author || "Unknown") + "</span>" +
        "</span>" +
        '<span class="mod-foot">' +
        '<span class="mod-ver">' + esc(ver(m.version)) + "</span>" +
        '<span class="mod-cat">' + esc(gameLabel(m.game)) + " · " + esc(m.category || "other") + "</span>" +
        '<span class="mod-arrow" aria-hidden="true">→</span>' +
        "</span>";
      b.onclick = () => { location.hash = encodeURIComponent(m.id); };
      list.appendChild(b);
    });
  }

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
    const items = entries.slice(0, 12).map((c) => {
      const list = Array.isArray(c.changes) ? c.changes : [];
      return (
        '<li class="cl-entry">' +
        '<div class="cl-head"><span class="cl-ver">' + esc(ver(c.version)) + "</span>" +
        (c.date ? '<span class="cl-date">' + esc(c.date) + "</span>" : "") + "</div>" +
        (list.length ? '<ul class="cl-changes">' + list.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "") +
        "</li>"
      );
    }).join("");
    box.hidden = false;
    box.innerHTML = '<h3 class="cl-title">Changelog</h3><ul class="cl-list">' + items + "</ul>";
  }

  function renderDetail(m) {
    $("board").hidden = true;
    $("detail").hidden = false;
    document.body.classList.add("is-detail");
    document.title = m.name + " · NaBlooLife Mod Workshop+";
    $("page-title").textContent = m.name;
    $("page-lead").textContent = "by " + (m.author || "Unknown");
    const icon = $("detail-icon");
    icon.hidden = false;
    icon.src = safeSrc(m.icon) || FALLBACK_ICON;
    icon.onerror = () => { icon.src = FALLBACK_ICON; };
    $("detail-desc").textContent = m.description || "No description.";
    $("detail-version").textContent = ver(m.version);
    $("detail-cat").textContent = m.category || "other";
    $("detail-game").textContent = gameLabel(m.game);
    $("detail-updated").textContent = m.updated || "-";
    $("detail-size").textContent = size(m.size);
    renderChangelog(m);
    const link = $("detail-file");
    const href = safeHref(m.file);
    link.href = href || "#";
    link.textContent = href || "(no safe link in this entry)";
    link.rel = "noopener";
    $("detail-integrity").textContent = m.sha256 ? "Not checked yet." : "No hash recorded for this mod.";
    $("detail-install").onclick = () => copyInstall(m, href);
    $("detail-check").onclick = () => verifyHash(m, href);
    window.scrollTo(0, 0);
  }

  const BROWSE_LEAD = $("page-lead").textContent;

  function render() {
    let id = "";
    try { id = decodeURIComponent((location.hash || "").replace(/^#/, "")); } catch { id = ""; }
    const mod = state.mods.find((m) => m.id === id);
    if (mod) return renderDetail(mod);
    $("board").hidden = false;
    $("detail").hidden = true;
    document.body.classList.remove("is-detail");
    document.title = "NaBlooLife Mod Workshop+";
    $("page-title").textContent = "Browse mods";
    $("page-lead").textContent = BROWSE_LEAD;
    $("detail-icon").hidden = true;
    renderCats();
    renderStats();
    renderList();
  }

  async function copyInstall(m, href) {
    if (!href) return setStatus("This entry has no usable file link.", true);
    try {
      await navigator.clipboard.writeText(href);
      setStatus("Link copied. Open the workshop panel in the game and install from Browse.");
    } catch {
      window.prompt("Copy this link, then install the file in the game:", href);
    }
  }

  async function verifyHash(m, href) {
    const out = $("detail-integrity");
    if (!m.sha256) {
      out.textContent = "No hash recorded for this mod, nothing to compare.";
      return;
    }
    if (!href) {
      out.textContent = "No usable file link.";
      return;
    }
    out.textContent = "Fetching the file…";
    try {
      const res = await fetch(href, { cache: "no-store" });
      if (!res.ok) throw new Error("The file answered with " + res.status + ".");
      const buf = await res.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buf);
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      out.textContent = hex === String(m.sha256).toLowerCase()
        ? "Matches the hash recorded when the mod was approved."
        : "Does not match. Recorded " + String(m.sha256).slice(0, 12) + "…, the file is " + hex.slice(0, 12) + "…";
    } catch (e) {
      out.textContent = "Could not check: " + String((e && e.message) || e);
    }
  }

  $("q").oninput = (e) => {
    state.q = e.target.value;
    syncUrl();
    renderList();
  };
  $("sort").onchange = (e) => {
    state.sort = e.target.value === "name" || e.target.value === "size" ? e.target.value : "newest";
    syncUrl();
    renderList();
  };
  $("reload").onclick = () => load();
  document.querySelectorAll("[data-view]").forEach((b) => {
    b.onclick = () => {
      state.view = b.dataset.view === "rows" ? "rows" : "cards";
      try { localStorage.setItem(VIEW_KEY, state.view); } catch {}
      syncUrl();
      applyView();
    };
  });
  $("q").value = state.q;
  $("sort").value = state.sort;
  $("back").onclick = () => {
    history.pushState("", document.title, location.pathname);
    render();
  };
  window.addEventListener("hashchange", render);

  load();
})();
