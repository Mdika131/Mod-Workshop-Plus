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

  const PANEL_W = 330;
  const PANEL_H = 560; // fixed so the panel does not grow with the mod list
  const FAB_SIZE = 48;
  const FAB_GAP = 10;

  const S = { mods: null, loading: false, error: null, query: "", category: "all", view: "list", tab: "browse", currentId: null, instQuery: "", offline: false };
  /* ------------------------------------------------------- auto updates */
  const VERSION = 20;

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
  const ICON_KEY = "mw-fab-hidden";
  const iconEnabled = () => {
    try { return localStorage.getItem(ICON_KEY) !== "1"; } catch { return true; }
  };
  const setIconEnabled = (on) => {
    try { localStorage.setItem(ICON_KEY, on ? "0" : "1"); } catch {}
    applyIcon();
  };
  const applyIcon = () => {
    if (!fab) return;
    fab.style.display = (open_ || !iconEnabled()) ? "none" : "";
  };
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

  let fab, panel, panelBody, panelTitle, panelClose, open_ = false;

  const el = (tag, style, props) => {
    const e = document.createElement(tag);
    if (style) Object.assign(e.style, style);
    for (const k in props || {}) e[k] = props[k];
    return e;
  };


  /* One dark surface, one hue, no gradients or glass. Scoped to the panel so
   * the game's own stylesheet cannot leak in. */
  /* taste-skill-ignore hairline shadow outlined-box: this is an app-screen
   * fragment drawn inside the game, not a page. Row rules and 1px borders are
   * allowed by app-screens.md §13, and the launcher is a floating control. */
  function ensureStyle() {
    if (document.getElementById("mwPlusStyle")) return;
    const s = document.createElement("style");
    s.id = "mwPlusStyle";
    s.textContent = [
      "#mwFab{position:fixed;z-index:2147483000;width:48px;height:48px;border-radius:50%;border:1px solid #b53213;background:#e2401f;color:#fff;display:flex;align-items:center;justify-content:center;cursor:grab;box-shadow:0 6px 18px rgba(0,0,0,.35);touch-action:none;user-select:none;padding:0}",
      "#mwFab:hover{background:#ea4a28}",
      "#mwFab:active{transform:scale(.96)}",
      "#mwFab svg{width:22px;height:22px;display:block}",
      "#mwFab:focus-visible{outline:2px solid #fff;outline-offset:2px}",
      "#mwPanel{--g:#111;--s:#1a1a1a;--b:#2e2e2e;--rule:#232323;--t:#fff;--m:#b4b4b4;--f:#949494;--a:#ff6a45;--pos:#3fc07a;--neg:#e5566f;position:fixed;z-index:2147483000;display:none;flex-direction:column;width:330px;max-width:calc(100vw - 24px);height:560px;max-height:78vh;background:#111;color:#fff;border:1px solid #2e2e2e;border-radius:12px;overflow:hidden;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.45}",
      "#mwPanel *,#mwPanel *::before,#mwPanel *::after{box-sizing:border-box}",
      "#mwHead{display:flex;align-items:center;gap:9px;padding:10px 8px 10px 12px;border-bottom:1px solid #232323;flex:none}",
      "#mwMark{width:20px;height:20px;color:#ff6a45;flex:none}",
      "#mwTitle{font-size:15px;font-weight:600;letter-spacing:-.01em;margin:0;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      "#mwVer{font-size:11px;color:#949494;font-variant-numeric:tabular-nums}",
      "#mwClose{all:unset;width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:8px;color:#b4b4b4;cursor:pointer;font-size:20px;line-height:1}",
      "#mwClose:hover{background:#222;color:#fff}",
      "#mwClose:focus-visible{outline:2px solid #ff6a45;outline-offset:1px}",
      "#mwTabs{display:flex;gap:18px;padding:0 12px;border-bottom:1px solid #232323;flex:none}",
      ".mw-tab{all:unset;padding:9px 0 8px;font-size:13px;color:#b4b4b4;cursor:pointer;border-bottom:2px solid transparent;margin-bottom:-1px}",
      ".mw-tab:hover{color:#fff}",
      ".mw-tab[aria-selected='true']{color:#fff;border-bottom-color:#ff6a45}",
      ".mw-tab:focus-visible{outline:2px solid #ff6a45;outline-offset:2px}",
      "#mwBody{flex:1;min-height:0;overflow-y:auto;padding:10px 12px 14px}",
      "#mwBody::-webkit-scrollbar{width:6px}",
      "#mwBody::-webkit-scrollbar-thumb{background:#333;border-radius:99px}",
      ".mw-search{width:100%;height:34px;padding:0 10px;border:1px solid #2e2e2e;border-radius:8px;background:#1a1a1a;color:#fff;font:inherit;font-size:13px}",
      ".mw-search::placeholder{color:#949494}",
      ".mw-search:focus{outline:none;border-color:#5a5a5a}",
      ".mw-chips{display:flex;gap:6px;overflow-x:auto;padding:8px 0 2px;scrollbar-width:none}",
      ".mw-chips::-webkit-scrollbar{display:none}",
      ".mw-chip{all:unset;flex:none;height:28px;padding:0 10px;border:1px solid #2e2e2e;border-radius:7px;background:#1a1a1a;color:#b4b4b4;font-size:12px;line-height:26px;cursor:pointer;text-transform:capitalize}",
      ".mw-chip:hover{color:#fff;border-color:#3a3a3a}",
      ".mw-chip[aria-pressed='true']{color:#fff;border-color:#ff6a45;background:#241512}",
      ".mw-chip:focus-visible{outline:2px solid #ff6a45;outline-offset:2px}",
      ".mw-list{display:flex;flex-direction:column}",
      ".mw-row{display:flex;align-items:center;gap:10px;width:100%;min-height:52px;padding:8px 2px;border:0;border-bottom:1px solid #232323;background:none;color:inherit;font:inherit;text-align:left}",
      "button.mw-row{cursor:pointer}",
      "button.mw-row:hover{background:#161616}",
      ".mw-row-open{all:unset;display:flex;align-items:center;gap:10px;flex:1;min-width:0}",
      "button.mw-row-open{cursor:pointer}",
      "button.mw-row-open:hover .mw-name{color:#fff}",
      "button.mw-row-open:focus-visible{outline:2px solid #ff6a45;outline-offset:-2px}",
      "div.mw-row-open{cursor:default}",
      "button.mw-row:focus-visible{outline:2px solid #ff6a45;outline-offset:-2px}",
      ".mw-row img{width:26px;height:26px;object-fit:contain;flex:none;border-radius:4px;background:#242424}",
      ".mw-row-main{flex:1;min-width:0}",
      ".mw-name{font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".mw-meta{font-size:11px;color:#949494;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}",
      ".mw-dot{display:inline-block;width:6px;height:6px;border-radius:50%;background:#3fc07a;margin-right:5px;vertical-align:1px}",
      ".mw-empty{padding:26px 8px;text-align:center;color:#949494;font-size:12px}",
      ".mw-notice{border:1px solid #2e2e2e;background:#1a1a1a;border-radius:8px;padding:9px 10px;font-size:11.5px;line-height:1.5;color:#b4b4b4;margin-bottom:8px}",
      ".mw-notice a{color:#ff6a45;text-decoration:none}",
      ".mw-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}",
      ".mw-btn{all:unset;display:inline-flex;align-items:center;justify-content:center;height:34px;padding:0 14px;border-radius:8px;font-size:12.5px;font-weight:600;cursor:pointer;text-align:center}",
      ".mw-btn-primary{background:#fff;color:#111}",
      ".mw-btn-primary:hover{background:#e8e8e8}",
      ".mw-btn-primary:focus-visible{outline:2px solid #ff6a45;outline-offset:2px}",
      ".mw-btn-quiet{border:1px solid #2e2e2e;color:#b4b4b4;background:transparent}",
      ".mw-btn-quiet:hover{color:#fff;border-color:#4a4a4a}",
      ".mw-btn-danger{border:1px solid #5a2b33;color:#e5566f;background:transparent}",
      ".mw-btn-danger:hover{background:#2a1418}",
      ".mw-btn[disabled]{opacity:.5;cursor:default}",
      ".mw-btn:focus-visible{outline:2px solid #ff6a45;outline-offset:2px}",
      ".mw-link{all:unset;color:#b4b4b4;font-size:12px;cursor:pointer;padding:4px 0}",
      ".mw-link:hover{color:#fff}",
      ".mw-link:focus-visible{outline:2px solid #ff6a45;outline-offset:2px}",
      ".mw-iconbtn{all:unset;width:34px;height:34px;display:flex;align-items:center;justify-content:center;border-radius:8px;color:#949494;cursor:pointer;flex:none}",
      ".mw-iconbtn:hover{color:#e5566f;background:#221316}",
      ".mw-iconbtn:focus-visible{outline:2px solid #ff6a45;outline-offset:1px}",
      ".mw-iconbtn svg{width:16px;height:16px}",
      ".mw-iconbtn{position:relative}",
      ".mw-iconbtn::before{content:'';position:absolute;inset:-5px}",
      ".mw-switch{all:unset;position:relative;width:36px;height:22px;border-radius:99px;background:#333;border:1px solid #444;flex:none;cursor:pointer;transition:background .15s}",
      ".mw-switch::after{content:'';position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s}",
      ".mw-switch[aria-checked='true']{background:#2a6f45;border-color:#3a8a58}",
      ".mw-switch[aria-checked='true']::after{transform:translateX(14px)}",
      ".mw-switch[disabled]{opacity:.45;cursor:default}",
      ".mw-switch::before{content:'';position:absolute;inset:-11px}",
      ".mw-switch:focus-visible{outline:2px solid #ff6a45;outline-offset:2px}",
      ".mw-setting{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:2px 0 10px;border-bottom:1px solid #232323;margin-bottom:4px}",
      ".mw-setting b{display:block;font-size:12.5px;font-weight:600}",
      ".mw-setting span{display:block;font-size:11px;color:#949494;margin-top:1px}",
      ".mw-detail-head{display:flex;gap:11px;align-items:flex-start;margin:6px 0 10px}",
      ".mw-detail-head img{width:40px;height:40px;object-fit:contain;border-radius:6px;background:#242424;flex:none}",
      ".mw-detail-name{font-size:17px;font-weight:600;letter-spacing:-.01em;line-height:1.25}",
      ".mw-section{font-size:11.5px;color:#949494;margin:14px 0 4px}",
      ".mw-desc{font-size:13px;line-height:1.55;color:#e8e8e8}",
      ".mw-kv{display:grid;grid-template-columns:auto 1fr;gap:3px 14px;font-size:12px;margin:0}",
      ".mw-kv dt{color:#949494}",
      ".mw-kv dd{margin:0;color:#e8e8e8;font-variant-numeric:tabular-nums;text-align:right}",
      ".mw-safety{font-size:11px;color:#949494;line-height:1.5;margin-top:14px;border-top:1px solid #232323;padding-top:10px}",
      ".mw-name{display:block}",
      ".mw-meta{display:block}",
      ".mw-bad{color:#e5566f}",
      ".mw-upd{color:#ff6a45;font-variant-numeric:tabular-nums}",
      ".mw-deprecated{padding:9px 12px;border-bottom:1px solid #232323;background:#1f1512;color:#ffb4a4;font-size:11.5px;line-height:1.5;flex:none}",
      ".mw-warn{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:22px;text-align:center;background:#111}",
      ".mw-warn h2{font-size:15px;font-weight:600;margin:0;color:#fff}",
      ".mw-warn p{font-size:12.5px;line-height:1.55;color:#b4b4b4;margin:0}",
      ".mw-warn .mw-btn{height:38px;padding:0 18px}",
    ].join("");
    (document.head || document.documentElement).appendChild(s);
  }

  const ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><path d="M17.25 13.5v7.5M13.5 17.25h7.5"/></svg>';
  const TRASH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>';

  function buildUI() {
    ensureStyle();
    if (document.getElementById("mwFab")) return true;
    fab = el("button", { position: "fixed", zIndex: 2147483000, right: "62px", bottom: "90px" },
      { id: "mwFab", type: "button" });
    fab.innerHTML = ICON_SVG;
    fab.setAttribute("aria-label", "Mod Workshop");
    const pos = savedPos();
    if (pos) {
      fab.style.left = pos.left + "px"; fab.style.top = pos.top + "px";
      fab.style.right = "auto"; fab.style.bottom = "auto";
    }

    panel = el("div", {
      position: "fixed", zIndex: 2147483000, right: "14px", bottom: "148px",
      display: "none",
    }, { id: "mwPanel" });
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Mod Workshop");
    document.addEventListener("keydown", (e) => {
      if (!panel || panel.style.display === "none") return;
      if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
    }, true);

    const header = el("div", {}, { id: "mwHead" });
    const mark = el("span", {}, { id: "mwMark" });
    mark.innerHTML = ICON_SVG;
    panelTitle = el("h1", {}, { id: "mwTitle", textContent: "Mod Workshop+" });
    const verEl = el("span", {}, { id: "mwVer", textContent: "v" + VERSION });
    const closeBtn = el("button", {}, { id: "mwClose", type: "button", textContent: "\u00D7" });
    closeBtn.setAttribute("aria-label", "Close");
    closeBtn.onclick = () => togglePanel(false);
    panelClose = closeBtn;
    header.appendChild(mark);
    header.appendChild(panelTitle);
    header.appendChild(verEl);
    header.appendChild(closeBtn);

    const tabs = el("div", {}, { id: "mwTabs" });
    const tabBrowse = el("button", {}, { type: "button", className: "mw-tab", textContent: "Browse" });
    const tabInstalled = el("button", {}, { type: "button", className: "mw-tab", textContent: "Installed" });
    tabBrowse.dataset.tab = "browse";
    tabInstalled.dataset.tab = "installed";
    tabBrowse.setAttribute("role", "tab");
    tabInstalled.setAttribute("role", "tab");
    tabBrowse.onclick = () => setTab("browse");
    tabInstalled.onclick = () => setTab("installed");
    tabs.appendChild(tabBrowse);
    tabs.appendChild(tabInstalled);

    panelBody = el("div", {}, { id: "mwBody" });
    const deprecation = el("div", {}, {
      id: "mwDeprecated",
      className: "mw-deprecated",
      textContent: "Deprecated. The game now has an official Workshop; use that for new mods. This panel still works for now.",
    });
    panel.appendChild(header);
    panel.appendChild(tabs);
    panel.appendChild(deprecation);
    panel.appendChild(panelBody);
    document.body.appendChild(panel);
    document.body.appendChild(fab);
    applyIcon();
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
    fab = panel = panelBody = panelTitle = panelClose = null;
    open_ = false;
    // let the fresh copy of this file take over the global
    try { delete window.MOD_WORKSHOP; } catch {}
  }

  function positionPanel(fabLeft, fabTop) {
    // the panel is fixed height now; a hidden element reports 0, so fall back
    // to the configured height, capped the same way the CSS caps it
    const panelH = Math.min(PANEL_H, Math.round(innerHeight * 0.78));
    const panelW = Math.min(PANEL_W, innerWidth - 24);
    let top = fabTop - panelH - FAB_GAP;
    if (top < 4) top = fabTop + FAB_SIZE + FAB_GAP;
    if (top + panelH > innerHeight - 4) top = Math.max(4, innerHeight - panelH - 4);
    const left = Math.max(4, Math.min(innerWidth - panelW - 4, fabLeft));
    panel.style.left = left + "px"; panel.style.top = top + "px";
    panel.style.right = "auto"; panel.style.bottom = "auto";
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
    applyIcon();
    if (open) {
      if (r) positionPanel(r.left, r.top);
      else positionPanel(innerWidth - 70, innerHeight - 130);
      if (S.view === "detail" && S.currentId) renderDetail(S.currentId);
      else if (!S.mods && !S.loading && !S.error) loadIndex();
      else renderList();
      if (panelClose) panelClose.focus({ preventScroll: true });
    } else if (fab) {
      fab.focus({ preventScroll: true });
    }
  }

  /* ------------------------------------------------------- main menu row */
  /* The game's Mods section is ordered 1 Verified Mods, 2 Content Packs,
   * 3 Custom Mod Sources. This is 4, and it is re-inserted whenever the
   * menu is rebuilt, the same way the other mod screens do it. */
  function hookMenu() {
    if (window.__mwMenuHooked) return;
    if (typeof openMainMenu !== "function" || typeof sList === "undefined" || !sList) return;
    if (!window.MOD_SWITCH || typeof MOD_SWITCH.menuRow !== "function") return;
    const orig = openMainMenu;
    openMainMenu = function () {
      const r = orig.apply(this, arguments);
      try {
        MOD_SWITCH.menuRow("mwRow", 4, "Mod Workshop+", "Deprecated. Open the panel or hide its button", () => {
          if (window.__mwMenu) window.__mwMenu.openMenu();
        });
      } catch {}
      return r;
    };
    window.__mwMenuHooked = true;
  }

  function openWorkshopMenu() {
    if (typeof sList === "undefined" || !sList) return;
    try { if (typeof play === "function") play("choice"); } catch {}
    try {
      sTitle.textContent = "MOD WORKSHOP+";
      sSub.style.display = "none";
      sBack.innerHTML = typeof BACK_ICON !== "undefined" ? BACK_ICON : "&larr;";
      sBack.onclick = () => { if (typeof openMainMenu === "function") openMainMenu(); };
    } catch {}

    const on = iconEnabled();
    sList.innerHTML =
      '<div class="mm-foot" style="padding:8px 14px;text-align:left">Deprecated. The game now has an official Workshop. These controls still work for now.</div>' +
      '<div class="sec">Workshop</div>' +
      '<div class="row" id="mwSetIcon"><img src="ui/gear.png"><div class="t"><b>Floating button</b>' +
      '<span id="mwIconState">' + (on ? "Shown on the game screen" : "Hidden; open the workshop here") + "</span></div>" +
      '<input id="mwIconCheck" type="checkbox" ' + (on ? "checked" : "") +
      ' style="width:22px;height:22px;margin-right:10px;accent-color:#e2401f"></div>' +
      '<div class="row" id="mwOpenPanel"><img src="ui/gear.png"><div class="t"><b>Open Mod Workshop+</b>' +
      "<span>Browse and manage mods without the floating button</span></div>" +
      (typeof CHEV !== "undefined" ? CHEV : "") + "</div>";

    const row = document.getElementById("mwSetIcon");
    const chk = document.getElementById("mwIconCheck");
    const state = document.getElementById("mwIconState");
    const sync = () => {
      if (!chk || !state) return;
      chk.checked = iconEnabled();
      state.textContent = chk.checked ? "Shown on the game screen" : "Hidden; open the workshop here";
    };
    if (row && chk) {
      row.onclick = (e) => {
        if (e.target === chk) return;
        setIconEnabled(!iconEnabled());
        sync();
      };
      chk.onclick = (e) => e.stopPropagation();
      chk.onchange = () => {
        setIconEnabled(chk.checked);
        sync();
      };
    }
    const open = document.getElementById("mwOpenPanel");
    if (open) open.onclick = () => { if (window.MOD_WORKSHOP) window.MOD_WORKSHOP.open(); };
  }

  window.__mwMenu = {
    openMenu: openWorkshopMenu,
    openPanel: () => { if (window.MOD_WORKSHOP) window.MOD_WORKSHOP.open(); },
    iconEnabled,
    setIconEnabled,
  };

  const INDEX_CACHE = "mw-index-cache-v1";

  async function loadIndex() {
    S.loading = true; S.error = null; renderList();
    try {
      const res = await fetch(INDEX_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error("The index answered with " + res.status + ".");
      const data = await res.json();
      const all = Array.isArray(data && data.mods) ? data.mods : [];
      // Show every mod, whichever game it was tagged for. A mod written for the
      // other build often works here, so the player decides.
      const mine = all.filter((m) => m && m.id && m.name && safeFile(m.file));
      S.mods = mine;
      S.offline = false;
      // keep the last good list so an offline launch can still be read
      try {
        const raw = JSON.stringify({ at: Date.now(), data });
        if (raw.length < 200000) localStorage.setItem(INDEX_CACHE, raw);
      } catch {}
      checkUpdates(data, applyUpdate);
    } catch (e) {
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(INDEX_CACHE) || "null"); } catch {}
      const all = cached && cached.data && Array.isArray(cached.data.mods) ? cached.data.mods : null;
      if (all) {
        S.mods = all.filter((m) => m && m.id && m.name && safeFile(m.file));
        S.offline = true;
        S.error = null;
      } else {
        S.error = String((e && e.message) || e) || "Unknown error.";
        S.mods = null;
      }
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

  const fmtSize = (n) => (!n ? "" : n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  const switchHtml = (id, on, label) =>
    '<button type="button" class="mw-switch" id="' + esc(id) + '" role="switch" aria-checked="' + (on ? "true" : "false") + '" aria-label="' + esc(label) + '"></button>';

  function setTab(tab) {
    S.tab = tab;
    S.view = "list";
    renderList();
  }

  function renderList() {
    if (!panelBody) return;
    document.querySelectorAll("#mwTabs .mw-tab").forEach((b) => {
      b.setAttribute("aria-selected", String(b.dataset.tab === S.tab));
    });
    if (S.tab === "installed") renderInstalled();
    else renderBrowse();
  }

  function renderBrowse() {
    panelTitle.textContent = "Mod Workshop+";
    const parts = [];
    parts.push('<input id="mwSearch" class="mw-search" placeholder="Search mods" spellcheck="false" autocomplete="off" value="' + esc(S.query) + '">');
    if (S.offline) {
      parts.push('<div class="mw-notice" style="margin-top:8px">Offline. Showing the last saved list; installing needs a connection.</div>');
    }
    parts.push('<div class="mw-notice" style="margin-top:8px">Classic mods are listed too. Some still work on Overhaul, but nothing here checks that.</div>');

    if (S.workshopUpdate) {
      parts.push('<div class="mw-notice" style="margin-top:8px">' +
        (S.workshopUpdateError
          ? "The workshop could not update itself: " + esc(S.workshopUpdateError) +
            '<a href="' + esc(ORIGIN + PANEL_FILE) + '" target="_blank" rel="noopener" style="display:block;margin-top:4px">Open the new file</a>'
          : "A newer Mod Workshop+ is installing now.") +
        "</div>");
    }
    if (S.updates && S.updates.length) {
      parts.push('<div class="mw-notice" style="margin-top:8px">' +
        S.updates.length + " mod update" + (S.updates.length === 1 ? "" : "s") + ": " +
        esc(S.updates.map((x) => x.fresh.name + " " + showVer(x.fresh.version)).join(", ")) +
        '<div class="mw-actions"><button type="button" id="mwUpdateNow" class="mw-btn mw-btn-quiet">Update now</button></div></div>');
    }

    if (loaderMissing()) {
      parts.push('<div class="mw-empty">This build has no Custom Mod Sources screen, so there is nothing to install into. The workshop works on NaBlooLife Overhaul builds.</div>');
      paint(parts);
      return;
    }
    if (UNCONFIGURED) {
      parts.push('<div class="mw-empty">This workshop is not pointed at an index yet. Set DEFAULT_INDEX in Mod Workshop+.js to your workshop address and reinstall the panel.</div>');
      paint(parts);
      return;
    }
    if (S.mods) {
      const cats = ["all", ...new Set(S.mods.map((m) => m.category || "other"))];
      parts.push('<div class="mw-chips">');
      cats.forEach((c) => {
        parts.push('<button type="button" class="mw-chip" data-cat="' + esc(c) + '" aria-pressed="' + (S.category === c ? "true" : "false") + '">' + esc(c) + "</button>");
      });
      parts.push("</div>");
    }
    if (S.loading) {
      parts.push('<div class="mw-empty">Loading mods...</div>');
    } else if (S.error) {
      parts.push('<div class="mw-empty">Could not reach the workshop. ' + esc(S.error) +
        '<div class="mw-actions" style="justify-content:center"><button type="button" id="mwRetry" class="mw-btn mw-btn-quiet">Try again</button></div></div>');
    } else {
      const list = filtered();
      if (!list.length) {
        parts.push('<div class="mw-empty">' + (S.query || S.category !== "all" ? "No mods match." : "The workshop is empty.") + "</div>");
      } else {
        parts.push('<div class="mw-list">');
        list.forEach((m) => {
          const on = isInstalled(m);
          parts.push('<button type="button" class="mw-row" data-open="' + esc(m.id) + '">' +
            '<img src="' + esc(iconSrc(m)) + '" alt="" onerror="this.onerror=null;this.src=\'' + FALLBACK_ICON + '\'">' +
            '<span class="mw-row-main">' +
            '<span class="mw-name">' + esc(m.name) + '</span>' +
            '<span class="mw-meta">' + (on ? '<span class="mw-dot"></span>' : "") +
            esc(m.author || "Unknown") + " · " + esc(m.game === "nabloolife-overhaul" ? "Overhaul" : "Classic") + " · " + esc(m.category || "other") +
            '</span></span></button>');
        });
        parts.push("</div>");
      }
    }
    parts.push('<div class="mw-safety">Mods are plain .js files that run with the same power as the game. Nobody here checks them for safety. Only install code from people you trust. Classic mods are still listed; some work on Overhaul, but that is not checked.</div>');
    paint(parts);
  }

  function installedRows() {
    const out = [];
    [["game", window.MOD_SOURCES], ["large", window.MW_STORE]].forEach(([kind, store]) => {
      if (!store || !store.list) return;
      let list = [];
      try { list = store.list() || []; } catch {}
      list.forEach((m) => {
        if (!m || !m.id) return;
        if (out.some((x) => x.store === store && x.id === m.id)) return;
        out.push({
          kind, store, id: m.id,
          name: m.name || "Mod",
          on: typeof store.isOn === "function" ? !!store.isOn(m.id) : m.on !== false,
          size: Number(m.size) || 0,
          failure: m.failure ? String(m.failure) : "",
          self: m.id === selfSourceId,
        });
      });
    });
    return out;
  }

  const rowStatus = (r) => (r.failure ? "Failed" : r.on ? "On" : "Off");

  function renderInstalled() {
    panelTitle.textContent = "Mod Workshop+";
    const rows = installedRows();
    const q = S.instQuery.trim().toLowerCase();
    const shown = q ? rows.filter((r) => (r.name + " " + (r.failure || "")).toLowerCase().includes(q)) : rows;
    const big = rows.filter((r) => r.kind === "large").length;
    const parts = [];
    parts.push('<div class="mw-setting"><div><b>Auto-update</b><span>Install new versions when the panel loads.</span></div>' +
      switchHtml("mwAuto", autoOn(), "Auto-update") + "</div>");
    parts.push('<div class="mw-section">' + rows.length + " installed" + (big ? " · " + big + " in the workshop store" : "") + "</div>");
    parts.push('<input id="mwInstSearch" class="mw-search" placeholder="Search installed" spellcheck="false" autocomplete="off" value="' + esc(S.instQuery) + '">');
    if (!rows.length) {
      parts.push('<div class="mw-empty">Nothing installed through the workshop yet. Mods you install from Browse show up here.</div>');
    } else if (!shown.length) {
      parts.push('<div class="mw-empty">No installed mod matches that search.</div>');
    } else {
      parts.push('<div class="mw-list" id="mwInstalled">');
      shown.forEach((r) => {
        const i = rows.indexOf(r);
        // tracked records carry the workshop id, so a renamed mod still opens
        const rec = tracked().find((x) => x && x.srcId === r.id);
        const meta = rec
          ? (S.mods || []).find((m) => m.id === rec.id)
          : (S.mods || []).find((m) => m && m.name === r.name);
        const bits = [];
        if (r.self) bits.push("This panel");
        if (r.kind === "large") bits.push("Workshop store");
        if (r.size) bits.push(fmtSize(r.size));
        const status = rowStatus(r);
        const upd = meta && rec && newer(meta, rec) ? '<span class="mw-upd">Update ' + esc(showVer(meta.version)) + "</span>" : "";
        const inner = '<img src="' + esc(meta ? iconSrc(meta) : FALLBACK_ICON) + '" alt="" onerror="this.onerror=null;this.src=\'' + FALLBACK_ICON + '\'">' +
          '<div class="mw-row-main"><div class="mw-name">' + esc(r.name) + '</div>' +
          '<div class="mw-meta">' + (status === "On" ? '<span class="mw-dot"></span>' : "") +
          '<span class="' + (status === "Failed" ? "mw-bad" : "") + '">' + esc(status) + "</span>" +
          (bits.length ? " · " + esc(bits.join(" · ")) : "") +
          (upd ? " · " + upd : "") + "</div></div>";
        parts.push('<div class="mw-row">' +
          (meta
            ? '<button type="button" class="mw-row-open" data-open="' + esc(meta.id) + '">' + inner + "</button>"
            : '<div class="mw-row-open">' + inner + "</div>") +
          '<button type="button" class="mw-switch" role="switch" data-toggle="' + i + '" aria-checked="' + (r.on ? "true" : "false") + '" aria-label="Turn ' + (r.on ? "off " : "on ") + esc(r.name) + '"' + (r.self ? " disabled" : "") + "></button>" +
          '<button type="button" class="mw-iconbtn" data-remove="' + i + '" aria-label="Remove ' + esc(r.name) + '"' + (r.self ? " disabled" : "") + ">" + TRASH_SVG + "</button>" +
          "</div>");
      });
      parts.push("</div>");
    }
    parts.push('<div class="mw-safety">Switching off stops the mod now; some mods need a reload to fully stop their effects. Mods kept in the workshop store are too large for the game\'s own list but load the same way.</div>');
    paint(parts, rows);
  }

  function paint(parts, rows) {
    panelBody.innerHTML = parts.join("");
    bindListEvents(rows);
  }

  function bindListEvents(rows) {
    const q = panelBody.querySelector("#mwSearch");
    if (q) {
      q.oninput = () => {
        S.query = q.value;
        renderList();
        const nq = panelBody.querySelector("#mwSearch");
        if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }
      };
    }
    const iq = panelBody.querySelector("#mwInstSearch");
    if (iq) {
      iq.oninput = () => {
        S.instQuery = iq.value;
        renderInstalled();
        const nq = panelBody.querySelector("#mwInstSearch");
        if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); }
      };
    }
    panelBody.querySelectorAll("[data-cat]").forEach((b) => { b.onclick = () => { S.category = b.dataset.cat; renderList(); }; });
    panelBody.querySelectorAll("[data-open]").forEach((b) => { b.onclick = () => { S.view = "detail"; S.currentId = b.dataset.open; renderDetail(S.currentId); }; });
    const r = panelBody.querySelector("#mwRetry");
    const un = panelBody.querySelector("#mwUpdateNow");
    if (un) un.onclick = () => applyUpdates();
    if (r) r.onclick = () => loadIndex();

    const auto = panelBody.querySelector("#mwAuto");
    if (auto) auto.onclick = () => { setAuto(!autoOn()); renderList(); };

    if (rows) {
      panelBody.querySelectorAll("[data-toggle]").forEach((b) => {
        const row = rows[Number(b.dataset.toggle)];
        if (!row) return;
        b.onclick = () => toggleInstalled(row, !row.on, b);
      });
      panelBody.querySelectorAll("[data-remove]").forEach((b) => {
        const row = rows[Number(b.dataset.remove)];
        if (!row) return;
        b.onclick = () => removeInstalled(row);
      });
    }
  }

  async function toggleInstalled(row, next, btn) {
    if (row.self) return flash("This is the workshop panel itself. Switch it in Settings \u2192 Custom Mod Sources.");
    if (btn) btn.disabled = true;
    try {
      const res = await row.store.toggle(row.id, next);
      if (res === "failed") flash("Could not switch it on. " + (row.failure || "Try a reload."));
      else if (res === "reload") flash("Saved. Reload the game to fully stop it.");
      else if (res === "auto") flash("Switched off. Some of its changes may need a reload.");
      const after = installedRows().find((r) => r.store === row.store && r.id === row.id);
      if (after && after.on !== next) flash("The game did not change that mod's state.");
    } catch (e) {
      flash("Could not switch it: " + String((e && e.message) || e));
    }
    renderList();
  }

  async function removeInstalled(row) {
    if (row.self) return flash("Remove the workshop from Settings \u2192 Custom Mod Sources.");
    if (!window.confirm("Remove " + row.name + " from this device?")) return;
    try {
      await row.store.remove(row.id);
      flash("Removed " + row.name + ".");
    } catch (e) {
      flash("Could not remove it: " + String((e && e.message) || e));
    }
    renderList();
  }


  function renderDetail(id) {
    if (!panelBody) return;
    const m = (S.mods || []).find((x) => x.id === id);
    if (!m) { S.view = "list"; return renderList(); }
    panelTitle.textContent = "Mod Workshop+";
    const on = installedFor(m);
    const parts = [];

    parts.push('<button type="button" id="mwBack" class="mw-link">\u2190 Back</button>');
    parts.push('<div class="mw-detail-head">' +
      '<img src="' + esc(iconSrc(m)) + '" alt="" onerror="this.onerror=null;this.src=\'' + FALLBACK_ICON + '\'">' +
      '<div style="min-width:0"><div class="mw-detail-name">' + esc(m.name) + '</div>' +
      '<div class="mw-meta">by ' + esc(m.author || "Unknown") + " · " + esc(m.game === "nabloolife-overhaul" ? "Overhaul" : "Classic") + '</div></div></div>');

    if (on) {
      const isOn = on.on !== false;
      parts.push('<div class="mw-setting" style="margin-top:10px"><div><b>Installed</b><span>Switch it off without removing it.</span></div>' +
        '<button type="button" class="mw-switch" id="mwDetailToggle" role="switch" aria-checked="' + (isOn ? "true" : "false") +
        '" aria-label="Turn ' + (isOn ? "off " : "on ") + esc(m.name) + '"></button></div>');
      parts.push('<div class="mw-actions"><button type="button" id="mwRemove" class="mw-btn mw-btn-danger">Remove from this device</button></div>');
    } else {
      parts.push('<div class="mw-actions"><button type="button" id="mwInstall" class="mw-btn mw-btn-primary">Install this mod</button></div>');
    }

    parts.push('<div class="mw-section">About</div>');
    parts.push('<div class="mw-desc">' + esc(m.description || "No description.") + '</div>');

    parts.push('<div class="mw-section">Details</div>');
    parts.push('<dl class="mw-kv">' +
      '<dt>Version</dt><dd>' + esc(showVer(m.version)) + '</dd>' +
      '<dt>Category</dt><dd>' + esc(m.category || "other") + '</dd>' +
      (m.updated ? '<dt>Updated</dt><dd>' + esc(m.updated) + '</dd>' : '') +
      (m.size ? '<dt>Size</dt><dd>' + esc(fmtSize(m.size)) + '</dd>' : '') +
      '</dl>');

    if (m.sha256) {
      parts.push('<div class="mw-actions"><button type="button" id="mwVerify" class="mw-btn mw-btn-quiet">Check the file matches its hash</button></div>');
      parts.push('<div id="mwVerifyOut" class="mw-meta" style="margin-top:6px;white-space:normal"></div>');
    }

    parts.push('<div class="mw-safety">Mods are plain .js files that run with the same power as the game: they can read and change your save. Nobody vouches for this file. Only install code from people you trust.</div>');

    panelBody.innerHTML = parts.join("");
    panelBody.scrollTop = 0;

    const back = panelBody.querySelector("#mwBack");
    if (back) back.onclick = () => { S.view = "list"; S.currentId = null; renderList(); };
    const inst = panelBody.querySelector("#mwInstall");
    if (inst) inst.onclick = () => install(m);
    const rm = panelBody.querySelector("#mwRemove");
    if (rm) rm.onclick = () => remove(m);
    const ver = panelBody.querySelector("#mwVerify");
    if (ver) ver.onclick = () => verifyHash(m, safeFile(m.file));
    const tg = panelBody.querySelector("#mwDetailToggle");
    if (tg && on) {
      tg.onclick = async () => {
        const row = installedRows().find((r) => r.id === on.id);
        if (!row) return renderDetail(id);
        await toggleInstalled(row, !row.on, tg);
        renderDetail(id);
      };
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
      try { hookMenu(); } catch {}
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