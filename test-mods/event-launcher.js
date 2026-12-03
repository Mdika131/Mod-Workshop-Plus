/* Event Launcher, a modding tool for NaBlooLife Overhaul.
 *
 * Reindexes every event pool the game exposes and lets you fire any one of them
 * immediately, without waiting for a birthday, a job, an age gate or an era
 * check. The list covers the life EVENTS pool, WORK_EVENTS, COWORKER_EVENTS,
 * DANGER_EVENTS and FEATURED. Each raw event is handed to the game's own
 * wrapper (workEvent, dangerEvent, featuredEvent) and then to openEvent, so the
 * card is built and answered exactly as it would be in normal play.
 *
 * The tool uses the game's own screen and row markup rather than adding a new
 * visual style. It adds one Main Menu row through MOD_SWITCH.menuRow, watched
 * with a MutationObserver so openMainMenu is never replaced. It can be switched
 * off in Custom Mod Sources, which removes the row, disconnects the watcher and
 * drops the public API.
 */
(() => {
  "use strict";

  const ID = "event-launcher";
  const ROW_ID = "elfRow";

  let timer = null;
  let installed = false;
  let observer = null;
  let index = [];
  let visible = [];
  let query = "";
  let sourceFilter = "all";

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function ready() {
    return (
      typeof EVENTS !== "undefined" &&
      Array.isArray(EVENTS) &&
      typeof openEvent === "function" &&
      typeof sList !== "undefined" &&
      !!sList &&
      typeof sTitle !== "undefined" &&
      typeof sSub !== "undefined" &&
      typeof sBack !== "undefined" &&
      typeof openMainMenu === "function" &&
      typeof notice === "function" &&
      !!document.querySelector(".phone")
    );
  }

  function titleOf(raw, fallback) {
    return String(raw && (raw.title || raw.t) ? raw.title || raw.t : fallback || (raw && raw.kind) || "Untitled event");
  }

  function rescan() {
    const next = [];
    const add = (source, raw, kind, title) => {
      if (!raw) return;
      next.push({ source, raw, kind: String(kind || source), title: titleOf(raw, title) });
    };

    if (Array.isArray(EVENTS))
      EVENTS.forEach((raw) =>
        add(
          "life",
          raw,
          raw.kind || "Life",
          raw.title || raw.t || (typeof raw.key === "string" ? raw.key.split(":").pop() : "") || raw.kind || "Life event",
        ),
      );

    if (window.WORK_EVENTS && typeof window.WORK_EVENTS === "object")
      Object.keys(window.WORK_EVENTS).forEach((group) => {
        const list = window.WORK_EVENTS[group];
        if (Array.isArray(list)) list.forEach((raw) => add("work", raw, group, raw.t || "Work event"));
      });

    if (Array.isArray(window.COWORKER_EVENTS))
      window.COWORKER_EVENTS.forEach((raw) => add("coworker", raw, "Coworker", raw.t || "Coworker event"));

    if (Array.isArray(window.DANGER_EVENTS))
      window.DANGER_EVENTS.forEach((raw) => add("danger", raw, "Danger", raw.t || "Danger event"));

    if (typeof FEATURED !== "undefined" && Array.isArray(FEATURED))
      FEATURED.forEach((raw) => add("featured", raw, "Featured", raw.t || "Featured event"));

    next.sort((a, b) => a.source.localeCompare(b.source) || a.title.localeCompare(b.title));
    index = next;
    return index.length;
  }

  function fire(entry) {
    if (!entry) return;
    if (state.dead) return notice("Event Launcher", "Load a living life first.", null, true);
    if ((entry.source === "work" || entry.source === "coworker") && !state.job)
      return notice("Event Launcher", "You need a job before work events can be built.", null, true);

    let event;
    try {
      if (entry.source === "work" || entry.source === "coworker") event = workEvent(entry.raw);
      else if (entry.source === "danger") event = dangerEvent(entry.raw);
      else if (entry.source === "featured") event = featuredEvent(entry.raw);
      else event = entry.raw;
    } catch (error) {
      console.warn(`[${ID}] could not wrap ${entry.source} event`, error);
      return notice("Event Launcher", "That event could not be built here.", null, true);
    }

    // openEvent blocks prison scenes unless jail is set, and blocks modern text
    // when state.era is "1800s". Both are normal play gates. Setting jail on the
    // wrapper and briefly moving era off "1800s" gets past them without touching
    // any const binding the game owns.
    const hadJail = Object.prototype.hasOwnProperty.call(event, "jail");
    const oldJail = event.jail;
    const oldEra = state.era;
    const patchedEra = oldEra === "1800s";
    event.jail = true;
    if (patchedEra) state.era = "modern";
    try {
      openEvent(event);
    } catch (error) {
      console.warn(`[${ID}] openEvent failed for ${entry.title}`, error);
      notice("Event Launcher", "The game refused that event. Check the console.", null, true);
    } finally {
      if (patchedEra) state.era = oldEra;
      if (hadJail) event.jail = oldJail;
      else delete event.jail;
    }
  }

  function filtered() {
    const q = query.trim().toLowerCase();
    visible = index.filter((entry) => {
      if (sourceFilter !== "all" && entry.source !== sourceFilter) return false;
      if (!q) return true;
      return `${entry.title} ${entry.kind} ${entry.source}`.toLowerCase().includes(q);
    });
    return visible;
  }

  function renderRows() {
    const box = document.getElementById("elfRows");
    if (!box) return;
    const list = filtered();
    if (!list.length) {
      box.innerHTML = '<div class="mm-foot" style="padding:8px 14px;text-align:left">No events match that search.</div>';
      return;
    }
    const chev = typeof CHEV !== "undefined" ? CHEV : "";
    box.innerHTML =
      '<div class="sec">' +
      list.length +
      " events</div>" +
      list
        .map(
          (entry, i) =>
            `<div class="row" data-elf="${i}"><img src="emoji/1f9e9.png"><div class="t"><b>${esc(entry.title)}</b>` +
            `<span>${esc(entry.source)} · ${esc(entry.kind)}</span></div>${chev}</div>`,
        )
        .join("");
    box.querySelectorAll("[data-elf]").forEach((el) => {
      el.onclick = () => {
        typeof play === "function" && play("choice");
        fire(list[+el.dataset.elf]);
      };
    });
  }

  function renderControls() {
    const sources = ["all", ...new Set(index.map((entry) => entry.source))];
    sList.innerHTML =
      '<div class="mm-foot" style="padding:8px 14px;text-align:left">Fire any loaded event. Work events need a job. The usual age, prison and era gates are skipped.</div>' +
      '<div class="row" style="height:auto;padding:10px 14px"><div class="t">' +
      '<input id="elfSearch" type="search" placeholder="Search events" autocomplete="off" style="width:100%;height:38px;padding:6px 10px;font:inherit">' +
      "</div></div>" +
      '<div class="row"><div class="t"><select id="elfSource" style="width:100%;height:38px;font:inherit">' +
      sources.map((s) => `<option value="${esc(s)}"${s === sourceFilter ? " selected" : ""}>${esc(s)}</option>`).join("") +
      "</select></div></div>" +
      '<div class="row" data-elf-action="random"><img src="emoji/1f3b2.png"><div class="t"><b>Fire a random event</b><span>From the current search results</span></div></div>' +
      '<div class="row" data-elf-action="rescan"><img src="ui/gear.png"><div class="t"><b>Rescan event pools</b><span>Pick up events added by other mods</span></div></div>' +
      '<div id="elfRows"></div>';

    const search = document.getElementById("elfSearch");
    if (search) search.oninput = (event) => (query = event.target.value || "", renderRows());
    const select = document.getElementById("elfSource");
    if (select) select.onchange = (event) => (sourceFilter = event.target.value || "all", renderRows());
    sList.querySelectorAll("[data-elf-action]").forEach((el) => {
      el.onclick = () => {
        typeof play === "function" && play("choice");
        if (el.dataset.elfAction === "rescan") {
          rescan();
          renderControls();
          typeof notice === "function" && notice("Event Launcher", `Reindexed ${index.length} events.`, null, true);
        } else {
          const list = filtered();
          if (list.length) fire(list[Math.floor(Math.random() * list.length)]);
        }
      };
    });
    renderRows();
  }

  function openLauncher() {
    if (!ready()) return notice("Event Launcher", "The game is not ready yet.", null, true);
    typeof play === "function" && play("choice");
    if (!index.length) rescan();
    sTitle.textContent = "EVENT LAUNCHER";
    sSub.style.display = "";
    sSub.textContent = `${index.length} events indexed`;
    sBack.innerHTML = typeof BACK_ICON !== "undefined" ? BACK_ICON : "&larr;";
    sBack.onclick = () => (typeof openMainMenu === "function" ? openMainMenu() : screen.classList.remove("open"));
    renderControls();
    screen.classList.add("open");
  }

  function addRow() {
    if (!window.MOD_SWITCH || typeof MOD_SWITCH.menuRow !== "function") return;
    if (document.querySelector(`#modScreens #${ROW_ID}`)) return;
    MOD_SWITCH.menuRow(ROW_ID, 4, "Event Launcher", "Fire any game event on demand", openLauncher);
  }

  // The Main Menu rebuilds sList every time it opens. Watching that swap is
  // enough to restore our row without replacing openMainMenu, which other mods
  // also wrap. A wrapper here could break their rows when this mod switches off.
  function watchMenu() {
    if (observer || typeof MutationObserver !== "function") return;
    observer = new MutationObserver(() => {
      try {
        if (typeof sTitle !== "undefined" && sTitle.textContent === "MAIN MENU") addRow();
      } catch (error) {
        console.warn(`[${ID}] menu watcher`, error);
      }
    });
    observer.observe(sList, { childList: true });
  }

  function install() {
    if (installed) return;
    installed = true;
    rescan();
    watchMenu();
    if (typeof sTitle !== "undefined" && sTitle.textContent === "MAIN MENU") addRow();
    window.FL_EVENT_LAUNCH = { open: openLauncher, rescan, fire, list: () => index.slice() };
    console.log(`[${ID}] ${index.length} events indexed`);
  }

  function uninstall() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    const row = document.getElementById(ROW_ID);
    if (row) row.remove();
    if (typeof sTitle !== "undefined" && sTitle.textContent === "EVENT LAUNCHER" && typeof screen !== "undefined")
      screen.classList.remove("open");
    delete window.FL_EVENT_LAUNCH;
    installed = false;
  }

  const mod = {
    on() {
      if (ready()) return install();
      const retry = () => {
        if (ready()) {
          timer = null;
          install();
        } else {
          timer = setTimeout(retry, 80);
        }
      };
      timer = setTimeout(retry, 80);
    },
    off() {
      uninstall();
    },
  };

  if (!(window.MOD_SOURCES && MOD_SOURCES.register(mod))) mod.on();
})();
