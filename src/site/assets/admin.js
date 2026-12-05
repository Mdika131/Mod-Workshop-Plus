/* Review queue page. Talks to /api/pending and /api/moderate with the
 * moderator token from MOD_TOKEN, which never leaves this browser. */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const TOKEN_KEY = "workshop-mod-token";
  let lastPending = [];
  let queueQuery = "";

  function setMsg(text, isError) {
    const el = $("msg");
    el.textContent = text || "";
    el.className = "status" + (isError ? " error" : "");
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => "&" + { "&": "amp", "<": "lt", ">": "gt", '"': "quot", "'": "#39" }[c] + ";");
  const kb = (n) => (!n ? "?" : n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
  /* Versions are stored as v1.0.0. Number("v1.0.0") is NaN, which used to
   * render as "v1", and prefixes elsewhere produced "vv1.0.0". Normalize in
   * one place and never add a "v" on top of the result. */
  const ver = (v) => {
    const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([a-z0-9.-]+))?$/i.exec(String(v == null ? "" : v).trim());
    if (!m) return String(v || "v1.0.0");
    return "v" + [m[1], m[2] || "0", m[3] || "0"].join(".") + (m[4] ? "-" + m[4] : "");
  };

  async function api(path, options) {
    const token = localStorage.getItem(TOKEN_KEY) || "";
    const res = await fetch(path, {
      ...(options || {}),
      headers: { ...(options && options.headers), authorization: "Bearer " + token },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "The workshop answered with " + res.status + ".");
    return data;
  }

  function signals(entry) {
    const chips = [];
    if (Array.isArray(entry.signals) && entry.signals.length) {
      entry.signals.forEach((s) => chips.push('<span class="chip" data-kind="signal">' + esc(s) + "</span>"));
    } else {
      chips.push('<span class="chip">no suspicious patterns matched</span>');
    }
    chips.push('<span class="chip" data-kind="size">' + esc(kb(entry.size)) + "</span>");
    if (entry.uploadedAt) chips.push('<span class="chip">' + esc(String(entry.uploadedAt).slice(0, 10)) + "</span>");
    return '<div class="chips">' + chips.join("") + "</div>";
  }

  function aiReport(entry) {
    const a = entry.ai;
    if (!a) return "";
    const published = a.decision === "publish";
    const reasons = Array.isArray(a.reasons) && a.reasons.length
      ? '<div class="card-body">' + a.reasons.map((r) => "&bull; " + esc(r)).join("<br>") + "</div>"
      : "";
    return '<div class="card-body" style="margin-top:8px;border-left:3px solid ' +
      (published ? "#3ec65a" : "#e2401f") + ';padding-left:10px">' +
      "<strong>Auto-check: " + (published ? "published" : "held for review") + "</strong> · " +
      esc(a.verdict || "unknown") +
      (Number.isFinite(a.confidence) ? " · " + Math.round(a.confidence * 100) + "%" : "") +
      "</div>" + reasons;
  }

  function renderPending(list) {
    const box = $("pending");
    box.innerHTML = "";
    lastPending = Array.isArray(list) ? list : [];
    const q = queueQuery.trim().toLowerCase();
    const shown = q
      ? lastPending.filter((e) => ((e.name || "") + " " + (e.author || "")).toLowerCase().includes(q))
      : lastPending;
    if (!lastPending.length) {
      box.innerHTML = '<p class="empty">Nothing waiting. Uploads appear here the moment a creator sends one.</p>';
      return;
    }
    if (!shown.length) {
      box.innerHTML = '<p class="empty">No waiting entry matches that filter.</p>';
      return;
    }
    shown.forEach((entry) => {
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML =
        '<div class="card-head"><div>' +
        '<div class="card-title">' + esc(entry.name) +
        (entry.kind === "update"
          ? ' <span class="chip" data-kind="signal">Update ' + esc(ver(entry.previousVersion)) + " \u2192 " + esc(ver(entry.version)) + "</span>"
          : ' <span class="chip">New mod</span>') +
        '</div>' +
        '<div class="card-sub">by ' + esc(entry.author || "Unknown") + " · " + esc(entry.category || "other") + "</div>" +
        "</div></div>" +
        '<div class="card-body">' + esc(entry.description) + "</div>" +
        signals(entry) + aiReport(entry) +
        (entry.kind === "update"
          ? '<p class="hash">was ' + esc(ver(entry.previousVersion)) + ", sha256 " + esc(String(entry.previousSha || "").slice(0, 16)) + "...</p>"
          : "") +
        '<p class="hash">new sha256 ' + esc(entry.sha256) + "</p>" +
        '<div class="card-actions">' +
        '<button class="btn btn-quiet" data-act="read">Read the code</button>' +
        '<button class="btn btn-quiet" data-act="recheck">Re-run check</button>' +
        '<button class="btn btn-primary" data-act="approve">Approve</button>' +
        '<button class="btn btn-danger" data-act="reject">Reject</button>' +
        "</div>";
      card.querySelector('[data-act="read"]').onclick = async () => {
        setMsg("Opening the file for review...");
        try {
          const token = localStorage.getItem(TOKEN_KEY) || "";
          const res = await fetch("api/pending-file?id=" + encodeURIComponent(entry.id + ".js"), {
            headers: { authorization: "Bearer " + token },
          });
          if (!res.ok) throw new Error("Could not read it (" + res.status + ").");
          const text = await res.text();
          const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
          const w = window.open(url, "_blank");
          if (w) w.document.title = entry.id + ".js (review copy)";
          else window.location.href = url;
          setMsg("Opened a read-only copy. It is .txt so it cannot run.");
        } catch (e) {
          setMsg(String((e && e.message) || e), true);
        }
      };
      card.querySelector('[data-act="recheck"]').onclick = async () => {
        setMsg("Re-running the check on " + entry.name + "...");
        try {
          const data = await api("api/ai-check", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ id: entry.id }),
          });
          setMsg(data.message || "Checked.");
          await reload();
        } catch (e) {
          setMsg(String((e && e.message) || e), true);
        }
      };
      card.querySelector('[data-act="approve"]').onclick = () => act("approve", entry);
      card.querySelector('[data-act="reject"]').onclick = () => act("reject", entry);
      box.appendChild(card);
    });
  }

  function renderPublished(list) {
    const box = $("published");
    box.innerHTML = "";
    if (!list.length) {
      box.innerHTML = '<p class="empty">The workshop is empty.</p>';
      return;
    }
    list.forEach((m) => {
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML =
        '<div class="card-head"><div>' +
        '<div class="card-title">' + esc(m.name) +
        (m.approval === "auto" ? ' <span class="chip" data-kind="signal">auto-checked</span>' : "") +
        '</div>' +
        '<div class="card-sub">by ' + esc(m.author || "Unknown") + " · " + esc(m.category || "other") + " · " + esc(ver(m.version)) + " · " + esc(m.updated || "?") +
        (m.approvedBy ? " · approved by " + esc(m.approvedBy) : "") + "</div>" +
        '</div></div><div class="card-actions">' +
        '<a class="btn btn-quiet" href="' + esc(String(m.file || "")) + '" rel="noopener">Open the file</a> ' +
        '<button class="btn btn-danger" data-act="remove">Remove</button>' +
        "</div>";
      card.querySelector('[data-act="remove"]').onclick = () =>
        act("remove", m).catch((e) => setMsg(String((e && e.message) || e), true));
      box.appendChild(card);
    });
  }

  async function act(action, entry) {
    const what = action === "approve" ? "Approve and publish " + entry.name + "?" : action === "reject" ? "Reject and delete " + entry.name + "?" : "Remove " + entry.name + " from the workshop and delete its file?";
    if (!window.confirm(what + "\n\nApproval is not a safety review.")) return;
    try {
      const data = await api("api/moderate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, id: entry.id }),
      });
      setMsg(data.message || "Done.");
      await reload();
    } catch (e) {
      setMsg(String((e && e.message) || e), true);
    }
  }

  async function reload() {
    try {
      const [pending, index] = await Promise.all([api("api/pending"), api("api/mods-web")]);
      renderPending(Array.isArray(pending.pending) ? pending.pending : []);
      renderPublished(Array.isArray(index.mods) ? index.mods : []);
      setMsg("Loaded. " + (pending.pending || []).length + " waiting, " + (index.mods || []).length + " published.");
    } catch (e) {
      setMsg(String((e && e.message) || e), true);
      $("pending").innerHTML = "";
      $("published").innerHTML = "";
    }
  }

  $("save-token").onclick = () => {
    const t = $("f-token").value.trim();
    if (!t) return;
    localStorage.setItem(TOKEN_KEY, t);
    $("f-token").value = "";
    setMsg("Token saved in this browser. Reload the queues.");
  };
  $("forget-token").onclick = () => {
    localStorage.removeItem(TOKEN_KEY);
    setMsg("Token removed from this browser.");
  };
  $("reload").onclick = reload;
  $("queue-search").oninput = (e) => {
    queueQuery = e.target.value;
    renderPending(lastPending);
  };
  $("export").onclick = async () => {
    setMsg("Preparing backup...");
    try {
      const token = localStorage.getItem(TOKEN_KEY) || "";
      const res = await fetch("api/export", { headers: { authorization: "Bearer " + token } });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "The workshop answered with " + res.status + ".");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "workshop-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg("Backup downloaded.");
    } catch (e) {
      setMsg(String((e && e.message) || e), true);
    }
  };

  $("ai-test").onclick = async () => {
    const code = $("ai-code").value;
    if (!code.trim()) return setMsg("Paste some code first.", true);
    setMsg("Checking...");
    try {
      const data = await api("api/ai-check", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const r = data.report || {};
      const lines = [
        "Verdict: " + (r.verdict || "?") + " · decision: " + (r.decision || "hold") +
          " · confidence: " + Math.round((Number(r.confidence) || 0) * 100) + "%",
      ];
      (r.reasons || []).forEach((x) => lines.push("• " + x));
      $("ai-out").textContent = lines.join("\n");
      setMsg("Checked. Nothing was uploaded or published.");
    } catch (e) {
      setMsg(String((e && e.message) || e), true);
    }
  };

  if (localStorage.getItem(TOKEN_KEY)) reload();
  else setMsg("Save the moderator token to load the queues.");
})();