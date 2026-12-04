/*
 * Mod Workshop+ for NaBlooLife Overhaul, floating panel variant.
 *
 * The Overhaul build has no "install from URL" any more: the game only accepts
 * a .js picked from the device, and it stores it itself (Custom Mod Sources).
 * So this panel is the bridge: the player adds *this file* once from a device
 * file, and from then on it reads the workshop index and hands each mod to the
 * game's own store, MOD_SOURCES.addFile(name, code64), then toggles it on.
 * Nothing about the game's files changes, and nothing is injected that the
 * game's loader is not already holding.
 *
 * It registers with MOD_SOURCES so it can be switched off like any other mod.
 */
(() => {
  "use strict";

  // Replace with your workshop origin, or set window.MW_INDEX_URL first.
  const DEFAULT_INDEX = "https://mod-workshop-plus.pages.dev/api/mods";
  const INDEX_URL = window.MW_INDEX_URL ? String(window.MW_INDEX_URL) : DEFAULT_INDEX;
  // only entries tagged for this game are offered
  const GAME = "nabloolife-overhaul";
  const UNCONFIGURED = /REPLACE-WITH-YOUR-PAGES-DOMAIN/.test(INDEX_URL) || !/^https:\/\//i.test(INDEX_URL);
  const PANEL_FILE = "/mod-workshop-overhaul.js";
  // resolved once: an unusable INDEX_URL must not break rendering
  const ORIGIN = (() => { try { return new URL(INDEX_URL).origin; } catch { return ""; } })();

  /* This panel is a source in one of the mod stores. Remember which one is
   * us so a newer build can replace it without asking the player to do it. */
  let selfSourceId = null;
  let selfSourceName = "Mod Workshop+";
  try {
    const here = document.currentScript && document.currentScript.src;
    const list = [window.MOD_SOURCES, window.MW_STORE]
      .filter((s) => s && s.list)
      .flatMap((s) => { try { return s.list() || []; } catch { return []; } });
    const mine = (here && list.find((x) => x && x.src === here)) ||
      list.find((x) => x && /mod workshop/i.test(x.name || ""));
    if (mine) { selfSourceId = mine.id; selfSourceName = mine.name || selfSourceName; }
  } catch {}

  const PANEL_W = 310;
  const PANEL_H = 520; // fixed so the panel does not grow with the mod list
  const FAB_SIZE = 48;
  const FAB_GAP = 10;

  const S = { mods: null, loading: false, error: null, query: "", category: "all", view: "list", currentId: null };
  /* ------------------------------------------------------- auto updates */
  const VERSION = 14;

  /* A newer copy can arrive while an older panel is already running. That is
   * exactly what happens to builds old enough to have a broken self-updater:
   * they store the new file, start it, and it used to quit on sight of the
   * running panel. Take over instead, so an old install can still move up. */
  let tookOver = false;
  try {
    const running = window.MOD_WORKSHOP;
    if (running) {
      const runningVersion = Number(running.version);
      // an unversioned panel is older than anything that reports a version
      if (Number.isFinite(runningVersion) && runningVersion >= VERSION) return;
      try {
        if (typeof running.shutdown === "function") running.shutdown();
        else if (typeof running.close === "function") running.close();
      } catch {}
      try { delete window.MOD_WORKSHOP; } catch {}
      ["mwFab", "mwPanel", "mwWarn"].forEach((nodeId) => {
        const node = document.getElementById(nodeId);
        if (node) node.remove();
      });
      tookOver = true;
    }
  } catch {}
  const AUTO_KEY = "mw-auto-update";
  const TRACK_KEY = "mw-tracked-v2";
  S.updates = [];
  S.workshopUpdate = false;
  S.workshopUpdateError = null;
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
      tell("Workshop update available", "Mod Workshop+ v" + meta.workshopVersion + " is installing now.");
      S.workshopUpdateError = null;
      updateChain = updateChain.then(() => {
        if (selfSourceId) return selfUpdate(meta.workshopVersion);
        // this copy is older than the self-updater, so it cannot move itself
        tell("Workshop update", "Re-add Mod Workshop+ from the workshop site to get v" + meta.workshopVersion + ".");
      });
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

  /* Replace our own source with the published file. The new copy runs from
   * a fresh blob URL, registers itself and rebuilds the panel. */
  const SELF_KEY = "mw-self-update-build";
  /* One attempt per session. A stored flag is not trusted: an earlier build
   * wrote it before the replacement had actually worked, which left a panel
   * that said "installing" on every launch and never changed. The real
   * condition is VERSION vs the published version, checked each launch. */
  let selfTrying = false;

  /* The panel is usually a source in the game's own store, not in MW_STORE.
   * Picking the wrong one removes nothing and adds a duplicate copy that
   * bails out because a panel is already running. Use whichever store
   * actually holds our own source id. */
  const selfStore = () => {
    const stores = [window.MOD_SOURCES, window.MW_STORE].filter((s) => s && s.list);
    if (selfSourceId) {
      const owner = stores.find((s) => {
        try { return s.list().some((m) => m && m.id === selfSourceId); } catch { return false; }
      });
      if (owner) return owner;
    }
    return window.MOD_SOURCES || window.MW_STORE || null;
  };

  async function selfUpdate(published) {
    if (selfTrying) return;
    selfTrying = true;
    const store = selfStore();
    try {
      if (!selfSourceId || !store || !store.addFile) {
        tell("Workshop update", "A newer workshop is out. Open " + PANEL_FILE + " in a browser and re-add the file under Settings \u2192 Custom Mod Sources.");
        return;
      }
      const origin = ORIGIN;
      const res = await fetch(origin + PANEL_FILE + "?v=" + published, { cache: "no-store" });
      if (!res.ok) throw new Error("the file answered with " + res.status);
      const text = await res.text();
      if (!text.trim()) throw new Error("the new file is empty");
      // the index can report a version before the new file is served. Do not
      // replace a good install with the same old build.
      const marker = "const VERSION = " + published + ";";
      if (!text.includes(marker)) throw new Error("the published file is still v" + VERSION + "; try again after the deploy finishes");
      const name = selfSourceName;
      await store.remove(selfSourceId);
      // the game may not fire off() on removal, and the new copy refuses to
      // start while a panel global exists. Shut this one down explicitly.
      try { if (window.MOD_WORKSHOP === API) destroyUI(); } catch {}
      // an earlier version may have left a duplicate copy behind (in either
      // store); drop it so only one panel can ever run
      [window.MOD_SOURCES, window.MW_STORE].filter((s) => s && s.list && s.remove).forEach((s) => {
        try {
          (s.list() || [])
            .filter((m) => m && m.name === name && m.id !== selfSourceId)
            .forEach((m) => { s.remove(m.id); });
        } catch {}
      });
      const id = await store.addFile(name, payloadFor(store, text));
      if (!id) throw new Error("the game refused to store the new file");
      await store.toggle(id, true);
      // only remember success: a failed attempt must be retried next launch
      try { localStorage.setItem(SELF_KEY, String(published)); } catch {}
      tell("Workshop updated", "Mod Workshop+ v" + published + " is running.");
    } catch (e) {
      try { localStorage.removeItem(SELF_KEY); } catch {}
      S.workshopUpdateError = String((e && e.message) || e);
      if (isOpen()) renderList();
      tell("Workshop update failed", "Open " + PANEL_FILE + " in a browser and re-add it under Settings \u2192 Custom Mod Sources: " + String((e && e.message) || e));
    }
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

  /* A tracked mod may live in either store: new installs go to MW_STORE,
   * older ones are in the game's own sources. Update the one that holds it. */
  const storeWith = (srcId) => {
    const stores = [window.MW_STORE, window.MOD_SOURCES].filter((s) => s && s.list);
    if (srcId) {
      const owner = stores.find((s) => {
        try { return s.list().some((m) => m && m.id === srcId); } catch { return false; }
      });
      if (owner) return owner;
    }
    return api();
  };

  async function applyUpdate(rec, fresh) {
    const oldStore = storeWith(rec.srcId);
    if (!oldStore || !oldStore.addFile) throw new Error("this build has no Custom Mod Sources screen");
    // download first: removing the old copy before a failed fetch would leave
    // the player with no mod at all
    const res = await fetch(fresh.file, { cache: "no-store" });
    if (!res.ok) throw new Error("the file answered with " + res.status + ".");
    const text = await res.text();
    if (!text.trim()) throw new Error("the new file is empty");
    // a small mod moves to the game's store so the Mod Loader lists it
    const target = preferredStore(text) || oldStore;
    const old = (oldStore.list() || []).find((m) => m && (m.id === rec.srcId || m.name === rec.name));
    if (old) await oldStore.remove(old.id);
    const added = await addToStore(text, fresh.name);
    if (!added.id) throw new Error("the game could not store the new file");
    await added.store.toggle(added.id, true);
    return { srcId: added.id };
  }


  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => "&" + { "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" }[c] + ";");
  const safeFile = (url) => (/^https:\/\//i.test(String(url || "")) ? String(url) : "");
  const FALLBACK_ICON =
    "data:image/svg+xml;utf8," +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><rect width="36" height="36" rx="8" fill="#242429"/><path d="M12 18h12M18 12v12" stroke="#9aa0a8" stroke-width="2" stroke-linecap="round"/></svg>');
  const iconSrc = (m) => (safeFile(m.icon) ? safeFile(m.icon) : FALLBACK_ICON);

  /* ------------------------------------------------------------ the game */

  /* Prefer the workshop's own IndexedDB store: it keeps mods as Blobs, so a
 * 40 MB mod can be installed in game. Fall back to the game's store. */
  const api = () => window.MW_STORE || window.MOD_SOURCES;
  /* MW_STORE takes a Blob or text; the game's store takes base64. */
  const payloadFor = (store, text) =>
    (store === window.MW_STORE ? text : b64(new TextEncoder().encode(text)));
  const addPayload = (text) => payloadFor(api(), text);

  /* The game's own store is the one the Mod Loader lists, so anything that
   * fits there should live there. It holds base64 in localStorage, which is
   * far too small for a 40 MB mod: small files go to the game for visibility,
   * big ones stay in the workshop's IndexedDB store. */
  const GAME_STORE_MAX = 1024 * 1024;
  const gameStoreApi = () => (window.MOD_SOURCES && window.MOD_SOURCES.addFile ? window.MOD_SOURCES : null);
  const preferredStore = (text) => {
    const game = gameStoreApi();
    if (game && String(text).length <= GAME_STORE_MAX) return game;
    return window.MW_STORE || game || window.MOD_SOURCES;
  };

  /* Add to the chosen store, falling back to the workshop store when the
   * game store refuses (usually a full localStorage quota). */
  async function addToStore(text, name) {
    let store = preferredStore(text);
    if (!store || !store.addFile) return { store: null, id: null };
    let id = null;
    try { id = await store.addFile(name, payloadFor(store, text)); } catch {}
    if (!id && store !== window.MW_STORE && window.MW_STORE && window.MW_STORE.addFile) {
      store = window.MW_STORE;
      try { id = await store.addFile(name, payloadFor(store, text)); } catch {}
    }
    return { store, id };
  }
  /* Older installs live in the game's store and newer ones in MW_STORE, so
   * both have to be searched or a mod looks missing and installs twice. */
  const gameList = () => {
    const out = [];
    [window.MOD_SOURCES, window.MW_STORE].filter((s) => s && s.list).forEach((s) => {
      try {
        (s.list() || []).forEach((m) => {
          if (m && !out.some((x) => x.id === m.id)) out.push(m);
        });
      } catch {}
    });
    return out;
  };
  /* A creator may change only the display name, so names are no longer a safe
   * match key. The workshop id and the stored source id are stable. */
  const installedFor = (m) => {
    const list = gameList();
    if (!list.length) return null;
    const rec = tracked().find((x) => x && x.id === m.id);
    if (rec) {
      if (rec.srcId) {
        const byId = list.find((x) => x && x.id === rec.srcId);
        if (byId) return byId;
      }
      if (rec.name) {
        const byName = list.find((x) => x && x.name === rec.name);
        if (byName) return byName;
      }
    }
    return list.find((x) => x && x.name === m.name) || null;
  };
  const isInstalled = (m) => !!installedFor(m);
  const loaderMissing = () => !!document.getElementById("mwFab") && !window.MOD_SOURCES && !window.MW_STORE;

  const b64 = (bytes) => {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  };

  /* ---------------------------------------------------------------- ui */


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

  let fab, panel, panelBody, panelTitle, open_ = false;

  const el = (tag, style, props) => {
    const e = document.createElement(tag);
    if (style) Object.assign(e.style, style);
    for (const k in props || {}) e[k] = props[k];
    return e;
  };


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
    if (document.getElementById("mwFab")) return true;
    fab = el("button", {
      position: "fixed", zIndex: 2147483000, right: "62px", bottom: "90px",
      width: FAB_SIZE + "px", height: FAB_SIZE + "px", borderRadius: "50%",
      border: "none", background: "#222", color: "#fff", fontSize: "22px",
      lineHeight: FAB_SIZE + "px", textAlign: "center", padding: "0",
      cursor: "grab", boxShadow: "0 2px 10px rgba(0,0,0,.45)",
      touchAction: "none", userSelect: "none",
    }, { id: "mwFab", type: "button", textContent: "\u{1F9E9}" });
    fab.setAttribute("aria-label", "Mod Workshop");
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
    return true;
  }

  function destroyUI() {
    if (fab) fab.remove();
    if (panel) panel.remove();
    fab = panel = panelBody = panelTitle = null;
    open_ = false;
    // let the fresh copy of this file take over the global
    try { delete window.MOD_WORKSHOP; } catch {}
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
    setOpen(open);
  }

  function setOpen(open) {
    open_ = open;
    // read the button's spot before hiding it: a hidden element has no rect
    const r = open && fab ? fab.getBoundingClientRect() : null;
    panel.style.display = open ? "flex" : "none";
    if (fab) fab.style.display = open ? "none" : "";
    if (open) {
      if (r) positionPanel(r.left, r.top);
      else positionPanel(innerWidth - 70, innerHeight - 130);
      if (S.view === "detail" && S.currentId) renderDetail(S.currentId);
      else if (!S.mods && !S.loading && !S.error) loadIndex();
      else renderList();
      crossGamePopup();
    }
  }

  async function loadIndex() {
    S.loading = true; S.error = null; renderList();
    try {
      const res = await fetch(INDEX_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error("The index answered with " + res.status + ".");
      const data = await res.json();
      const all = Array.isArray(data && data.mods) ? data.mods : [];
      // Show every mod, whichever game it was tagged for. A mod written for the
// other build often works here, so the player decides, with a warning below.
      const mine = all.filter((m) => m && m.id && m.name && safeFile(m.file));
      S.mods = mine;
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
      parts.push('<div class="mwp-notice" style="padding:9px;margin-bottom:6px;border-radius:7px;background:rgba(226,64,31,.18);font-size:11px;line-height:1.45">' +
        (S.workshopUpdateError
          ? "Mod Workshop+ could not update itself: " + esc(S.workshopUpdateError) +
            '<a href="' + esc(ORIGIN + PANEL_FILE) + '" target="_blank" rel="noopener" style="display:block;margin-top:6px;color:#ffb4a4">Open the new file</a> and add it again in Settings \u2192 Custom Mod Sources.'
          : "A newer Mod Workshop+ is available. Installing it now from the workshop site.") +
        "</div>");
    }
    if (S.updates && S.updates.length) {
      parts.push('<div class="mwp-notice" style="padding:9px;margin-bottom:6px;border-radius:7px;background:rgba(51,178,73,.16);font-size:11px;line-height:1.45">' +
        S.updates.length + " mod update" + (S.updates.length === 1 ? "" : "s") + ": " +
        esc(S.updates.map((x) => x.fresh.name + " " + showVer(x.fresh.version)).join(", ")) +
        '<button type="button" id="mwUpdateNow" style="display:block;margin-top:6px;padding:6px 8px;border:0;border-radius:6px;background:#33b249;color:#fff;font:inherit;cursor:pointer">Update now</button></div>');
    }


    if (loaderMissing()) {
      parts.push('<div style="padding:10px;font-size:12px;line-height:1.5">' +
        "This build has no Custom Mod Sources screen, so there is nothing to install into. " +
        "The workshop works on NaBlooLife Overhaul builds.</div>");
      paint(parts);
      return;
    }
    if (UNCONFIGURED) {
      parts.push('<div style="padding:10px;font-size:12px;line-height:1.5">' +
        "This workshop is not pointed at an index yet. Set DEFAULT_INDEX in Mod Workshop+.js to your " +
        "workshop address and reinstall the panel.</div>");
      paint(parts);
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
    paint(parts);
  }

  function paint(parts) {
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
      parts.push('<div class="mwp-notice" style="margin-top:12px;padding:9px;border-radius:7px;background:rgba(51,178,73,.15);font-size:12px;text-align:center">Installed. Switch it in Settings \u2192 Custom Mod Sources.</div>');
      parts.push('<button type="button" id="mwRemove" style="' + BTN_CSS + ';margin-top:10px;font-size:11px;opacity:.75;text-decoration:underline">Remove it from this device</button>');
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
    const rm = panelBody.querySelector("#mwRemove");
    if (rm) rm.onclick = () => remove(m);
    const ver = panelBody.querySelector("#mwVerify");
    if (ver) ver.onclick = () => verifyHash(m);
  }

  /* ------------------------------------------------------------ install */

  function flash(text) {
    const n = el("div", {
      position: "fixed", left: "50%", bottom: "20px", transform: "translateX(-50%)",
      background: "#222", color: "#fff", padding: "9px 14px", borderRadius: "8px",
      fontSize: "12px", zIndex: 2147483001, boxShadow: "0 2px 10px rgba(0,0,0,.45)",
      maxWidth: "80vw", textAlign: "center",
    }, { textContent: text });
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 2400);
  }

  async function install(m) {
    const file = safeFile(m.file);
    if (!file) return flash("That entry has no usable file link.");
    if (!api() || !api().addFile) return flash("This build has no Custom Mod Sources screen to install into.");
    if (isInstalled(m)) return flash("That mod is already installed.");
    flash("Downloading " + m.name + "...");
    try {
      const res = await fetch(file, { cache: "no-store" });
      if (!res.ok) throw new Error("The file answered with " + res.status + ".");
      const text = await res.text();
      if (!text.trim()) throw new Error("That file is empty.");
      const added = await addToStore(text, m.name);
      if (!added.id) return flash("The game could not store that mod. Storage may be full.");
      await added.store.toggle(added.id, true);
      renderDetail(m.id);
      track(m, { srcId: added.id });
      renderDetail(m.id);
      flash("Installed and switched on. " + (added.store === window.MW_STORE
        ? "It is kept in the workshop store because it is too large for the mod loader list."
        : "It is also listed in Settings \u2192 Custom Mod Sources."));
    } catch (e) {
      flash("Install failed: " + String((e && e.message) || e));
    }
  }

  async function remove(m) {
    const on = installedFor(m);
    if (!on) return flash("That mod is not on this device.");
    try {
      await storeWith(on.id).remove(on.id);
      renderDetail(m.id);
      flash("Removed. Anything it already changed stays until you reload the game.");
    } catch (e) {
      flash("Could not remove it: " + String((e && e.message) || e));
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

  /* ------------------------------------------------------- the mod itself */

  /* After taking over, move ourselves into the game's own store and remove
   * the stale entry, so the next launch loads a current panel first and no
   * takeover is needed. Best-effort: on failure the takeover still works. */
  async function healGameStore() {
    if (!tookOver) return;
    const game = window.MOD_SOURCES;
    if (!game || !game.addFile || !game.list) return;
    try {
      const list = game.list() || [];
      const old = list.find((m) => m && /mod workshop/i.test(m.name || ""));
      if (!old) return;
      const res = await fetch(ORIGIN + PANEL_FILE + "?v=" + VERSION, { cache: "no-store" });
      if (!res.ok) return;
      const text = await res.text();
      if (!text.includes("const VERSION = " + VERSION + ";")) return;
      const id = await game.addFile(old.name || "Mod Workshop+", b64(new TextEncoder().encode(text)));
      if (!id) return;
      game.toggle(id, true);
      await game.remove(old.id);
      // removing the old entry makes the game call its off(), which deletes
      // the global. Ours is the live panel, so put it back, including when
      // the game does that a moment later.
      window.MOD_WORKSHOP = API;
      [50, 300, 1000].forEach((ms) => setTimeout(() => {
        if (!window.MOD_WORKSHOP) window.MOD_WORKSHOP = API;
      }, ms));
    } catch {}
  }

  // Declared before register(): the game calls on() synchronously from
  // register(), so the global must exist by then.
  const API = {
    version: VERSION,
    open: () => setOpen(true),
    close: () => setOpen(false),
    reload: loadIndex,
    state: S,
    indexUrl: INDEX_URL,
    shutdown: () => destroyUI(),
  };
  window.MOD_WORKSHOP = API;

  // registered at the top level, the way the game's example mod does it
  const selfMod = {
    on() {
      window.MOD_WORKSHOP = API;
      if (window.MW_STORE) window.MW_STORE.boot();
      // Some WebViews register mods before <body> exists. Do not return false
      // there: the loader would never try again and the button would never
      // appear. Wait for the document instead.
      const start = () => {
        buildUI();
        loadIndex();
        healGameStore();
        console.log("[mw-fab] panel up, index at " + INDEX_URL);
      };
      if (!document.body && document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", start, { once: true });
      } else {
        start();
      }
      return true;
    },
    off() {
      destroyUI();
    },
  };

  if (window.MOD_SOURCES && MOD_SOURCES.register) {
    MOD_SOURCES.register(selfMod);
  } else {
    // no loader in this build: still show the panel, it just cannot install
    document.addEventListener("DOMContentLoaded", () => buildUI() || setOpen(false));
    if (document.readyState !== "loading") buildUI();
  }

})();