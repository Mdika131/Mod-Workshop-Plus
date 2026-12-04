/* Mod Workshop+ storage backend for NaBlooLife Overhaul.
 *
 * The game's own Custom Mod Sources keeps mod text as base64 in localStorage,
 * which cannot hold a large mod. This module keeps each mod as a Blob in
 * IndexedDB, injects it like any other mod, and owns enable/disable state.
 *
 * No UI lives here. The panel calls these functions through MOD_WORKSHOP.store.
 */
(() => {
  "use strict";
  if (window.MW_STORE) return;

  const DB = "mw-plus-mods";
  const STORE = "mods";
  const KEY = "list";

  let dbPromise = null;
  let cache = [];
  let queue = Promise.resolve();
  const urls = new Map();   // id -> blob URL
  const hooks = new Map();  // id -> { on, off, active }
  const started = new Set();
  const failures = new Map();

  const openDB = () =>
    dbPromise ||
    (dbPromise = new Promise((resolve, reject) => {
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.onblocked = () => reject(new Error("Close other game tabs and reload."));
      } catch (e) { reject(e); }
    }));

  const readDB = () =>
    openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          const r = db.transaction(STORE).objectStore(STORE).get(KEY);
          r.onsuccess = () => resolve(Array.isArray(r.result) ? r.result : []);
          r.onerror = () => reject(r.error);
        }),
    );

  /* Serialize read-modify-write so two installs cannot lose each other. */
  function mutate(fn) {
    const task = queue.catch(() => {}).then(
      () =>
        new Promise((resolve, reject) => {
          openDB()
            .then((db) => {
              const tx = db.transaction(STORE, "readwrite");
              const s = tx.objectStore(STORE);
              const get = s.get(KEY);
              let next, result;
              get.onsuccess = () => {
                try {
                  [next, result] = fn(Array.isArray(get.result) ? get.result : []);
                  s.put(next, KEY);
                } catch (e) { reject(e); tx.abort(); }
              };
              tx.oncomplete = () => { cache = next; resolve(result); };
              tx.onerror = tx.onabort = () => reject(tx.error || new Error("Storage transaction aborted."));
            })
            .catch(reject);
        }),
    );
    queue = task;
    return task;
  }

  const newId = () =>
    "mw:" + (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  const hasSwitch = () => {
    const s = window.MOD_SWITCH;
    return !!(s && ["watch", "begin", "end", "ignore", "set"].every((k) => typeof s[k] === "function"));
  };
  const switchCall = (method, ...args) => {
    try { return window.MOD_SWITCH[method](...args); } catch { return false; }
  };

  /* Capture on()/off() from mods we inject. The game's native register()
   * identifies a mod by document.currentScript.src, so we wrap it and route
   * any script whose src is one of ours into our own hooks. */
  function registerHook(id, mod) {
    if (!id || hooks.has(id)) return !!hooks && hooks.has(id);
    if (!mod || typeof mod.on !== "function" || typeof mod.off !== "function") return false;
    hooks.set(id, { on: () => mod.on(), off: () => mod.off(), active: false });
    if (hasSwitch()) switchCall("ignore", id);
    const rec = cache.find((x) => x.id === id);
    if (rec && rec.on !== false) activate(id, true);
    return true;
  }

  function patchRegister() {
    const native = window.MOD_SOURCES;
    if (!native || typeof native.register !== "function" || native.register.__mwStore) return;
    const original = native.register;
    const wrapped = function (mod) {
      const src = document.currentScript && document.currentScript.src;
      const id = src ? [...urls].find(([, u]) => u === src)?.[0] : null;
      if (id) return registerHook(id, mod);
      return original.apply(this, arguments);
    };
    wrapped.__mwStore = true;
    try { native.register = wrapped; } catch {}
  }

  function activate(id, on) {
    const h = hooks.get(id);
    if (!h || h.active === on) return false;
    try {
      on ? h.on() : h.off();
      h.active = on;
      failures.delete(id);
      return true;
    } catch (e) { failures.set(id, String(e && e.message ? e.message : e)); return false; }
  }

  function scriptURL(rec) {
    let url = urls.get(rec.id);
    if (url) return url;
    const prefix = "window.MW_STORE&&MW_STORE._begin(" + JSON.stringify(rec.id) + ");\n";
    const blob = rec.blob instanceof Blob ? rec.blob : new Blob([String(rec.code || "")], { type: "text/javascript" });
    url = URL.createObjectURL(new Blob([prefix, blob], { type: "text/javascript" }));
    urls.set(rec.id, url);
    return url;
  }

  function start(rec) {
    if (started.has(rec.id)) return true;
    started.add(rec.id);
    const src = scriptURL(rec);
    if (hasSwitch()) switchCall("watch", src, rec.id);
    const el = document.createElement("script");
    el.src = src;
    el.async = false;
    el.dataset.mwStore = rec.id;
    el.onload = () => { if (hasSwitch()) switchCall("end", rec.id); };
    el.onerror = () => {
      if (hasSwitch()) switchCall("end", rec.id);
      failures.set(rec.id, "The mod file could not be loaded.");
    };
    document.head.append(el);
    return true;
  }

  function list() {
    return cache.map((c) => ({
      id: c.id,
      name: c.name || "Mod",
      on: c.on !== false,
      src: urls.get(c.id) || "",
      size: c.blob ? c.blob.size : String(c.code || "").length,
      failure: failures.get(c.id) || null,
    }));
  }

  async function addFile(name, content) {
    if (!(content instanceof Blob) && typeof content !== "string") throw new Error("Expected a Blob or JavaScript text.");
    const blob = content instanceof Blob ? content : new Blob([content], { type: "text/javascript" });
    if (!blob.size) throw new Error("That mod file is empty.");
    const id = newId();
    await mutate((prev) => [[...prev, { id, kind: "file", name: String(name || "Mod"), blob, on: true, added: Date.now() }], id]);
    start(cache.find((x) => x.id === id));
    return id;
  }

  async function toggle(id, on) {
    const rec = cache.find((x) => x.id === id);
    if (!rec) return "failed";
    await mutate((prev) => [prev.map((x) => (x.id === id ? { ...x, on: !!on } : x)), true]);
    if (hooks.has(id)) return activate(id, on) ? (on ? "on" : "off") : "reload";
    if (on) start(rec);
    else if (hasSwitch()) switchCall("set", id, false);
    return on ? "on" : "auto";
  }

  async function remove(id) {
    const h = hooks.get(id);
    if (h && h.active) activate(id, false);
    await mutate((prev) => [prev.filter((x) => x.id !== id), true]);
    hooks.delete(id);
    failures.delete(id);
    const url = urls.get(id);
    if (url) { try { URL.revokeObjectURL(url); } catch {} urls.delete(id); }
    started.delete(id);
    document.querySelectorAll('script[data-mw-store="' + id + '"]').forEach((s) => s.remove());
  }

  async function boot() {
    patchRegister();
    try {
      cache = await readDB();
    } catch (e) {
      console.warn("[mw-store] could not open storage", e);
      return;
    }
    cache.forEach((rec) => {
      if (rec.on !== false) start(rec);
    });
  }

  function status(id) {
    const rec = cache.find((x) => x.id === id);
    if (!rec) return "Disabled";
    if (rec.on === false) return hooks.get(id) && hooks.get(id).active ? "Off after reload" : "Disabled";
    return failures.has(id) ? "Failed: " + failures.get(id) : "Enabled";
  }

  const api = {
    version: "1.0.0",
    list,
    addFile,
    toggle,
    remove,
    status,
    boot,
    register: registerHook,
    begins: new Set(),
    _begin(id) { api.begins.add(id); },
    ownsCurrentScript() {
      const src = document.currentScript && document.currentScript.src;
      return !!(src && [...urls].find(([, u]) => u === src));
    },
  };

  window.MW_STORE = api;
  /* The panel is a normal mod too. If it was loaded from one of our blob URLs
   * after a self-update, register its own hooks here. */
  if (api.ownsCurrentScript() && window.MOD_WORKSHOP && typeof window.MOD_WORKSHOP.selfRegister === "function") {
    window.MOD_WORKSHOP.selfRegister();
  }
})();