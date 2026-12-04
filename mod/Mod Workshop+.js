/*
 * Mod Workshop+ for NaBlooLife.
 *
 * Adds a draggable FAB that opens a panel
 * with a mod index fetch, search, categories, detail view, hash verification
 * and install. Installs go through the game's own FL_MODS_USER API, so this
 * file never touches modloader.js, mod-workshop.js or mods.js, and never
 * touches the main menu.
 *
 * Setup: set DEFAULT_INDEX below to your workshop address (the Pages URL that
 * serves this file) and the panel is live. Any <origin>/api/mods responding
 * with { "mods": [ { id, name, file, ... } ] } works.
 */
(() => {
  "use strict";
  console.log("[mw-fab] script parsed");
  if (window.MOD_WORKSHOP) return;

  // Replace with your workshop origin, or set window.MW_INDEX_URL before the game loads.
  const DEFAULT_INDEX = "https://mod-workshop-plus.pages.dev/api/mods";
  const INDEX_URL = window.MW_INDEX_URL ? String(window.MW_INDEX_URL) : DEFAULT_INDEX;
  // only the unset placeholder counts as unconfigured: once the real domain is
  // in here this must be false, or a working workshop announces itself broken
  const UNCONFIGURED = /REPLACE-WITH-YOUR-PAGES-DOMAIN/.test(INDEX_URL) || !/^https:\/\//i.test(INDEX_URL);

  const PANEL_W = 310;
  const PANEL_H = 520; // fixed so the panel does not grow with the mod list
  const FAB_SIZE = 48;
  const FAB_GAP = 10;

  const S = { mods: null, loading: false, error: null, query: "", category: "all", view: "list", currentId: null };
  /* ------------------------------------------------------- auto updates */
  const VERSION = 14;
  const AUTO_KEY = "mw-auto-update";
  const TRACK_KEY = "mw-tracked-v2";
  S.updates = [];
  S.workshopUpdate = false;
  let applyFn = null;
  let updateChain = Promise.resolve();
  const isOpen = () => !!(panel && panel.style.display !== "none");
  const autoOn = () => { try { return localStorage.getItem(AUTO_KEY) !== "0"; } catch { return true; } };
  const setAuto = (on) => { try { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); } catch {} };
  const tracked = () => {
    try { const v = JSON.parse(localStorage.getItem(TRACK_KEY) || "[]"); return Array.isArray(v) ? v : []; }
    catch { return []; }
  };
  const saveTracked = (list) => { try { localStorage.setItem(TRACK_KEY, JSON.stringify(list)); } catch {} };
  const track = (m, extra) => {
    const list = tracked().filter((x) => x && x.id !== m.id && x.name !== m.name);
    list.push({
      id: m.id, name: m.name, file: m.file,
      version: m.version || "v1.0.0", sha256: m.sha256 || "", updated: m.updated || "",
      ...(extra || {}),
    });
    saveTracked(list);
  };
  const tell = (title, body) => {
    try { if (typeof notice === "function") return notice(title, body, null, true); } catch {}
    console.log("[mw-fab]", title, "-", body);
  };
  /* v1.0.0 style strings, so compare semver then fall back to the hash */
  const semver = (v) => String(v || "").replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  /* Number("v1.0.0") is NaN, which used to print as "v1" everywhere. */
  const showVer = (v) => {
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([a-z0-9.-]+))?$/i.exec(String(v == null ? "" : v).trim());
    if (!m) return String(v || "v1.0.0");
    return "v" + [m[1], m[2] || "0", m[3] || "0"].join(".") + (m[4] ? "-" + m[4] : "");
  };
  const cmpVer = (a, b) => {
    const x = semver(a), y = semver(b);
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
    return 0;
  };
  const newer = (fresh, rec) => {
    const a = semver(fresh.version);
    const b = semver(rec.version);
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return !!fresh.sha256 && !!rec.sha256 && fresh.sha256 !== rec.sha256;
  };

  async function checkUpdates(index, apply) {
    applyFn = apply;
    const meta = index && index.meta ? index.meta : {};
    const published = Number(meta.workshopVersion);
    S.workshopUpdate = Number.isFinite(published) && published !== VERSION;
    if (S.workshopUpdate) {
      tell("Workshop update available", "Reload the game to get Mod Workshop+ v" + meta.workshopVersion + ".");
    }
    const byId = new Map(((index && index.mods) || []).map((m) => [m.id, m]));
    const found = [];
    tracked().forEach((rec) => {
      const fresh = byId.get(rec.id);
      if (fresh && newer(fresh, rec)) found.push({ rec, fresh });
    });
    S.updates = found;
    if (isOpen()) renderList();
    if (!found.length) return;
    if (!autoOn()) {
      tell("Update available", found.map((x) => x.fresh.name + " " + showVer(x.fresh.version)).join(", ") + ". Turn auto-update on in Mod Workshop+ to install it.");
      return;
    }
    // boot and the panel opening can both ask at once; one check at a time
    updateChain = updateChain.then(() => applyUpdates());
  }

  async function applyUpdates() {
    if (!applyFn || !S.updates.length) return;
    const items = S.updates.slice();
    S.updates = [];
    if (isOpen()) renderList();
    for (const item of items) {
      // another check may have updated this one while we were waiting
      const latest = tracked().find((x) => x.id === item.fresh.id);
      if (latest && (latest.sha256 ? latest.sha256 === item.fresh.sha256 : cmpVer(latest.version, item.fresh.version) >= 0)) continue;
      try {
        const extra = await applyFn(item.rec, item.fresh);
        track(item.fresh, extra || {});
        tell("Mod updated", item.fresh.name + " is now " + showVer(item.fresh.version) + ".");
      } catch (e) {
        tell("Update failed", item.fresh.name + ": " + String((e && e.message) || e));
      }
    }
    if (isOpen()) renderList();
  }

  async function applyUpdate(rec, fresh) {
    if (!window.FL_MODS_USER || !FL_MODS_USER.add) {
      // builds without the game's loader: replace the copy this panel keeps
      const list = ownList().filter((m) => m.id !== rec.ownId && m.name !== rec.name);
      const id = "mw" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      list.push({ id, name: fresh.name, src: fresh.file, enabled: true, added: Date.now() });
      ownSave(list);
      injectMod(id, fresh.file);
      return { ownId: id };
    }
    const list = FL_MODS_USER.list ? FL_MODS_USER.list() : [];
    const old = list.find((m) => m && (m.id === rec.loaderId || m.id === rec.ownId || m.src === rec.file || m.name === rec.name));
    if (old && FL_MODS_USER.remove) FL_MODS_USER.remove(old.id);
    const id = FL_MODS_USER.add({ name: fresh.name, src: fresh.file });
    if (id && FL_MODS_USER.inject) Promise.resolve(FL_MODS_USER.inject({ id, src: fresh.file })).catch(() => {});
    return { loaderId: id };
  }


  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => "&" + { "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" }[c] + ";");

  /* Two homes for what is installed. The full game build exposes its own
   * loader (FL_MODS_USER, from mod-workshop.js) and that is used when it is
   * there. Builds without it, such as the web build, have no user-mod store
   * at all, so the workshop keeps its own list in localStorage and injects
   * the scripts itself. Both are read here, so "Installed" means installed. */
  const OWN_KEY = "mw-workshop-installed";
  const ownList = () => {
    try {
      const v = JSON.parse(localStorage.getItem(OWN_KEY) || "[]");
      return Array.isArray(v) ? v : [];
    } catch { return []; }
  };
  const ownSave = (list) => { try { localStorage.setItem(OWN_KEY, JSON.stringify(list)); } catch {} };
  const gameList = () => (window.FL_MODS_USER && FL_MODS_USER.list ? FL_MODS_USER.list() : []);
  const installedList = () => [...gameList(), ...ownList()];
  const isInstalled = (item) => installedList().some((m) => m && m.src === item.file);

  const injectMod = (id, src) => {
    if (document.querySelector('script[data-mw-mod="' + id + '"]')) return true;
    const s = document.createElement("script");
    s.dataset.mwMod = id;
    s.src = src;
    s.async = false;
    s.addEventListener("error", () => console.warn("[mw-fab] could not load", src));
    document.head.append(s);
    return true;
  };

  /* our own list has to load itself: the game only re-injects what it owns */
  function loadOwn() {
    ownList().forEach((m) => {
      if (m && m.enabled !== false && m.src) injectMod(m.id, m.src);
    });
  }

  /* The index is data. An entry that cannot name a plain https file (or a
   * localhost one, for development) is not installable and is dropped here
   * rather than reaching the loader. */
  const safeFile = (url) => {
    const u = String(url || "");
    if (/^https:\/\//i.test(u)) return u;
    if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(u)) return u;
    return "";
  };
  const FALLBACK_ICON =
    "data:image/svg+xml;utf8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="#242429"/><path d="M12 18h12M18 12v12" stroke="#9aa0a8" stroke-width="2" stroke-linecap="round"/></svg>');
  const iconSrc = (m) => (safeFile(m.icon) ? safeFile(m.icon) : FALLBACK_ICON);


  /* The player's own spot wins over the default. Saved on release, not on
   * every move, and clamped so a smaller screen cannot strand the button. */
  const POS_KEY = "mw-fab-position";
  const savedPos = () => {
    try {
      const p = JSON.parse(localStorage.getItem(POS_KEY) || "null");
      if (!p || !Number.isFinite(p.left) || !Number.isFinite(p.top)) return null;
      return {
        left: Math.max(4, Math.min(innerWidth - FAB_SIZE - 4, p.left)),
        top: Math.max(4, Math.min(innerHeight - FAB_SIZE - 4, p.top)),
      };
    } catch { return null; }
  };
  const savePos = () => {
    if (!fab || fab.style.display === "none") return;
    const r = fab.getBoundingClientRect();
    try { localStorage.setItem(POS_KEY, JSON.stringify({ left: r.left, top: r.top })); } catch {}
  };

  let fab, panel, panelBody, panelTitle;

  function el(tag, style, props) {
    const e = document.createElement(tag);
    if (style) Object.assign(e.style, style);
    if (props) for (const k in props) e[k] = props[k];
    return e;
  }


  /* A small design system, injected once. Uses the ids and data attributes the
     panel already renders, so the game's own CSS cannot collide with it. */
  function ensureStyle() {
    if (document.getElementById("mwPlusStyle")) return;
    const s = document.createElement("style");
    s.id = "mwPlusStyle";
    s.textContent = [
      "#mwFab{background:linear-gradient(145deg,#ff6338,#b53213)!important;border:1px solid rgba(255,255,255,.22)!important;box-shadow:0 8px 22px rgba(226,64,31,.5)!important;transition:transform .14s ease,box-shadow .14s ease!important}",
      "#mwFab:hover{transform:scale(1.05)}",
      "#mwFab:active{transform:scale(.94)}",
      "#mwPanel{background:rgba(18,18,22,.97)!important;border:1px solid rgba(255,255,255,.12)!important;border-radius:16px!important;box-shadow:0 20px 54px rgba(0,0,0,.65)!important;backdrop-filter:blur(18px)!important;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif!important}",
      "#mwPanel>div:first-child{background:linear-gradient(120deg,rgba(226,64,31,.28),rgba(226,64,31,.04) 70%,transparent)!important;padding:11px 10px 11px 14px!important}",
      "#mwBody{padding:10px!important}",
      "#mwBody::-webkit-scrollbar{width:6px}",
      "#mwBody::-webkit-scrollbar-thumb{background:rgba(255,255,255,.18);border-radius:99px}",
      "#mwSearch{background:#202026!important;border:1px solid rgba(255,255,255,.14)!important;border-radius:12px!important;padding:10px 12px!important;box-shadow:inset 0 1px 2px rgba(0,0,0,.25)!important}",
      "#mwSearch:focus{border-color:rgba(226,64,31,.85)!important;outline:none!important;box-shadow:0 0 0 3px rgba(226,64,31,.18)!important}",
      "#mwBody [data-cat]{border:1px solid transparent!important;border-radius:999px!important;padding:6px 13px!important;font-weight:700!important;transition:background .15s,transform .15s!important}",
      "#mwBody [data-cat]:hover{transform:translateY(-1px)}",
      "#mwBody [data-cat][aria-pressed='true']{background:linear-gradient(120deg,#e2401f,#b53213)!important;box-shadow:0 4px 12px rgba(226,64,31,.35)!important}",
      "#mwBody [data-open]{display:flex!important;align-items:center;gap:10px;width:100%;padding:10px 8px!important;border:1px solid transparent!important;border-radius:12px!important;background:rgba(255,255,255,.035)!important;margin-bottom:6px!important;transition:background .15s,border-color .15s,transform .15s!important}",
      "#mwBody [data-open]:hover{background:rgba(255,255,255,.09)!important;border-color:rgba(255,255,255,.12)!important;transform:translateX(2px)}",
      "#mwBody [data-open] img{border-radius:8px;background:#2a2a30}",
      "#mwInstall,#mwRetry,#mwUpdateNow{background:linear-gradient(120deg,#3ec65a,#239538)!important;border:0!important;border-radius:11px!important;box-shadow:0 6px 16px rgba(51,178,73,.3)!important;font-weight:800!important;transition:transform .14s!important}",
      "#mwInstall:hover,#mwRetry:hover,#mwUpdateNow:hover{transform:translateY(-1px)}",
      "#mwBack,#mwVerify,#mwRemove{color:#b9bec8!important;font-weight:600!important}",
      "#mwBack:hover,#mwVerify:hover,#mwRemove:hover{color:#fff!important}",
      ".mwp-notice{border:1px solid rgba(226,64,31,.35)!important;background:linear-gradient(120deg,rgba(226,64,31,.16),rgba(226,64,31,.06))!important;border-radius:12px!important;padding:11px 12px!important;line-height:1.55!important}",
    ].join("");
    (document.head || document.documentElement).appendChild(s);
  }

  function buildUI() {
    ensureStyle();
    fab = el("button", {
      position: "fixed", zIndex: 2147483000, right: "62px", bottom: "90px",
      width: FAB_SIZE + "px", height: FAB_SIZE + "px", borderRadius: "50%",
      border: "none", background: "#222", color: "#fff", fontSize: "22px",
      lineHeight: FAB_SIZE + "px", textAlign: "center", padding: "0",
      cursor: "grab", boxShadow: "0 2px 10px rgba(0,0,0,.45)",
      touchAction: "none", userSelect: "none",
    }, { id: "mwFab", type: "button", textContent: "\u{1F9E9}" });
    fab.setAttribute("aria-label", "Mod Workshop+");
    const pos = savedPos();
    if (pos) {
      fab.style.left = pos.left + "px"; fab.style.top = pos.top + "px";
      fab.style.right = "auto"; fab.style.bottom = "auto";
    }

    panel = el("div", {
      position: "fixed", zIndex: 2147483000, right: "14px", bottom: "148px",
      width: PANEL_W + "px", height: PANEL_H + "px", maxHeight: "78vh", overflow: "hidden",
      display: "none", flexDirection: "column",
      background: "#1b1b1fee", backdropFilter: "blur(2px)", color: "#fff",
      borderRadius: "12px", boxShadow: "0 4px 20px rgba(0,0,0,.55)",
      fontFamily: "system-ui, sans-serif", fontSize: "13px",
    }, { id: "mwPanel" });

    const header = el("div", {
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "8px 8px 8px 12px",
      borderBottom: "1px solid rgba(255,255,255,.08)", flexShrink: "0",
    });
    panelTitle = el("div", { fontWeight: "bold", fontSize: "14px" }, { textContent: "Mod Workshop" });
    const autoBtn = el("button", { background: "transparent", border: "none", color: "#fff", cursor: "pointer", fontSize: "11px", padding: "4px 6px" }, { type: "button", id: "mwAuto", textContent: autoOn() ? "Auto: on" : "Auto: off" });
    autoBtn.onclick = () => { setAuto(!autoOn()); autoBtn.textContent = autoOn() ? "Auto: on" : "Auto: off"; renderList(); };
    header.appendChild(autoBtn);

    const closeBtn = el("button", {
      background: "transparent", border: "none", color: "#fff",
      cursor: "pointer", padding: "0", fontSize: "22px", lineHeight: "1",
      minWidth: "40px", minHeight: "40px",
    }, { type: "button", textContent: "\u00D7" });
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.onclick = () => togglePanel(false);
    // which build of the workshop this is, so a player can tell what they run
    const verEl = el("span", {
      fontSize: "9px", color: "rgba(255,255,255,.55)", fontWeight: "600",
      alignSelf: "flex-start", paddingTop: "3px",
    }, { textContent: "v" + VERSION, id: "mwVer" });
    header.appendChild(verEl);
    header.appendChild(panelTitle);
    header.appendChild(closeBtn);

    panelBody = el("div", { flex: "1", minHeight: "0", overflowY: "auto", padding: "8px 10px" }, { id: "mwBody" });
    panel.appendChild(header);
    panel.appendChild(panelBody);
    document.body.appendChild(panel);
    document.body.appendChild(fab);

    fab.addEventListener("click", () => {
      if (fab.dataset.dragged === "1") { fab.dataset.dragged = "0"; return; }
      togglePanel();
    });

    /* A finger tap always moves a pixel or two. Every tiny move used to set
     * the dragged flag, so the click was swallowed and the panel never opened
     * on phones. Only treat it as a drag after a real movement. */
    const DRAG_SLOP = 8;
    let dragging = false, offX = 0, offY = 0, startX = 0, startY = 0;
    fab.addEventListener("pointerdown", (e) => {
      dragging = true; fab.dataset.dragged = "0"; fab.style.cursor = "grabbing";
      const r = fab.getBoundingClientRect();
      startX = e.clientX; startY = e.clientY;
      offX = startX - r.left; offY = startY - r.top;
      // touch already has implicit capture; asking for it on iOS can eat click
      if (e.pointerType !== "touch") {
        try { fab.setPointerCapture(e.pointerId); } catch {}
      }
    });
    fab.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      if (fab.dataset.dragged !== "1" &&
          Math.abs(e.clientX - startX) < DRAG_SLOP &&
          Math.abs(e.clientY - startY) < DRAG_SLOP) return;
      fab.dataset.dragged = "1";
      const x = e.clientX - offX, y = e.clientY - offY;
      const left = Math.max(4, Math.min(innerWidth - FAB_SIZE - 4, x));
      const top = Math.max(4, Math.min(innerHeight - FAB_SIZE - 4, y));
      fab.style.left = left + "px"; fab.style.top = top + "px";
      fab.style.right = "auto"; fab.style.bottom = "auto";
      if (panel.style.display !== "none") positionPanel(left, top);
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false; fab.style.cursor = "grab";
      if (fab.dataset.dragged === "1") savePos();
    };
    fab.addEventListener("pointerup", endDrag);
    fab.addEventListener("pointercancel", endDrag);
  }

  function positionPanel(fabLeft, fabTop) {
    // the panel is fixed height now; a hidden element reports 0, so fall back
    // to the configured height, capped the same way the CSS caps it
    const panelH = Math.min(PANEL_H, Math.round(innerHeight * 0.78));
    let top = fabTop - panelH - FAB_GAP;
    if (top < 4) top = fabTop + FAB_SIZE + FAB_GAP;
    if (top + panelH > innerHeight - 4) top = Math.max(4, innerHeight - panelH - 4);
    const left = Math.max(4, Math.min(innerWidth - PANEL_W - 4, fabLeft));
    panel.style.left = left + "px"; panel.style.top = top + "px";
    panel.style.right = "auto"; panel.style.bottom = "auto";
  }

  function crossGamePopup() {
    const KEY = "mw-crossgame-popup";
    let seen = "";
    try { seen = localStorage.getItem(KEY) || ""; } catch {}
    if (seen === "v" + VERSION) return;
    if (document.getElementById("mwWarn")) return;

    // pop over the whole panel, not the page, so it cannot hide behind the game
    const box = el("div", {
      position: "absolute", inset: "0", zIndex: "5",
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      gap: "12px", padding: "18px", textAlign: "center",
      background: "rgba(12,12,15,.96)", borderRadius: "16px",
    }, { id: "mwWarn" });
    const title = el("div", { fontSize: "15px", fontWeight: "800", color: "#ff8a7a" }, { textContent: "Read before you install" });
    const text = el("div", { fontSize: "12px", lineHeight: "1.55", opacity: ".92" }, {
      textContent: "This workshop lists mods for BOTH games. A mod tagged for the other one may not work here, and nothing here checks it for you. Mods run with the same power as the game and can change your save. Only install code from people you trust.",
    });
    const btn = el("button", {
      minHeight: "44px", padding: "0 18px", border: "0", borderRadius: "10px",
      background: "#e2401f", color: "#fff", font: "800 13px system-ui, sans-serif", cursor: "pointer",
    }, { type: "button", textContent: "I understand" });
    btn.onclick = () => {
      try { localStorage.setItem(KEY, "v" + VERSION); } catch {}
      box.remove();
    };
    box.appendChild(title);
    box.appendChild(text);
    box.appendChild(btn);
    panel.appendChild(box);
  }

  function togglePanel(force) {
    const open = force === undefined ? panel.style.display === "none" : force;
    if (!open) {
      panel.style.display = "none";
      if (fab) fab.style.display = "";
      return;
    }
    // read the button's spot before hiding it, then keep it out of the way
    // until the workshop is closed again
    const r = fab ? fab.getBoundingClientRect() : { left: innerWidth - 70, top: innerHeight - 130 };
    panel.style.display = "flex";
    if (fab) fab.style.display = "none";
    positionPanel(r.left, r.top);
    if (S.view === "detail" && S.currentId) renderDetail(S.currentId);
    else if (!S.mods && !S.loading && !S.error) loadIndex();
    else renderList();
    crossGamePopup();
  }

  async function loadIndex() {
    S.loading = true; S.error = null; renderList();
    try {
      const res = await fetch(INDEX_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error("The index answered with " + res.status + ".");
      const data = await res.json();
      const all = Array.isArray(data && data.mods) ? data.mods : [];
      const kept = all.filter((m) => m && m.id && m.name && safeFile(m.file));
      if (kept.length !== all.length) console.warn("[mw-fab] dropped " + (all.length - kept.length) + " bad entries");
      S.mods = kept;
      checkUpdates(data, applyUpdate);
    } catch (e) {
      S.error = String((e && e.message) || e) || "Unknown error.";
      S.mods = null;
    } finally {
      S.loading = false; renderList();
    }
  }

  function filtered() {
    const q = S.query.trim().toLowerCase();
    return (S.mods || []).filter((m) => {
      if (S.category !== "all" && (m.category || "other") !== S.category) return false;
      if (!q) return true;
      return [m.name, m.author, m.description].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }

  const BTN_CSS = "all:unset;box-sizing:border-box;cursor:pointer;font-family:inherit;color:inherit;font-size:inherit;text-align:left";
  const ROW_CSS = BTN_CSS + ";display:flex;align-items:center;gap:8px;padding:8px 4px;min-height:48px;width:100%;border-bottom:1px solid rgba(255,255,255,.06)";

  function renderList() {
    if (!panelBody) return;
    panelTitle.textContent = "Mod Workshop";
    const parts = [];

    parts.push('<input id="mwSearch" placeholder="Search mods" spellcheck="false" autocomplete="off" value="' + esc(S.query) + '"' +
      ' style="width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid rgba(255,255,255,.15);border-radius:7px;font:inherit;font-size:13px;background:#2a2a2e;color:#fff;margin-bottom:6px">');
    parts.push('<div style="padding:8px 9px;margin-bottom:6px;border-radius:7px;background:rgba(226,64,31,.12);font-size:10px;line-height:1.45;opacity:.9">Mods for both games are listed here. A mod tagged for the other game may not work on this one, and nothing here checks it for you. Install at your own risk.</div>');
    if (S.workshopUpdate) {
      parts.push('<div class="mwp-notice" style="padding:9px;margin-bottom:6px;border-radius:7px;background:rgba(226,64,31,.18);font-size:11px;line-height:1.45">A newer Mod Workshop+ is available. Reload the game to apply it.</div>');
    }
    if (S.updates && S.updates.length) {
      parts.push('<div class="mwp-notice" style="padding:9px;margin-bottom:6px;border-radius:7px;background:rgba(51,178,73,.16);font-size:11px;line-height:1.45">' +
        S.updates.length + " mod update" + (S.updates.length === 1 ? "" : "s") + ": " +
        esc(S.updates.map((x) => x.fresh.name + " " + showVer(x.fresh.version)).join(", ")) +
        '<button type="button" id="mwUpdateNow" style="display:block;margin-top:6px;padding:6px 8px;border:0;border-radius:6px;background:#33b249;color:#fff;font:inherit;cursor:pointer">Update now</button></div>');
    }


    if (UNCONFIGURED) {
      parts.push('<div style="padding:10px;font-size:12px;line-height:1.5">' +
        "This workshop is not pointed at an index yet. Set DEFAULT_INDEX in Mod Workshop+.js to your " +
        "workshop address (the Pages URL serving this file) and reinstall the mod.</div>");
      panelBody.innerHTML = parts.join("");
      bindListEvents();
      return;
    }

    if (S.mods) {
      const cats = ["all", ...new Set(S.mods.map((m) => m.category || "other"))];
      parts.push('<div style="display:flex;gap:5px;overflow-x:auto;margin-bottom:6px;padding-bottom:2px">');
      cats.forEach((c) => {
        const on = S.category === c;
        parts.push('<button type="button" data-cat="' + esc(c) + '" style="flex:none;padding:5px 11px;border:0;border-radius:12px;font:inherit;font-size:12px;cursor:pointer;text-transform:capitalize;min-height:28px;background:' +
          (on ? "#e2401f" : "rgba(255,255,255,.12)") + ";color:" + (on ? "#fff" : "inherit") + '">' + esc(c) + '</button>');
      });
      parts.push("</div>");
    }

    if (S.loading) {
      parts.push('<div style="padding:18px;text-align:center;opacity:.7">Loading mods...</div>');
    } else if (S.error) {
      parts.push('<div style="padding:10px;font-size:12px">Could not reach the workshop. ' + esc(S.error) +
        '<button type="button" id="mwRetry" style="display:block;width:100%;margin-top:8px;padding:9px;border:0;border-radius:7px;background:rgba(255,255,255,.15);color:#fff;font:inherit;cursor:pointer">Try again</button></div>');
    } else {
      const list = filtered();
      if (!list.length) {
        parts.push('<div style="padding:18px;text-align:center;opacity:.7">' +
          (S.query || S.category !== "all" ? "No mods match." : "The workshop is empty.") + '</div>');
      } else {
        list.forEach((m) => {
          const on = isInstalled(m);
          parts.push('<button type="button" data-open="' + esc(m.id) + '" style="' + ROW_CSS + '">' +
            '<img src="' + esc(iconSrc(m)) + '" alt="" style="width:26px;height:26px;object-fit:contain;flex-shrink:0" onerror="this.onerror=null;this.src=\'' + FALLBACK_ICON + '\'">' +
            '<div style="flex:1;min-width:0">' +
            '<div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(m.name) + '</div>' +
            '<div style="font-size:11px;opacity:.65;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(m.author || "Unknown") + ' · ' + esc(m.game === "nabloolife-overhaul" ? "Overhaul" : "Classic") + ' · ' + esc(m.category || "other") + (on ? ' · Installed' : '') + '</div>' +
            '</div></button>');
        });
      }
    }

    parts.push('<div class="mwp-notice" style="margin-top:14px;padding:9px;border-radius:7px;background:rgba(226,64,31,.14);font-size:10px;line-height:1.45;opacity:.95">' +
      "Mods are plain .js files that run with the same power as the game. Nobody here checks them for safety. " +
      "Only install code from people you trust.</div>");

    panelBody.innerHTML = parts.join("");
    bindListEvents();
  }

  function bindListEvents() {
    const q = panelBody.querySelector("#mwSearch");
    if (q) {
      q.oninput = () => {
        S.query = q.value;
        renderList();
        const nq = panelBody.querySelector("#mwSearch");
        if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }
      };
    }
    panelBody.querySelectorAll("[data-cat]").forEach((b) => { b.onclick = () => { S.category = b.dataset.cat; renderList(); }; });
    panelBody.querySelectorAll("[data-open]").forEach((b) => { b.onclick = () => { S.view = "detail"; S.currentId = b.dataset.open; renderDetail(S.currentId); }; });
    const r = panelBody.querySelector("#mwRetry");
    const un = panelBody.querySelector("#mwUpdateNow");
    if (un) un.onclick = () => applyUpdates();

    
    if (r) r.onclick = () => loadIndex();
  }

  function renderDetail(id) {
    if (!panelBody) return;
    const m = (S.mods || []).find((x) => x.id === id);
    if (!m) { S.view = "list"; return renderList(); }
    panelTitle.textContent = "Mod";
    const on = isInstalled(m);
    const parts = [];

    parts.push('<button type="button" id="mwBack" style="' + BTN_CSS + ';padding:6px 4px;font-size:12px;opacity:.8">\u2190 Back to list</button>');
    parts.push('<div style="display:flex;gap:10px;align-items:center;margin:8px 0 10px">' +
      '<img src="' + esc(iconSrc(m)) + '" alt="" style="width:40px;height:40px;object-fit:contain" onerror="this.onerror=null;this.src=\'' + FALLBACK_ICON + '\'">' +
      '<div style="min-width:0"><div style="font-weight:600;font-size:14px">' + esc(m.name) + '</div>' +
      '<div style="font-size:11px;opacity:.65">by ' + esc(m.author || "Unknown") + '</div></div></div>');
    parts.push('<div style="font-size:11px;opacity:.5;text-transform:uppercase;margin:10px 0 4px">About</div>');
    parts.push('<div style="font-size:12px;line-height:1.5">' + esc(m.description || "No description.") + '</div>');
    parts.push('<div style="font-size:11px;opacity:.5;text-transform:uppercase;margin:10px 0 4px">Details</div>');
    parts.push('<div style="font-size:12px;line-height:1.6">Category: ' + esc(m.category || "other") +
      '<br>Version: ' + esc(showVer(m.version)) +
      (m.updated ? '<br>Updated: ' + esc(m.updated) : '') +
      (m.size ? '<br>Size: ' + esc(m.size >= 1048576 ? (m.size / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(m.size / 1024)) + " KB") : '') +
      '</div>');

    if (on) {
      parts.push('<div class="mwp-notice" style="margin-top:12px;padding:9px;border-radius:7px;background:rgba(51,178,73,.15);font-size:12px;text-align:center">Installed. It loads by itself every time the game starts.</div>');
    } else {
      parts.push('<button type="button" id="mwInstall" style="display:block;width:100%;margin-top:12px;padding:11px;border:0;border-radius:7px;background:#33b249;color:#fff;font:800 13px system-ui,sans-serif;cursor:pointer;min-height:44px">Install this mod</button>');
    }
    if (m.sha256) {
      parts.push('<button type="button" id="mwVerify" style="' + BTN_CSS + ';margin-top:10px;font-size:11px;opacity:.75;text-decoration:underline">Check the file matches its recorded hash</button>');
      parts.push('<div id="mwVerifyOut" style="font-size:11px;opacity:.7;margin-top:6px;line-height:1.4"></div>');
    }

    parts.push('<div class="mwp-notice" style="margin-top:12px;padding:9px;border-radius:7px;background:rgba(226,64,31,.14);font-size:10px;line-height:1.45;opacity:.95">' +
      "Mods are plain .js files that run with the same power as the game: they can read and change your save. " +
      "Nobody vouches for this file. Only install code from people you trust.</div>");

    panelBody.innerHTML = parts.join("");
    panelBody.scrollTop = 0;

    const back = panelBody.querySelector("#mwBack");
    if (back) back.onclick = () => { S.view = "list"; S.currentId = null; renderList(); };
    const inst = panelBody.querySelector("#mwInstall");
    if (inst) inst.onclick = () => install(m);
    const ver = panelBody.querySelector("#mwVerify");
    if (ver) ver.onclick = () => verifyHash(m);
  }

  function install(m) {
    const file = safeFile(m.file);
    if (!file) return flash("That entry has no usable file link.");
    if (isInstalled(m)) return flash("That mod is already installed.");
    try {
      if (window.FL_MODS_USER && FL_MODS_USER.add) {
        const id = FL_MODS_USER.add({ name: m.name, src: file });
        track(m, { loaderId: id });
        // the game only reads its own list on boot, so pull it in now too
        if (id && FL_MODS_USER.inject) Promise.resolve(FL_MODS_USER.inject({ id, src: file })).catch(() => {});
        flash("Installed and loaded. It also starts by itself next time.");
      } else {
        // no built-in loader on this build: this workshop keeps the list
        const list = ownList();
        const id = "mw" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        list.push({ id, name: m.name, src: file, enabled: true, added: Date.now() });
        ownSave(list);
        track(m, { ownId: id });
        injectMod(id, file);
        flash("Installed and loaded. It also starts by itself next time.");
      }
      renderDetail(m.id);
    } catch (e) {
      flash("Install failed: " + String((e && e.message) || e));
    }
  }

  async function verifyHash(m) {
    const out = panelBody.querySelector("#mwVerifyOut");
    if (!out) return;
    const file = safeFile(m.file);
    if (!m.sha256 || !file) {
      out.textContent = "Nothing to compare.";
      return;
    }
    out.textContent = "Fetching the file...";
    try {
      const res = await fetch(file, { cache: "no-store" });
      if (!res.ok) throw new Error("The file answered with " + res.status + ".");
      const buf = await res.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buf);
      const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
      out.textContent = hex === String(m.sha256).toLowerCase()
        ? "Matches the hash recorded when the mod was approved."
        : "Does not match. Recorded " + String(m.sha256).slice(0, 12) + "..., the file is " + hex.slice(0, 12) + "...";
    } catch (e) {
      out.textContent = "Could not check: " + String((e && e.message) || e);
    }
  }

  function flash(text) {
    const n = el("div", {
      position: "fixed", left: "50%", bottom: "20px", transform: "translateX(-50%)",
      background: "#222", color: "#fff", padding: "9px 14px", borderRadius: "8px",
      fontSize: "12px", zIndex: 2147483001, boxShadow: "0 2px 10px rgba(0,0,0,.45)",
      maxWidth: "80vw", textAlign: "center",
    }, { textContent: text });
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 2200);
  }

  function boot() {
    if (!document.body) return setTimeout(boot, 60);
    if (document.getElementById("mwFab")) return;
    try {
      buildUI();
      loadOwn();
      loadIndex();
      console.log("[mw-fab] FAB inserted, index at " + INDEX_URL);
    } catch (e) {
      console.warn("[mw-fab] buildUI failed", e);
    }
  }

  window.MOD_WORKSHOP = { open: () => togglePanel(true), close: () => togglePanel(false), reload: loadIndex, state: S, indexUrl: INDEX_URL };
  boot();
})();