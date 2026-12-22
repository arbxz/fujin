// fujin ui: renders the status the local server collects. Every piece of
// project data goes into the page through textContent or an attribute, never
// as HTML, since advisory titles come from the registry.

// The desktop app's title bar controls; nothing in a browser.
import "./window-chrome.js";

const TOKEN = document.querySelector('meta[name="fujin-token"]').content;

// Lucide icons (ISC licence), copied from lucide-react as gnom uses it
// (1.52.0; the Help, Commands and intro icons from 1.77.0).
const ICONS = {
  "git-branch": '<path d="M15 6a9 9 0 0 0-9 9V3"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/>',
  "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  "shield-check": '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  "shield-alert": '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  search: '<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>',
  "external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  "loader-circle": '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
  "arrow-up": '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  "arrow-down": '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  "arrow-down-to-line": '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  "circle-alert": '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  "scan-search": '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3"/><path d="m16 16-1.9-1.9"/>',
  workflow: '<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>',
  "folder-open": '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  "folder-plus": '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  moon: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  monitor: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
  "circle-question-mark": '<circle cx="12" cy="12" r="10"/><path d="M9 9.5a3 2.5 0 016 0c0 2-2 2-3 3.5"/><path d="M12 17h.01"/>',
  "square-terminal": '<path d="m7 11 2-2-2-2"/><path d="M11 13h4"/><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/>',
  play: '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>',
  square: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
  "arrow-right": '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  bot: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
};

const SEVERITIES = ["critical", "high", "moderate", "low", "info"];
const SEV_CHIP = { critical: "danger", high: "high", moderate: "", low: "", info: "quiet" };
const LEVEL_RANK = { danger: 0, warn: 1, unknown: 2, ok: 3 };
const LEVEL_TEXT = {
  danger: "Needs attention now",
  warn: "Worth a look",
  unknown: "Not audited yet",
  ok: "All clear",
};

const state = {
  projects: [],
  monitored: [],
  removing: new Set(),
  home: "",
  view: "all",
  filter: "",
  open: new Set(),
  busy: new Map(), // id -> "audit" | "refresh" | "pull"
  // A disabled button drops focus; this puts it back when the work ends.
  refocus: new Map(), // id -> data-action
  bulk: null, // "audit" | "refresh" | "pull"
  theme: "system",
  mcp: null, // { command, args } for `fujin mcp`
  cli: null, // { command, args, discovery } for the fujin CLI
  commands: [], // the server's catalogue, src/commands.ts
  introSeen: true,
  assistants: { connected: [], recent: [] }, // from /api/assistants
  cmd: { id: "scan", values: {}, running: null }, // running: AbortController
};

// ---------- DOM helpers ----------

function icon(name, cls = "") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `i ${cls}`.trim());
  svg.innerHTML = ICONS[name]; // constant markup above, never data
  return svg;
}

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    // Through the CSSOM: the page's CSP refuses style attributes.
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

function chip(text, kind = "", iconName) {
  return h("span", { class: `chip ${kind}`.trim() }, iconName ? icon(iconName) : null, text);
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
function ago(iso) {
  if (!iso) return "never";
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const steps = [
    [60, "second"],
    [3600, "minute", 60],
    [86400, "hour", 3600],
    [604800, "day", 86400],
    [2629800, "week", 604800],
    [31557600, "month", 2629800],
    [Infinity, "year", 31557600],
  ];
  for (const [limit, unit, div = 1] of steps) {
    if (Math.abs(s) < limit) return rtf.format(Math.round(s / div), unit);
  }
  return "";
}

function tildify(p) {
  return state.home && p.startsWith(state.home) ? `~${p.slice(state.home.length)}` : p;
}

function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function announce(text) {
  const el = document.getElementById("announce");
  el.textContent = "";
  // A fresh node each time so repeated identical messages are still read.
  setTimeout(() => (el.textContent = text), 50);
}

// ---------- API ----------

async function api(path, method = "GET", body) {
  const headers = { "x-fujin-token": TOKEN };
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function load() {
  const data = await api("/api/state");
  state.projects = data.projects;
  state.monitored = data.monitored || [];
  state.home = data.home || "";
  state.mcp = data.mcp || null;
  state.cli = data.cli || null;
  state.commands = data.commands || [];
  state.introSeen = data.introSeen !== false;
  showTheme(data.theme || "system");
  renderAll();
  document.getElementById("list").removeAttribute("aria-busy");
  document.getElementById("main").classList.remove("loading");
}

function replaceProject(next) {
  const i = state.projects.findIndex((p) => p.id === next.id);
  if (i >= 0) state.projects[i] = next;
}

/** Resolves to what a pull did; nothing for the other kinds */
async function act(id, kind) {
  if (state.busy.has(id)) return;
  let pulled;
  const row = document.querySelector(`.project[data-id="${CSS.escape(id)}"]`);
  const action = row?.contains(document.activeElement) ? document.activeElement.dataset.action : null;
  if (action) state.refocus.set(id, action);
  state.busy.set(id, kind);
  updateRow(id);
  const p = state.projects.find((x) => x.id === id);
  try {
    const next = await api(`/api/projects/${id}/${kind}`, "POST");
    if (kind === "pull") {
      // Every project in the repository moved with it.
      for (const q of next.projects) {
        replaceProject(q);
        if (q.id !== id) updateRow(q.id);
      }
      pulled = next.result;
    } else {
      replaceProject(next);
    }
    if (kind === "audit") {
      const a = next.audit;
      announce(
        a?.error
          ? `${p.name}: audit failed`
          : `${p.name}: ${plural(a?.totalCount ?? 0, "advisory", "advisories")}`,
      );
    } else if (kind === "refresh" && !state.bulk) {
      announce(`${p.name}: git status refreshed`);
    }
  } catch (err) {
    if (kind === "pull") pulled = { outcome: "failed", reason: err.message, commits: 0, lockfiles: [] };
    else announce(`${p.name}: ${err.message}`);
  } finally {
    state.busy.delete(id);
    updateRow(id);
    renderHero();
  }
  return pulled;
}

/** One project a pull can start from for each repository */
function pullTargets() {
  const byRepo = new Map();
  for (const p of state.projects) {
    if (p.git && p.gitRoot && (!byRepo.has(p.gitRoot) || p.path === p.gitRoot)) byRepo.set(p.gitRoot, p);
  }
  return [...byRepo.values()];
}

async function bulk(kind) {
  if (state.bulk) return;
  state.bulk = kind;
  renderToolbarButtons();
  // Workspace members are audited through their root, so auditing them again
  // would only repeat the same lockfile.
  const ids = (kind === "pull" ? pullTargets() : state.projects.filter((p) => kind !== "audit" || !p.workspaceRoot)).map(
    (p) => p.id,
  );
  const pulls = [];
  const limit = kind === "audit" ? 3 : 4;
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const result = await act(id, kind);
      if (result) pulls.push({ project: state.projects.find((p) => p.id === id), result });
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  state.bulk = null;
  renderToolbarButtons();
  renderAll();
  if (kind === "pull") return showPulls(pulls);
  announce(kind === "audit" ? "Finished auditing every project" : "Git status refreshed for every project");
}

// ---------- Pull ----------

function pullText(p, r) {
  if (r.outcome === "pulled") {
    const install = r.lockfiles.length ? `. ${r.lockfiles.join(", ")} changed: run ${p.packageManager} install` : "";
    return `${plural(r.commits, "commit")} on ${r.branch}${install}`;
  }
  return r.outcome === "current" ? "Already up to date" : r.reason;
}

function showPulls(pulls) {
  const of = (outcome) =>
    pulls.filter((x) => x.project && x.result.outcome === outcome).sort((a, b) => a.project.name.localeCompare(b.project.name));
  const twice = (name) => pulls.filter((x) => x.project?.name === name).length > 1;
  const groups = [
    ["Failed", of("failed"), "circle-alert"],
    ["Pulled", of("pulled"), "check"],
    ["Skipped, nothing changed", of("skipped"), "arrow-right"],
  ];
  const summary = [
    `${of("pulled").length} pulled`,
    `${of("current").length} already up to date`,
    of("skipped").length ? `${of("skipped").length} skipped` : null,
    of("failed").length ? `${of("failed").length} failed` : null,
  ]
    .filter(Boolean)
    .join(", ");
  document.getElementById("pulls-body").replaceChildren(
    h("p", {}, h("b", {}, `${summary}.`)),
    ...groups
      .filter(([, items]) => items.length)
      .flatMap(([title, items, mark]) => [
        h("h3", { class: "sub" }, title),
        h(
          "ul",
          { class: "activity" },
          ...items.map(({ project, result }) =>
            h("li", {}, icon(mark), h("span", { class: "what" }, h("b", {}, project.name), " ", twice(project.name) ? h("span", { class: "mono secondary" }, `${tildify(project.path)} `) : null, h("span", { class: "secondary" }, pullText(project, result)))),
          ),
        ),
      ]),
  );
  document.getElementById("pulls").hidden = false;
  document.getElementById("main").scrollTo({ top: 0 });
  announce(`Pull finished: ${summary}`);
  // The button that started it was disabled meanwhile, which dropped focus.
  if (document.activeElement === document.body) document.getElementById("pulls-title").focus();
}

async function pullOne(id) {
  const result = await act(id, "pull");
  const p = state.projects.find((x) => x.id === id);
  if (!result || !p) return;
  const title = { pulled: "Pulled", current: "Nothing to pull", skipped: "Not pulled", failed: "Pull failed" }[result.outcome];
  const problem = result.outcome === "failed" || result.outcome === "skipped";
  showCard({
    title: `${p.name}: ${title}`,
    detail: pullText(p, result),
    mark: problem ? "circle-alert" : "check",
    stays: problem || result.lockfiles.length > 0,
  });
}

// ---------- Derived ----------

function sevCounts(projects) {
  const out = { critical: 0, high: 0, moderate: 0, low: 0, info: 0 };
  for (const p of projects) {
    const a = p.audit;
    if (!a || a.error || a.coveredBy) continue;
    for (const s of SEVERITIES) out[s] += a.bySeverity[s] || 0;
  }
  return out;
}

function hasLocalChanges(p) {
  const g = p.git;
  return !p.workspaceRoot && !!g && (g.changed > 0 || g.ahead > 0 || g.behind > 0 || g.detached || g.stashes > 0);
}

function matchesView(p) {
  switch (state.view) {
    case "attention":
      return p.level === "danger" || p.level === "warn";
    case "advisories":
      return (p.audit?.totalCount ?? 0) > 0 || !!p.audit?.error;
    case "git":
      return hasLocalChanges(p);
    default:
      return true;
  }
}

function matchesFilter(p) {
  const q = state.filter.trim().toLowerCase();
  if (!q) return true;
  return [p.name, p.git?.branch, p.git?.repo, p.path].some((v) => v && v.toLowerCase().includes(q));
}

function visible() {
  return state.projects
    .filter((p) => matchesView(p) && matchesFilter(p))
    .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || a.name.localeCompare(b.name));
}

// ---------- Render: hero ----------

function renderHero() {
  const ps = state.projects;
  const audited = ps.filter((p) => p.audit && !p.audit.coveredBy && !p.audit.error);
  const counts = sevCounts(ps);
  const total = SEVERITIES.reduce((n, s) => n + counts[s], 0);
  const lastAudit = ps.map((p) => p.auditedAt).filter(Boolean).sort().pop();

  document.getElementById("total").textContent = audited.length ? total.toLocaleString() : "–";
  const auditable = ps.filter((p) => !p.workspaceRoot).length;
  document.getElementById("hero-sub").textContent = audited.length
    ? `${audited.length} of ${plural(auditable, "project")} audited · last audit ${ago(lastAudit)}`
    : `${plural(ps.length, "project")} found. Nothing audited yet: “Audit all” checks each one against the registry.`;

  const bar = document.getElementById("sev-bar");
  bar.replaceChildren(
    ...SEVERITIES.filter((s) => counts[s] > 0).map((s) =>
      h("span", { style: `width:${(counts[s] / total) * 100}%;background:var(--sev-${s})`, title: `${counts[s]} ${s}` }),
    ),
  );
  bar.setAttribute(
    "aria-label",
    total ? SEVERITIES.filter((s) => counts[s]).map((s) => `${counts[s]} ${s}`).join(", ") : "No open advisories",
  );
  document.getElementById("legend").replaceChildren(
    ...SEVERITIES.slice(0, 4).map((s) =>
      h("span", {}, h("i", { class: "swatch", style: `background:var(--sev-${s})` }), `${s[0].toUpperCase()}${s.slice(1)} `, h("b", { class: "num" }, counts[s])),
    ),
  );

  const tiles = [
    ["attention", ps.filter((p) => p.level === "danger" || p.level === "warn").length, "need attention"],
    ["advisories", ps.filter((p) => (p.audit?.totalCount ?? 0) > 0).length, "with advisories"],
    ["git", ps.filter(hasLocalChanges).length, "with local changes"],
    ["all", ps.filter((p) => !p.audit && !p.workspaceRoot).length, "not audited"],
  ];
  document.getElementById("tiles").replaceChildren(
    ...tiles.map(([view, n, label]) =>
      h(
        "button",
        { class: "tile", type: "button", onclick: () => setView(view) },
        h("b", { class: "num" }, n),
        h("span", {}, ` ${label}`),
        h("span", { class: "sr-only" }, ". Show them."),
      ),
    ),
  );
}

// ---------- Render: rows ----------

function adviceChips(p) {
  const a = p.audit;
  const busy = state.busy.get(p.id) === "audit";
  if (busy) return [chip("Auditing…", "", null)];
  if (!a) return p.workspaceRoot ? [chip("Audited with its workspace", "quiet")] : [chip("Not audited", "quiet")];
  if (a.error) return [chip("Audit failed", "danger", "circle-alert")];
  if (a.coveredBy) return [chip("Audited with its workspace", "quiet")];
  if (a.totalCount === 0) return [chip("No advisories", "ok", "shield-check")];
  return SEVERITIES.filter((s) => a.bySeverity[s] > 0).map((s) =>
    chip(`${a.bySeverity[s]} ${s}`, SEV_CHIP[s], s === "critical" || s === "high" ? "shield-alert" : null),
  );
}

function gitChips(p) {
  const g = p.git;
  // A workspace member shares its root's repository; the root's row shows it.
  if (p.workspaceRoot) return [];
  if (!g) return [chip("No git", "quiet")];
  const out = [];
  if (g.error) out.push(chip("Git error", "danger", "circle-alert"));
  if (g.ahead) out.push(chip(`${g.ahead} to push`, "warn", "arrow-up"));
  if (g.behind) out.push(chip(`${g.behind} to pull`, "warn", "arrow-down"));
  if (g.changed) out.push(chip(`${g.changed} changed`, "warn"));
  if (g.branch && !g.upstream) out.push(chip("No upstream", "warn"));
  if (g.stashes) out.push(chip(plural(g.stashes, "stash", "stashes"), "", "archive"));
  const ci = p.ci;
  if (ci) {
    if (ci.conclusion === "success") out.push(chip("CI passing", "ok", "workflow"));
    else if (ci.conclusion === "failure") out.push(chip("CI failing", "danger", "workflow"));
    else if (ci.status && ci.status !== "completed") out.push(chip("CI running", "", "workflow"));
    else if (ci.conclusion) out.push(chip(`CI ${ci.conclusion}`, "", "workflow"));
  }
  return out;
}

function renderRow(p) {
  const busy = state.busy.get(p.id);
  const helper = assistantOn(p.id);
  // A fix has the project on its own branch, so an audit now would describe that.
  const fixing = helper?.tool === "apply_fix";
  const open = state.open.has(p.id);
  const g = p.git;
  const detailsId = `d-${p.id}`;

  const title = h(
    "div",
    { class: "title" },
    h("span", { class: "truncate" }, p.name),
    g?.detached ? chip("Detached HEAD", "warn", "git-branch") : g?.branch ? chip(g.branch, "accent", "git-branch") : null,
    p.version ? chip(`v${p.version}`) : null,
    p.addedFrom ? chip("Added", "quiet", "folder-plus") : null,
  );
  const sub = h(
    "div",
    { class: "subtitle truncate" },
    h("span", { class: "mono" }, tildify(p.path)),
    ` · ${p.packageManager}`,
    g?.lastCommit ? ` · last commit ${ago(g.lastCommit.date)}` : "",
  );

  const row = h(
    "div",
    { class: "row" },
    h("span", { class: `level ${p.level}`, role: "img", "aria-label": LEVEL_TEXT[p.level], title: LEVEL_TEXT[p.level] }),
    h("div", { class: "body" }, title, sub),
    h("div", { class: "facts" }, helper ? chip(`${helper.client}: ${WORK[helper.tool]?.short ?? "working"}`, "accent", "bot") : null, ...adviceChips(p), ...gitChips(p)),
    h(
      "div",
      { class: "actions" },
      h(
        "button",
        {
          class: "icon-btn",
          type: "button",
          "data-action": "refresh",
          "aria-label": `Refresh git status of ${p.name}`,
          title: "Refresh git (fetches origin)",
          disabled: !!busy || !g || fixing,
          onclick: () => act(p.id, "refresh"),
        },
        icon(busy === "refresh" ? "loader-circle" : "refresh-cw", busy === "refresh" ? "spin" : ""),
      ),
      // Only where the last fetch found something, and while it runs.
      (g?.behind && !p.workspaceRoot) || busy === "pull"
        ? h(
            "button",
            {
              class: "icon-btn",
              type: "button",
              "data-action": "pull",
              "aria-label": `Pull ${p.name}`,
              title: `Pull ${plural(g.behind, "commit")} into ${g.branch}`,
              disabled: !!busy || fixing,
              onclick: () => pullOne(p.id),
            },
            icon(busy === "pull" ? "loader-circle" : "arrow-down-to-line", busy === "pull" ? "spin" : ""),
          )
        : null,
      h(
        "button",
        {
          class: "icon-btn",
          type: "button",
          "data-action": "audit",
          "aria-label": `Audit ${p.name}`,
          title: p.workspaceRoot ? "Audited through its workspace root" : "Audit dependencies",
          disabled: !!busy || !!p.workspaceRoot || fixing,
          onclick: () => act(p.id, "audit"),
        },
        icon(busy === "audit" ? "loader-circle" : "scan-search", busy === "audit" ? "spin" : ""),
      ),
      h(
        "button",
        {
          class: "icon-btn",
          type: "button",
          "data-action": "toggle",
          "aria-label": open ? `Hide details for ${p.name}` : `Show details for ${p.name}`,
          "aria-expanded": String(open),
          "aria-controls": detailsId,
          onclick: () => {
            state.open.has(p.id) ? state.open.delete(p.id) : state.open.add(p.id);
            updateRow(p.id);
          },
        },
        icon("chevron-right", "chev"),
      ),
    ),
  );

  return h(
    "section",
    { class: "project", "data-id": p.id, "aria-label": p.name, "aria-busy": busy ? "true" : null },
    row,
    h("div", { class: "details", id: detailsId, hidden: !open }, open ? renderDetails(p) : null),
  );
}

function fact(k, ...v) {
  return h("div", { class: "fact" }, h("span", { class: "k" }, k), h("span", { class: "v truncate" }, ...v));
}

function link(href, text) {
  return h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
}

function renderDetails(p) {
  const g = p.git;
  const facts = [];
  if (g) {
    if (g.lastCommit)
      facts.push(fact("Commit", h("span", { class: "mono" }, g.lastCommit.sha), ` ${g.lastCommit.subject} · ${ago(g.lastCommit.date)}`));
    facts.push(fact("Upstream", g.upstream ? h("span", { class: "mono" }, g.upstream) : "none"));
    facts.push(fact("Last tag", g.lastTag ? h("span", { class: "mono" }, g.lastTag) : "none"));
    facts.push(fact("Fetched", ago(g.fetchedAt)));
    if (g.repo) facts.push(fact("GitHub", link(`https://github.com/${g.repo}`, g.repo)));
    if (g.error) facts.push(fact("Git", g.error));
  }
  if (p.ci) facts.push(fact("CI", link(p.ci.url, `${p.ci.workflow}: ${p.ci.conclusion || p.ci.status}`), ` · ${ago(p.ci.createdAt)}`));
  facts.push(fact("Audited", p.auditedAt ? ago(p.auditedAt) : "never"));
  if (p.workspaceRoot) facts.push(fact("Workspace", h("span", { class: "mono" }, tildify(p.workspaceRoot))));

  const out = [h("div", { class: "facts-grid" }, ...facts)];
  const a = p.audit;
  if (a?.error) out.push(h("p", { class: "note" }, `Audit failed: ${a.error}`));
  if (a && a.vulnerabilities?.length) {
    const own = a.vulnerabilities.filter((v) => !v.inheritedFrom);
    const inherited = a.vulnerabilities.filter((v) => v.inheritedFrom);
    const order = (v) => SEVERITIES.indexOf(v.severity);
    out.push(
      h(
        "div",
        { class: "vulns" },
        h("h3", {}, `Advisories (${a.totalCount})${a.breakingFixCount ? ` · ${a.breakingFixCount} need a new major` : ""}`),
        ...own.sort((x, y) => order(x) - order(y)).map((v) =>
          h(
            "div",
            { class: "vuln" },
            chip(v.severity, SEV_CHIP[v.severity]),
            h("span", { class: "name mono" }, v.name),
            h("span", { class: "what truncate" }, v.url ? link(v.url, v.title || v.url) : v.title, v.range ? h("span", { class: "muted mono" }, ` ${v.range}`) : null),
            h("span", { class: "fix" }, v.fixIsBreaking ? "Needs a new major" : v.fixAvailable ? "Patched release exists" : "No patch yet"),
          ),
        ),
        inherited.length
          ? h("p", { class: "note" }, `Also flagged through what they depend on: ${inherited.map((v) => v.name).join(", ")}`)
          : null,
      ),
    );
  }
  if (a?.ignored?.length) out.push(h("p", { class: "note" }, `${plural(a.ignored.length, "advisory", "advisories")} suppressed by ignore rules.`));
  return out;
}

function updateRow(id) {
  const old = document.querySelector(`.project[data-id="${CSS.escape(id)}"]`);
  const p = state.projects.find((x) => x.id === id);
  if (!old || !p) return;
  let focused = old.contains(document.activeElement) ? document.activeElement.dataset.action : null;
  if (!state.busy.has(id) && state.refocus.has(id)) {
    // Only if the user has not moved on to something else meanwhile.
    if (!focused && document.activeElement === document.body) focused = state.refocus.get(id);
    state.refocus.delete(id);
  }
  const next = renderRow(p);
  old.replaceWith(next);
  // A pull button goes once there is nothing left to pull.
  if (focused) (next.querySelector(`[data-action="${focused}"]`) ?? next.querySelector('[data-action="toggle"]')).focus();
}

function renderList() {
  const list = document.getElementById("list");
  const items = visible();
  list.replaceChildren(
    ...(items.length
      ? items.map(renderRow)
      : [h("div", { class: "empty" }, state.projects.length ? "Nothing matches this view." : "No projects found under the configured roots.")]),
  );
  document.getElementById("list-title").textContent =
    items.length === state.projects.length ? `Projects · ${items.length}` : `Projects · ${items.length} of ${state.projects.length}`;
}

function renderToolbarButtons() {
  const audit = document.getElementById("audit-all");
  const refresh = document.getElementById("refresh-all");
  const pull = document.getElementById("pull-all");
  audit.disabled = refresh.disabled = pull.disabled = !!state.bulk;
  pull.lastElementChild.textContent = state.bulk === "pull" ? "Pulling…" : "Pull all";
  audit.lastElementChild.textContent = state.bulk === "audit" ? "Auditing…" : "Audit all";
  refresh.lastElementChild.textContent = state.bulk === "refresh" ? "Refreshing…" : "Refresh git";
  document.getElementById("updated").textContent = state.bulk ? "" : `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

function renderMonitored() {
  const wrap = document.getElementById("monitored");
  wrap.hidden = state.monitored.length === 0;
  document.getElementById("monitored-list").replaceChildren(
    ...state.monitored.map((folder) =>
      h(
        "li",
        {},
        h(
          "span",
          { class: "chip removable" },
          h("span", { class: "mono" }, tildify(folder)),
          h(
            "button",
            {
              type: "button",
              "aria-label": `Stop monitoring ${tildify(folder)}`,
              title: "Stop monitoring (the folder is not touched)",
              disabled: state.removing.has(folder),
              onclick: () => removeFolder(folder),
            },
            icon("x"),
          ),
        ),
      ),
    ),
  );
}

function renderAll() {
  renderHero();
  renderMonitored();
  renderList();
}

// ---------- Monitored folders ----------

const form = () => document.getElementById("add-form");
const field = () => document.getElementById("add-path");

function setAddOpen(open) {
  form().hidden = !open;
  document.getElementById("add-open").setAttribute("aria-expanded", String(open));
  if (open) field().focus();
  else {
    setAddError("");
    field().value = "";
    document.getElementById("add-open").focus();
  }
}

function setAddError(message) {
  const err = document.getElementById("add-error");
  err.textContent = message;
  err.hidden = !message;
  field().setAttribute("aria-invalid", message ? "true" : "false");
}

async function addFolder(event) {
  event.preventDefault();
  const value = field().value.trim();
  if (!value) {
    setAddError("Enter a folder path.");
    field().focus();
    return;
  }
  const submit = document.getElementById("add-submit");
  submit.disabled = true;
  submit.textContent = "Adding…";
  setAddError("");
  try {
    const res = await api("/api/monitored", "POST", { path: value });
    state.monitored = res.monitored;
    state.projects.push(...res.added);
    const n = res.added.length;
    const note = res.alreadyListed ? `, ${res.alreadyListed} already listed` : "";
    announce(`Now monitoring ${tildify(res.folder)}: ${plural(n, "project")} added${note}`);
    setAddOpen(false);
    renderAll();
    // Show what was added: the new rows are "Not audited", so they sort in
    // the middle of the list.
    const first = res.added[0] && document.querySelector(`.project[data-id="${CSS.escape(res.added[0].id)}"]`);
    first?.scrollIntoView({ block: "center" });
  } catch (err) {
    setAddError(err.message);
    field().focus();
  } finally {
    submit.disabled = false;
    submit.textContent = "Add";
  }
}

// The desktop app can open the system's folder picker (Tauri's dialog
// plugin); a browser can't, so there the path is typed.
const canBrowse = typeof window.__TAURI_INTERNALS__?.invoke === "function";

async function browseFolder() {
  try {
    const picked = await window.__TAURI_INTERNALS__.invoke("plugin:dialog|open", {
      options: { directory: true, multiple: false, title: "Folder to monitor" },
    });
    // null when the picker was closed without a choice
    if (typeof picked !== "string" || !picked) return;
    field().value = picked;
    setAddError("");
    document.getElementById("add-submit").focus();
  } catch (err) {
    setAddError(`Couldn't open the folder picker: ${err instanceof Error ? err.message : String(err)}`);
  }
}

// ---------- Updates (desktop app only) ----------
//
// The desktop app's own commands (apps/desktop/src-tauri/src/lib.rs). A
// browser has no updater: the CLI updates with npm, so the tab stays hidden.

const desktop = (cmd, args) => window.__TAURI_INTERNALS__.invoke(cmd, args);
const updateEl = (id) => document.getElementById(`update-${id}`);
const errorText = (err) => (err instanceof Error ? err.message : String(err));

function showUpdate(info) {
  updateEl("install").hidden = !info;
  updateEl("notes").hidden = !info?.notes;
  updateEl("notes").textContent = info?.notes ?? "";
  if (!info) return;
  const when = info.date ? `, released ${info.date}` : "";
  updateEl("result").textContent = `fujin ${info.version} is available${when}.`;
  updateEl("notice-text").textContent = `fujin ${info.version} is available.`;
}

async function checkForUpdate({ quiet = false } = {}) {
  const button = updateEl("check");
  button.disabled = true;
  if (!quiet) updateEl("result").textContent = "Checking…";
  try {
    const info = await desktop("check_update");
    showUpdate(info);
    if (info) {
      if (quiet) updateEl("notice").hidden = false;
      else announce(`fujin ${info.version} is available`);
    } else if (!quiet) {
      updateEl("result").textContent = "You have the latest version.";
    }
  } catch (err) {
    // A quiet check at launch never interrupts: offline is normal.
    if (!quiet) updateEl("result").textContent = `Couldn't check for updates: ${errorText(err)}`;
  } finally {
    button.disabled = false;
  }
}

async function installUpdate() {
  const install = updateEl("install");
  install.disabled = true;
  updateEl("check").disabled = true;
  updateEl("result").textContent = "Downloading and installing… fujin restarts when it's done.";
  try {
    await desktop("install_update");
  } catch (err) {
    updateEl("result").textContent = `The update didn't install: ${errorText(err)}`;
    install.disabled = false;
    updateEl("check").disabled = false;
  }
}

async function setUpUpdates() {
  if (typeof window.__TAURI_INTERNALS__?.invoke !== "function") return;
  let status;
  try {
    status = await desktop("update_status");
  } catch {
    return; // an app older than the updater: keep the tab hidden
  }
  document.getElementById("tab-updates").hidden = false;
  updateEl("current").textContent = status.current;
  updateEl("at-launch").checked = status.checkAtLaunch;
  updateEl("check").addEventListener("click", () => checkForUpdate());
  updateEl("install").addEventListener("click", installUpdate);
  updateEl("at-launch").addEventListener("change", async (e) => {
    const box = e.currentTarget;
    try {
      await desktop("set_check_at_launch", { enabled: box.checked });
    } catch (err) {
      box.checked = !box.checked;
      updateEl("result").textContent = `Couldn't save that: ${errorText(err)}`;
    }
  });
  updateEl("notice-open").addEventListener("click", () => {
    updateEl("notice").hidden = true;
    setPanel("help", true);
    setHelpTab("updates", true);
  });
  updateEl("notice-close").addEventListener("click", () => {
    updateEl("notice").hidden = true;
  });
  if (status.checkAtLaunch) checkForUpdate({ quiet: true });
}

async function removeFolder(folder) {
  state.removing.add(folder);
  renderMonitored();
  try {
    const res = await api("/api/monitored/remove", "POST", { path: folder });
    state.monitored = res.monitored;
    const gone = new Set(res.removed);
    state.projects = state.projects.filter((p) => !gone.has(p.id));
    announce(`Stopped monitoring ${tildify(folder)}: ${plural(gone.size, "project")} removed from the list`);
  } catch (err) {
    announce(`Could not stop monitoring ${tildify(folder)}: ${err.message}`);
  } finally {
    state.removing.delete(folder);
    renderAll();
    document.getElementById("add-open").focus();
  }
}

// ---------- Theme ----------

function showTheme(theme) {
  state.theme = theme;
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  for (const b of document.querySelectorAll("#theme button")) {
    b.setAttribute("aria-pressed", String(b.dataset.themeChoice === theme));
  }
}

async function setTheme(theme) {
  const before = state.theme;
  if (theme === before) return;
  showTheme(theme);
  try {
    await api("/api/prefs", "POST", { theme });
  } catch (err) {
    showTheme(before);
    announce(`Could not save the theme: ${err.message}`);
  }
}

// ---------- Assistant ----------

// POSIX shell quoting, for the Claude Code command line.
function shellQuote(arg) {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`;
}

function codeBlock(label, text, note) {
  const pre = h("pre", { class: "code mono", tabindex: "0" }, text);
  const btn = h("button", { class: "btn sm", type: "button" }, icon("copy"), h("span", {}, "Copy"));
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(text);
      btn.replaceChildren(icon("check"), h("span", {}, "Copied"));
      announce(`${label} copied`);
      setTimeout(() => btn.replaceChildren(icon("copy"), h("span", {}, "Copy")), 2000);
    } catch {
      // No clipboard access: select the text so a keyboard copy works.
      getSelection().selectAllChildren(pre);
      pre.focus();
      announce("Selected. Press Command C or Control C to copy.");
    }
  });
  return h(
    "div",
    { class: "snippet" },
    h("div", { class: "snippet-head" }, h("h3", {}, label), btn),
    pre,
    note ? h("p", { class: "help" }, note) : null,
  );
}

function renderAssist() {
  const body = document.getElementById("assist-body");
  const m = state.mcp;
  if (!m) {
    body.replaceChildren(
      h("p", { class: "help" }, "Start ", h("span", { class: "mono" }, "fujin mcp"), " from your MCP client, with the same --root options you give fujin ui."),
    );
    return;
  }
  const line = [m.command, ...m.args].map(shellQuote).join(" ");
  const desktop = JSON.stringify({ mcpServers: { fujin: { command: m.command, args: m.args } } }, null, 2);
  body.replaceChildren(
    codeBlock("Claude Code", `claude mcp add fujin -- ${line}`, "Run it in a terminal. Add --scope user to have it in every project."),
    codeBlock("Claude Desktop", desktop, "Merge it into claude_desktop_config.json (Settings, Developer, Edit Config), then restart Claude Desktop."),
  );
}

// The CLI as this window starts it, without the folders.
function cliPrefix() {
  return state.cli ? [state.cli.command, ...state.cli.args] : ["fujin"];
}

// PowerShell quoting, for the Windows alias.
function psQuote(arg) {
  return `'${arg.replaceAll("'", "''")}'`;
}

function renderCliHelp() {
  const body = document.getElementById("cli-body");
  if (!state.cli) {
    body.replaceChildren(h("p", { class: "help" }, "Run ", h("span", { class: "mono" }, "fujin --help"), " in a terminal to list every command."));
    return;
  }
  const prefix = cliPrefix();
  const windows = /Windows/.test(navigator.userAgent);
  const alias = windows
    ? `function fujin { & ${prefix.map(psQuote).join(" ")} @args }`
    : `alias fujin=${shellQuote(prefix.map(shellQuote).join(" "))}`;
  body.replaceChildren(
    codeBlock("This window's folders", [...prefix, "scan", ...state.cli.discovery].map(shellQuote).join(" "), "Paste it into a terminal to list the same projects as this window."),
    codeBlock(
      windows ? "A fujin command for PowerShell" : "A fujin alias",
      alias,
      windows
        ? "Add it to your PowerShell profile ($PROFILE) to type fujin instead of the full path."
        : "Add it to ~/.zshrc or ~/.bashrc to type fujin instead of the full path.",
    ),
  );
}

// ---------- Panels ----------

const PANELS = { help: "help-open", cmd: "cmd-open", activity: "activity-open" };

function setPanel(name, open) {
  for (const [id, button] of Object.entries(PANELS)) {
    const show = open && id === name;
    const panel = document.getElementById(id);
    const was = !panel.hidden;
    panel.hidden = !show;
    document.getElementById(button).setAttribute("aria-expanded", String(show));
    if (was && !show && id === name) {
      renderAssistantChip();
      // The assistant may have left while its panel was open, and its chip with it.
      const back = document.getElementById(button);
      (back.hidden ? document.getElementById("help-open") : back).focus();
    }
  }
  if (!open) return;
  if (name === "help") {
    renderAssist();
    renderCliHelp();
  } else if (name === "activity") {
    renderActivity();
  } else {
    renderCommands();
  }
  // The panel sits at the top of the scrolling area; only that area moves.
  document.getElementById("main").scrollTo({ top: 0 });
  document.getElementById(`${name}-close`).focus();
}

function setHelpTab(tab, focus = false) {
  for (const b of document.querySelectorAll("#help-tabs [role=tab]")) {
    const on = b.id === `tab-${tab}`;
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    document.getElementById(b.getAttribute("aria-controls")).hidden = !on;
    if (on && focus) b.focus();
  }
}

// ---------- Assistants connected over MCP ----------

// Every tool in src/mcp-tools.ts: while it runs, on a row, and once done.
// `changes` marks the ones that leave the page's data out of date.
const WORK = {
  list_projects: { now: () => "Reading projects", did: () => "Read the project list" },
  project_status: { now: (n) => `Reading ${n}`, did: (n) => `Read ${n}`, short: "reading" },
  refresh_project: { now: (n) => `Fetching ${n}`, did: (n) => `Fetched ${n}`, short: "fetching", changes: true },
  audit_project: { now: (n) => `Auditing ${n}`, did: (n) => `Audited ${n}`, short: "auditing", changes: true },
  audit_all: {
    now: (_, e) => (e.total ? `Auditing, ${e.done} of ${e.total}` : "Auditing projects"),
    did: () => "Audited projects",
    changes: true,
  },
  list_folders: { now: () => "Reading folders", did: () => "Read the added folders" },
  add_folder: { now: () => "Adding a folder", did: () => "Added a folder", changes: true, card: true },
  remove_folder: { now: () => "Removing a folder", did: () => "Removed a folder", changes: true, card: true },
  preview_fix: { now: (n) => `Previewing a fix on ${n}`, did: (n) => `Previewed a fix on ${n}`, short: "previewing a fix" },
  apply_fix: { now: (n) => `Fixing ${n}`, did: (n) => `Ran a fix on ${n}`, short: "fixing", changes: true, card: true, stays: true },
};
const doing = (e) => WORK[e.tool]?.now(e.project?.name ?? "a project", e) ?? "Working";
const didWhat = (e) => WORK[e.tool]?.did(e.project?.name ?? "a project") ?? e.tool;

function assistantOn(projectId) {
  for (const a of state.assistants.connected) {
    const e = a.current.find((c) => c.project?.id === projectId);
    if (e) return { client: a.client, tool: e.tool };
  }
  return null;
}

/** An element's text, touched only when it changes, so nothing flickers */
function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

function renderAssistantChip() {
  const { connected } = state.assistants;
  const chipEl = document.getElementById("activity-open");
  const work = connected.flatMap((a) => a.current);
  const names = [...new Set(connected.map((a) => a.client))];
  const who = names.length === 0 ? "No assistant" : names.length === 1 ? names[0] : `${names.length} assistants`;
  // Kept while its panel is open, so the button that closes it stays put.
  chipEl.hidden = connected.length === 0 && document.getElementById("activity").hidden;
  setText(document.getElementById("activity-label"), work.length ? `${who}: ${doing(work[0])}` : who);
  const label = connected.length
    ? `${names.join(" and ")} connected. ${work.length ? work.map(doing).join(". ") : "Idle"}. Assistant activity`
    : "No assistant connected. Assistant activity";
  if (chipEl.getAttribute("aria-label") !== label) {
    chipEl.setAttribute("aria-label", label);
    chipEl.title = label;
  }
  const look = work.length ? "busy" : "idle";
  if (chipEl.dataset.look !== look) {
    chipEl.dataset.look = look;
    document.getElementById("activity-icon").replaceChildren(icon(work.length ? "loader-circle" : "bot", work.length ? "spin" : ""));
  }
}

function renderActivity() {
  const { connected, recent } = state.assistants;
  document.getElementById("activity-body").replaceChildren(
    connected.length
      ? h(
          "ul",
          { class: "activity" },
          ...connected.map((a) =>
            h(
              "li",
              {},
              icon("bot"),
              h("b", {}, a.client),
              h("span", { class: "what" }, a.current.length ? a.current.map(doing).join(" · ") : "Connected, idle"),
              h("span", { class: "muted when" }, `since ${clock(a.connectedAt)}`),
            ),
          ),
        )
      : h("p", { class: "secondary" }, "No assistant is connected right now."),
    ...(recent.length
      ? [
          h("h3", { class: "sub" }, "Lately"),
          h(
            "ul",
            { class: "activity" },
            ...recent.map((e) =>
              h(
                "li",
                {},
                icon(e.ok ? "check" : "circle-alert"),
                h("span", { class: "what" }, didWhat(e), e.detail ? h("span", { class: "secondary" }, ` · ${tildify(e.detail)}`) : null),
                h("span", { class: "muted when" }, `${e.client}, ${clock(e.endedAt)}`),
              ),
            ),
          ),
        ]
      : []),
  );
}

function clock(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

const CARD_MS = 8000;

/** A card for a call that changed something. A fix's card waits to be closed. */
function showNotice(e) {
  showCard({
    title: `${e.client}: ${e.ok ? didWhat(e) : `${doing(e)} failed`}`,
    detail: e.detail ? tildify(e.detail) : "",
    mark: e.ok ? "bot" : "circle-alert",
    project: e.project && state.projects.find((x) => x.id === e.project.id),
    stays: WORK[e.tool]?.stays,
  });
}

function showCard({ title, detail, mark, project: p, stays }) {
  const box = document.getElementById("notices");
  let timer;
  const close = () => {
    clearTimeout(timer);
    card.remove();
  };
  const card = h(
    "div",
    { class: "notice", role: "group", "aria-label": title },
    icon(mark),
    h("div", { class: "notice-text" }, h("b", {}, title), detail ? h("span", { class: "secondary" }, detail) : null),
    p ? h("button", { class: "btn sm", type: "button", onclick: () => (close(), showProject(p.id)) }, "Show") : null,
    h("button", { class: "icon-btn", type: "button", "aria-label": `Dismiss: ${title}`, onclick: close }, icon("x")),
  );
  if (!stays) {
    const start = () => (timer = setTimeout(close, CARD_MS));
    const hold = () => clearTimeout(timer);
    card.addEventListener("pointerenter", hold);
    card.addEventListener("focusin", hold);
    card.addEventListener("pointerleave", start);
    card.addEventListener("focusout", start);
    start();
  }
  box.append(card);
  while (box.children.length > 3) box.firstElementChild.remove();
  announce(`${title}. ${detail}`);
}

function showProject(id) {
  state.open.add(id);
  state.filter = document.getElementById("filter").value = "";
  setView("all");
  const row = document.querySelector(`.project[data-id="${CSS.escape(id)}"]`);
  row?.scrollIntoView({ block: "center" });
  row?.querySelector('[data-action="toggle"]').focus();
}

/** Bring in what the assistant changed, redrawing only the rows that differ */
async function syncProjects() {
  const data = await api("/api/state");
  const before = state.projects;
  const same = before.length === data.projects.length && before.every((p, i) => p.id === data.projects[i].id);
  state.projects = data.projects;
  state.monitored = data.monitored || [];
  if (!same) return renderAll();
  data.projects.forEach((p, i) => {
    if (JSON.stringify(p) !== JSON.stringify(before[i])) updateRow(p.id);
  });
  renderHero();
}

const POLL_MS = 2000;
let seen = null; // ids of finished calls; null until the first answer
let auditedSoFar = "";

async function pollAssistants() {
  const next = await api("/api/assistants");
  const was = state.assistants;
  if (JSON.stringify(next) === JSON.stringify(was) && seen) return;
  const marked = () => new Set(state.assistants.connected.flatMap((a) => a.current.map((c) => c.project?.id)).filter(Boolean));
  const rowsBefore = marked();
  state.assistants = next;

  // What finished before this page opened is history, not news.
  const fresh = seen ? next.recent.filter((e) => !seen.has(e.id)) : [];
  seen = new Set(next.recent.map((e) => e.id));
  const progress = next.connected.flatMap((a) => a.current.filter((c) => c.tool === "audit_all").map((c) => `${c.id}:${c.done}`)).join();
  const stale = fresh.some((e) => WORK[e.tool]?.changes) || (progress && progress !== auditedSoFar);
  auditedSoFar = progress;
  if (stale) await syncProjects();

  for (const id of new Set([...rowsBefore, ...marked()])) updateRow(id);
  renderAssistantChip();
  if (!document.getElementById("activity").hidden) renderActivity();
  const names = (s) => [...new Set(s.connected.map((a) => a.client))];
  const joined = names(next).filter((n) => !names(was).includes(n));
  if (joined.length) announce(`${joined.join(" and ")} connected`);
  // Oldest first, so the newest card is last.
  for (const e of fresh.reverse()) if (WORK[e.tool]?.card) showNotice(e);
}

function watchAssistants() {
  let timer;
  let busy = false;
  const tick = async () => {
    clearTimeout(timer);
    if (busy || document.hidden) return;
    busy = true;
    let wait = POLL_MS;
    try {
      await pollAssistants();
    } catch {
      // fujin itself has stopped or restarted: nothing here can be vouched for.
      const had = state.assistants.connected.length > 0;
      state.assistants = { connected: [], recent: state.assistants.recent };
      renderAssistantChip();
      if (had) renderList();
      wait = POLL_MS * 5;
    }
    busy = false;
    timer = setTimeout(tick, wait);
  };
  document.addEventListener("visibilitychange", tick);
  void tick();
}

// ---------- Commands ----------

function spec() {
  return state.commands.find((c) => c.id === state.cmd.id) || state.commands[0];
}

function flagValue(flag) {
  const v = Object.hasOwn(state.cmd.values, flag.name) ? state.cmd.values[flag.name] : flag.default;
  if (flag.kind === "toggle") return v === true;
  return typeof v === "string" ? v.trim() : "";
}

// The same rules as commandArgs in src/commands.ts; the server checks again.
function buildArgs(c) {
  const args = [c.id];
  for (const flag of c.flags) {
    const v = flagValue(flag);
    if (flag.kind === "toggle") {
      if (v) args.push(`--${flag.name}`);
    } else if (v) {
      if (v.startsWith("-")) return { args, error: `${flag.label} can't start with a dash.` };
      args.push(`--${flag.name}`, v);
    } else if (flag.required) {
      return { args, error: `${flag.label} is needed.` };
    }
  }
  return { args, error: null };
}

function runReason(c) {
  if (c.runs === "never") return `${c.id} changes your repositories, so it runs from a terminal.`;
  if (c.runs === "dry-run") {
    if (!flagValue(c.flags.find((f) => f.name === "dry-run"))) return "Without a dry run this changes your repositories, so it runs from a terminal.";
    const writer = c.flags.find((f) => f.writes && flagValue(f));
    if (writer) return `“${writer.label}” can change your repositories, so this runs from a terminal.`;
  }
  return null;
}

function renderCommands() {
  const c = spec();
  if (!c) return;
  const pick = document.getElementById("cmd-pick");
  if (!pick.childElementCount) {
    pick.replaceChildren(
      ...state.commands.map((cmd) =>
        h("button", { type: "button", "data-cmd": cmd.id, onclick: () => {
          if (state.cmd.id === cmd.id) return;
          state.cmd.id = cmd.id;
          state.cmd.values = {};
          if (!state.cmd.running) {
            document.getElementById("cmd-output").hidden = true;
            document.getElementById("cmd-status").textContent = "";
          }
          renderCommands();
        } }, cmd.id),
      ),
    );
  }
  for (const b of pick.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.cmd === c.id));
  document.getElementById("cmd-summary").textContent = c.summary;

  const fieldset = document.getElementById("cmd-flags");
  const legend = fieldset.querySelector("legend");
  if (fieldset.dataset.cmd !== c.id) {
    fieldset.dataset.cmd = c.id;
    fieldset.replaceChildren(legend, ...(c.flags.length ? c.flags.map(flagControl) : [h("p", { class: "help" }, "No options: it uses this window's folders.")]));
  }
  renderCommandLine();
}

function flagControl(flag) {
  const id = `flag-${flag.name}`;
  const set = (v) => {
    state.cmd.values[flag.name] = v;
    renderCommandLine();
  };
  if (flag.kind === "toggle") {
    const input = h("input", { type: "checkbox", id, onchange: (e) => set(e.target.checked) });
    input.checked = flagValue(flag);
    return h(
      "label",
      { class: "check", for: id },
      input,
      h("span", { class: "check-text" },
        h("span", {}, flag.label, flag.writes ? h("span", { class: "chip warn tiny", title: "Can change your repositories" }, icon("lock"), "terminal") : null),
        flag.help ? h("span", { class: "help" }, flag.help) : null,
        h("span", { class: "mono muted" }, `--${flag.name}`),
      ),
    );
  }
  const control =
    flag.kind === "choice"
      ? h("select", { class: "field", id, onchange: (e) => set(e.target.value) }, h("option", { value: "" }, "Default"), ...flag.choices.map((x) => h("option", { value: x }, x)))
      : h("input", { class: "field mono", id, type: "text", placeholder: flag.placeholder || "", autocomplete: "off", spellcheck: "false", oninput: (e) => set(e.target.value) });
  control.value = flagValue(flag);
  return h("div", { class: "text-flag" }, h("label", { for: id }, flag.label, " ", h("span", { class: "mono muted" }, `--${flag.name}`)), control);
}

function renderCommandLine() {
  const c = spec();
  const { args, error } = buildArgs(c);
  const discovery = c.discovery && state.cli ? state.cli.discovery : [];
  const line = [...cliPrefix(), ...args, ...discovery].map(shellQuote).join(" ");
  document.getElementById("cmd-line").replaceChildren(codeBlock("Command line", line, error ? null : c.discovery ? "It includes this window's folders." : null));
  const reason = error || runReason(c);
  const run = document.getElementById("cmd-run");
  const busy = state.cmd.running !== null;
  run.disabled = Boolean(reason) || busy || !state.cli;
  const why = document.getElementById("cmd-why");
  why.classList.toggle("error", Boolean(error));
  why.replaceChildren(...(reason ? [icon(error ? "circle-alert" : "lock"), h("span", {}, reason)] : []));
}

// Colour codes, should a tool print any despite NO_COLOR.
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const OUTPUT_LIMIT = 200_000;

async function runCommand() {
  const c = spec();
  if (state.cmd.running || runReason(c) || buildArgs(c).error) return;
  const controller = new AbortController();
  state.cmd.running = controller;
  const out = document.getElementById("cmd-output");
  const status = document.getElementById("cmd-status");
  const stop = document.getElementById("cmd-stop");
  out.hidden = false;
  out.textContent = "";
  stop.hidden = false;
  status.textContent = `Running ${c.id}…`;
  renderCommandLine();
  stop.focus();

  const append = (text) => {
    const pinned = out.scrollHeight - out.scrollTop - out.clientHeight < 24;
    let next = out.textContent + text.replace(ANSI, "");
    if (next.length > OUTPUT_LIMIT) next = "…\n" + next.slice(-OUTPUT_LIMIT);
    out.textContent = next;
    if (pinned) out.scrollTop = out.scrollHeight;
  };

  let result = "";
  try {
    const res = await fetch("/api/commands/run", {
      method: "POST",
      headers: { "x-fujin-token": TOKEN, "content-type": "application/json" },
      body: JSON.stringify({ command: c.id, values: state.cmd.values }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const event = JSON.parse(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
        if (event.type === "output") append(event.text);
        else if (event.type === "exit") {
          result = event.code === 0 ? "Finished." : event.code === null ? "Stopped." : `Finished with exit code ${event.code}.`;
        }
      }
    }
  } catch (err) {
    result = controller.signal.aborted ? "Stopped." : `Could not run it: ${err.message}`;
  } finally {
    state.cmd.running = null;
    stop.hidden = true;
    status.textContent = result || "Stopped.";
    announce(`${c.id}: ${status.textContent}`);
    renderCommandLine();
    if (document.activeElement === stop || document.activeElement === document.body) document.getElementById("cmd-run").focus();
  }
}

// ---------- First-run steps ----------

function folderChips() {
  const roots = [];
  const d = state.cli?.discovery || [];
  for (let i = 0; i < d.length - 1; i++) if (d[i] === "--root" || d[i] === "--project") roots.push(d[++i]);
  const all = [...new Set([...roots, ...state.monitored])];
  return all.length ? h("ul", { class: "intro-folders" }, ...all.map((f) => h("li", { class: "chip mono" }, tildify(f)))) : null;
}

const intro = { step: 0, audit: true };

function introSteps() {
  const n = state.projects.length;
  return [
    {
      title: "Welcome to fujin",
      body: () => [
        h("p", {}, "fujin watches the dependencies of every project in your folders: open advisories, branches, work not yet pushed, and CI."),
        h("p", {}, "It changes your files only when you press a pull button, which moves a branch forward to match origin. It never installs, commits or pushes."),
      ],
    },
    {
      title: n ? `${n} ${n === 1 ? "project" : "projects"} found` : "No projects yet",
      body: () => [
        h("p", {}, n ? "fujin looked a few levels down in these folders:" : "fujin found no projects in these folders:"),
        folderChips(),
        h("p", { class: "secondary" }, "Missing one? ", h("b", {}, "Add folder"), " above the list watches another folder, here and for your assistant."),
      ],
    },
    {
      title: "Audit them",
      body: () => {
        const box = h("input", { type: "checkbox", id: "intro-audit", onchange: (e) => (intro.audit = e.target.checked) });
        box.checked = intro.audit;
        return [
          h("p", {}, "An audit asks each project's package manager which dependencies have known advisories. It reads only, and your config's ignore rules apply."),
          n
            ? h("label", { class: "check", for: "intro-audit" }, box, h("span", { class: "check-text" }, h("span", {}, "Audit every project when I finish"), h("span", { class: "help" }, "Or later, with Audit all in the title bar.")))
            : null,
        ];
      },
    },
    {
      title: "Fix, and ask for help",
      body: () => [
        h("p", {}, h("b", {}, "Commands"), " builds the fujin line for a fix, a push or a release. Scans and dry runs run right in the app; the rest you paste into a terminal."),
        h("p", {}, h("b", {}, "Help"), " shows how to use the command line and how to connect Claude or another assistant over MCP."),
      ],
    },
  ];
}

function renderIntro() {
  const steps = introSteps();
  const step = steps[intro.step];
  const last = intro.step === steps.length - 1;
  document.getElementById("intro-count").textContent = `${intro.step + 1} of ${steps.length}`;
  document.getElementById("intro-body").replaceChildren(
    ...[
      intro.step === 0 ? h("img", { class: "intro-icon", src: "/fujin-128.png", width: "48", height: "48", alt: "" }) : null,
      h("h2", { id: "intro-title", tabindex: "-1" }, step.title),
      ...step.body(),
    ].filter(Boolean),
  );
  document.getElementById("intro-dots").replaceChildren(...steps.map((_, i) => h("i", { class: i === intro.step ? "on" : "" })));
  document.getElementById("intro-back").hidden = intro.step === 0;
  document.getElementById("intro-next").replaceChildren(...[h("span", {}, last ? "Finish" : "Next"), last ? null : icon("arrow-right")].filter(Boolean));
}

function openIntro() {
  intro.step = 0;
  renderIntro();
  const dialog = document.getElementById("intro");
  if (!dialog.open) dialog.showModal();
  document.getElementById("intro-next").focus();
}

function moveIntro(by) {
  intro.step = Math.max(0, Math.min(introSteps().length - 1, intro.step + by));
  renderIntro();
  document.getElementById("intro-title").focus();
}

async function closeIntro(finished) {
  const dialog = document.getElementById("intro");
  if (dialog.open) dialog.close();
  if (!state.introSeen) {
    state.introSeen = true;
    await api("/api/prefs", "POST", { introSeen: true }).catch(() => {});
  }
  if (finished && intro.audit && state.projects.length) void bulk("audit");
}

function setView(view) {
  state.view = view;
  for (const b of document.querySelectorAll("#view button")) b.setAttribute("aria-pressed", String(b.dataset.view === view));
  renderList();
}

// ---------- Boot ----------

for (const el of document.querySelectorAll("[data-icon]")) el.replaceChildren(icon(el.dataset.icon));
for (const b of document.querySelectorAll("#view button")) b.addEventListener("click", () => setView(b.dataset.view));
document.getElementById("filter").addEventListener("input", (e) => {
  state.filter = e.target.value;
  renderList();
});
document.getElementById("audit-all").addEventListener("click", () => bulk("audit"));
document.getElementById("add-open").addEventListener("click", () => setAddOpen(form().hidden));
document.getElementById("add-cancel").addEventListener("click", () => setAddOpen(false));
document.getElementById("add-browse").hidden = !canBrowse;
document.getElementById("add-browse").addEventListener("click", browseFolder);
setUpUpdates();
document.getElementById("add-form").addEventListener("submit", addFolder);
document.getElementById("add-form").addEventListener("keydown", (e) => {
  if (e.key === "Escape") setAddOpen(false);
});
document.getElementById("pull-all").addEventListener("click", () => bulk("pull"));
document.getElementById("pulls-close").addEventListener("click", () => {
  document.getElementById("pulls").hidden = true;
  document.getElementById("pull-all").focus();
});
document.getElementById("refresh-all").addEventListener("click", () => bulk("refresh"));
for (const b of document.querySelectorAll("#theme button")) b.addEventListener("click", () => setTheme(b.dataset.themeChoice));
showTheme(document.documentElement.dataset.theme || "system");
for (const name of Object.keys(PANELS)) {
  document.getElementById(PANELS[name]).addEventListener("click", () => setPanel(name, document.getElementById(name).hidden));
  document.getElementById(`${name}-close`).addEventListener("click", () => setPanel(name, false));
  document.getElementById(name).addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !state.cmd.running) setPanel(name, false);
  });
}
for (const b of document.querySelectorAll("#help-tabs [role=tab]")) b.addEventListener("click", () => setHelpTab(b.id.slice(4)));
document.getElementById("help-tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const tabs = [...document.querySelectorAll("#help-tabs [role=tab]:not([hidden])")];
  const at = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const next = tabs[(at + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
  setHelpTab(next.id.slice(4), true);
});
document.getElementById("activity-setup").addEventListener("click", () => {
  setHelpTab("assistant");
  setPanel("help", true);
});
document.getElementById("cli-to-cmd").addEventListener("click", () => setPanel("cmd", true));
document.getElementById("intro-again").addEventListener("click", openIntro);
document.getElementById("cmd-run").addEventListener("click", runCommand);
document.getElementById("cmd-stop").addEventListener("click", () => state.cmd.running?.abort());
document.getElementById("intro-next").addEventListener("click", () => {
  if (intro.step === introSteps().length - 1) void closeIntro(true);
  else moveIntro(1);
});
document.getElementById("intro-back").addEventListener("click", () => moveIntro(-1));
document.getElementById("intro-skip").addEventListener("click", () => void closeIntro(false));
// Escape closes a modal dialog by itself; count that as skipping.
document.getElementById("intro").addEventListener("cancel", (e) => {
  e.preventDefault();
  void closeIntro(false);
});

// Skeleton rows keep the layout still while the first status loads.
document.getElementById("list").replaceChildren(
  ...Array.from({ length: 6 }, () =>
    h("div", { class: "project skeleton" }, h("div", { class: "row" }, h("span", { class: "level unknown" }), h("div", { class: "body" }, h("div", { class: "bone", style: "width:30%" }), h("div", { class: "bone", style: "width:55%" })))),
  ),
);

load()
  .then(() => {
    renderToolbarButtons();
    watchAssistants();
    if (!state.introSeen) openIntro();
  })
  .catch((err) => {
    document.getElementById("list").replaceChildren(h("div", { class: "empty" }, `Could not load status: ${err.message}`));
    document.getElementById("list").removeAttribute("aria-busy");
    document.getElementById("main").classList.remove("loading");
  });
