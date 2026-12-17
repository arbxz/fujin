import fs from "node:fs/promises";
import path from "node:path";
import consola from "consola";
import { execa } from "execa";
import semver from "semver";
import { readSelector } from "./overrides.js";
import type {
  FujinConfig,
  ProjectReport,
  UpgradeResearch,
  UpgradeDependent,
  UpgradeRoute,
} from "./types.js";
import { timeoutMs } from "./types.js";

/**
 * Research the advisories whose only fix is a newer major.
 *
 * fujin will not cross a major on its own (see confineToRemedyMajor), so
 * these come back to the owner as a decision. A bare "needs a major upgrade"
 * leaves all the work of that decision undone. In arbxz on 2026-12-04 the
 * deciding facts were three lookups away: tar 8's changelog ("Remove callbacks
 * and Node.js streams"), the line in the Sanity CLI that pipes tar's output
 * as a Node stream, and the latest Sanity CLI still declaring tar ^7.
 *
 * So for each one this retrieves, from the package's own sources rather than
 * anyone's memory of it:
 * - the release notes for the versions the upgrade crosses,
 * - every installed package that depends on it, the range it declares, and
 *   the lines in its shipped code that import it,
 * - whether the latest release of each dependent accepts the fixed version,
 * and turns that into a verdict. Whatever cannot be retrieved is listed as
 * such, never guessed.
 */

/** What one upgrade needs: the package, the version that fixes it, why. */
export interface ResearchTarget {
  name: string;
  /** Lowest version that clears the advisories */
  needed: string;
  advisories: UpgradeResearch["advisories"];
}

/** One installed copy of a package, as found under node_modules. */
export interface InstalledPackage {
  name: string;
  version: string;
  dir: string;
  dependencies: Record<string, string>;
}

/** How research talks to the outside world, replaceable in tests. */
export interface ResearchIO {
  /** `npm view <spec> <fields...> --json`, parsed; null when it fails */
  npmView: (spec: string, fields: string[], cwd: string) => Promise<unknown>;
  /** GET a URL as text; null on any failure or non-2xx */
  fetchText: (url: string) => Promise<string | null>;
}

const MAX_DEPENDENTS = 8;
const MAX_CALL_SITES = 3;
const MAX_FILES_PER_DEPENDENT = 1500;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_NOTE_LINES = 24;
const MAX_ROUTES_PER_DEPENDENT = 3;
const MAX_ROUTE_DEPTH = 8;
const MAX_ROUTE_LOOKUPS = 24;
const CHANGELOG_FILES = ["CHANGELOG.md", "changelog.md", "CHANGES.md", "HISTORY.md", "History.md"];

// ─── Targets ──────────────────────────────────────────────────────────────

/** "tar@<8.0.0: \">=8.0.0\"" → the package and the floor of its remedy */
export function parseMajorOnlyEntry(
  entry: string,
): { name: string; needed: string } | null {
  const m = /^(@?[^@\s]+)@[^:]*: "(?:>=)?\s*(\d+\.\d+\.\d+)/.exec(entry);
  return m ? { name: m[1], needed: m[2] } : null;
}

/**
 * The upgrades a report leaves for the owner: override entries the fix
 * dropped for crossing a major, and advisories the audit already marked as
 * needing one, when the patched version can be read from the range.
 */
export function researchTargets(report: ProjectReport): ResearchTarget[] {
  const byName = new Map<string, ResearchTarget>();
  const vulns = report.audit.vulnerabilities;

  const add = (name: string, needed: string) => {
    const existing = byName.get(name);
    if (existing) {
      if (semver.gt(needed, existing.needed)) existing.needed = needed;
      return;
    }
    byName.set(name, {
      name,
      needed,
      advisories: vulns
        .filter((v) => v.name === name && !v.inheritedFrom)
        .map((v) => ({ title: v.title, url: v.url, severity: v.severity })),
    });
  };

  for (const entry of report.fix?.majorOnlyOverrides ?? []) {
    const parsed = parseMajorOnlyEntry(entry);
    if (parsed && semver.valid(parsed.needed)) add(parsed.name, parsed.needed);
  }

  for (const v of vulns) {
    if (!v.fixIsBreaking || v.inheritedFrom) continue;
    const upper = fixedRelease(v.range);
    if (upper) add(v.name, upper);
  }

  // The upgrade has to clear every advisory on the package, not only the one
  // whose override was dropped: tar's dropped entries asked for 8.0.0, but
  // another advisory is only fixed in 8.0.2, and a dependent declaring
  // ^8.0.2 accepts the real target while rejecting 8.0.0.
  for (const target of byName.values()) {
    for (const v of vulns) {
      if (v.name !== target.name || v.inheritedFrom) continue;
      const fixed = fixedRelease(v.range);
      if (fixed && semver.gt(fixed, target.needed)) target.needed = fixed;
    }
  }

  return [...byName.values()];
}

/** "<8.0.2" names the fixed release; "<=8.0.1" does not, so that gives null. */
function fixedRelease(range: string): string | null {
  const upper = readSelector(range)?.upper;
  if (!upper || upper.inclusive) return null;
  return upper.version.join(".");
}

// ─── Installed tree ───────────────────────────────────────────────────────

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(file, "utf-8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function depsOf(pkg: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of ["peerDependencies", "optionalDependencies", "dependencies"]) {
    const block = pkg[field];
    if (!block || typeof block !== "object") continue;
    for (const [k, v] of Object.entries(block)) {
      if (typeof v === "string") out[k] = v;
    }
  }
  return out;
}

/**
 * Every package installed under a project's node_modules: nested npm trees,
 * pnpm's .pnpm store and yarn's flat layout alike. Symlinks are followed once
 * and deduplicated by real path, so pnpm's links are not counted twice.
 */
export async function scanInstalled(projectPath: string): Promise<InstalledPackage[]> {
  const found = new Map<string, InstalledPackage>();
  const queue: string[] = [path.join(projectPath, "node_modules")];
  const visitedModules = new Set<string>();

  const visitPackage = async (dir: string) => {
    let real: string;
    try {
      real = await fs.realpath(dir);
    } catch {
      return;
    }
    if (found.has(real)) return;
    const pkg = await readJson(path.join(real, "package.json"));
    if (!pkg || typeof pkg.name !== "string" || typeof pkg.version !== "string") return;
    found.set(real, {
      name: pkg.name,
      version: pkg.version,
      dir: real,
      dependencies: depsOf(pkg),
    });
    queue.push(path.join(real, "node_modules"));
  };

  while (queue.length > 0) {
    const modules = queue.shift();
    if (!modules) break;
    let realModules: string;
    try {
      realModules = await fs.realpath(modules);
    } catch {
      continue;
    }
    if (visitedModules.has(realModules)) continue;
    visitedModules.add(realModules);

    let entries: string[];
    try {
      entries = await fs.readdir(realModules);
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry === ".bin") continue;
      const full = path.join(realModules, entry);
      if (entry === ".pnpm") {
        // Each store entry is <name>@<version>/node_modules/<name>
        let store: string[] = [];
        try {
          store = await fs.readdir(full);
        } catch {
          // no store to read
        }
        for (const s of store) queue.push(path.join(full, s, "node_modules"));
        continue;
      }
      if (entry.startsWith(".")) continue;
      if (entry.startsWith("@")) {
        let scoped: string[] = [];
        try {
          scoped = await fs.readdir(full);
        } catch {
          // unreadable scope
        }
        for (const s of scoped) await visitPackage(path.join(full, s));
        continue;
      }
      await visitPackage(full);
    }
  }

  return [...found.values()];
}

// ─── Call sites ───────────────────────────────────────────────────────────

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/**
 * Lines in a file that load a package: static and dynamic imports, require,
 * and re-exports, of the package itself or one of its subpaths.
 */
export function findImports(
  source: string,
  name: string,
): { line: number; code: string }[] {
  const spec = `["'\`]${escapeRegExp(name)}(?:/[^"'\`]*)?["'\`]`;
  const pattern = new RegExp(
    `(?:\\bfrom\\s*${spec}|\\brequire\\s*\\(\\s*${spec}\\s*\\)|\\bimport\\s*\\(\\s*${spec}\\s*\\)|^\\s*import\\s+${spec})`,
  );
  const hits: { line: number; code: string }[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];
    // Minified bundles put a whole program on one line; keep the excerpt short.
    if (!pattern.test(text)) continue;
    const m = pattern.exec(text);
    const at = m ? Math.max(0, m.index - 60) : 0;
    const code = text.slice(at, at + 140).trim();
    hits.push({ line: i + 1, code });
  }
  return hits;
}

const CODE_FILE = /\.(?:m?js|cjs)$/;
const SKIP_DIR = /^(?:node_modules|test|tests|__tests__|\.git|docs?|examples?)$/;

async function codeFiles(root: string): Promise<string[]> {
  const files: string[] = [];
  const stack = [root];
  while (stack.length > 0 && files.length < MAX_FILES_PER_DEPENDENT) {
    const dir = stack.pop();
    if (!dir) break;
    let entries: import("node:fs").Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIR.test(e.name)) stack.push(full);
      } else if (e.isFile() && CODE_FILE.test(e.name)) {
        files.push(full);
      }
    }
  }
  return files.sort();
}

/** Where a dependent's shipped code loads the package, first few hits. */
export async function findCallSites(
  dependentDir: string,
  name: string,
): Promise<UpgradeDependent["callSites"]> {
  const sites: UpgradeDependent["callSites"] = [];
  for (const file of await codeFiles(dependentDir)) {
    try {
      const stat = await fs.stat(file);
      if (stat.size > MAX_FILE_BYTES) continue;
      const source = await fs.readFile(file, "utf-8");
      if (!source.includes(name)) continue;
      for (const hit of findImports(source, name)) {
        sites.push({ file: path.relative(dependentDir, file), ...hit });
        if (sites.length >= MAX_CALL_SITES) return sites;
      }
    } catch {
      // unreadable file: skip it
    }
  }
  return sites;
}

// ─── Release notes ────────────────────────────────────────────────────────

/** "git+https://github.com/isaacs/node-tar.git" → isaacs/node-tar */
export function parseGitHubRepo(url: string): { owner: string; repo: string } | null {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#]+?)(?:\.git)?(?:[/#].*)?$/.exec(url.trim());
  return m ? { owner: m[1], repo: m[2] } : null;
}

/** The version a changelog heading or a release tag names, if any. */
export function headingVersion(text: string): string | null {
  const m = /(?:^|[\s[v@])(\d+)\.(\d+)(?:\.(\d+))?(?![\d.])/.exec(text);
  if (!m) return null;
  return `${m[1]}.${m[2]}.${m[3] ?? "0"}`;
}

/**
 * The parts of a changelog that cover versions after `from`, up to and
 * including `to`. Inside them, a "Breaking" subsection is preferred over the
 * full notes, since that is what an owner deciding on a major needs.
 */
export function extractNotes(markdown: string, from: string, to: string): string[] {
  const lines = markdown.split("\n");
  const picked: string[] = [];
  let level = 0;
  let inRange = false;

  for (const line of lines) {
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const version = headingVersion(heading[2]);
      if (version && (level === 0 || heading[1].length <= level)) {
        level = heading[1].length;
        inRange = semver.gt(version, from) && semver.lte(version, to);
        if (inRange) picked.push(line.trim());
        continue;
      }
    }
    if (inRange && line.trim() !== "") picked.push(line.trimEnd());
  }

  const breaking: string[] = [];
  let inBreaking = false;
  let breakingLevel = 0;
  for (const line of picked) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      if (/breaking/i.test(heading[2])) {
        inBreaking = true;
        breakingLevel = heading[1].length;
        breaking.push(line);
        continue;
      }
      if (inBreaking && heading[1].length <= breakingLevel) inBreaking = false;
    }
    if (inBreaking) breaking.push(line);
  }

  const chosen = breaking.length > 0 ? breaking : picked;
  if (chosen.length <= MAX_NOTE_LINES) return chosen;
  return [...chosen.slice(0, MAX_NOTE_LINES), `… ${String(chosen.length - MAX_NOTE_LINES)} more line(s) at the source`];
}

async function retrieveNotes(
  name: string,
  from: string,
  to: string,
  cwd: string,
  io: ResearchIO,
  missing: string[],
): Promise<UpgradeResearch["releaseNotes"]> {
  const repoField = await io.npmView(name, ["repository.url"], cwd);
  const url = typeof repoField === "string" ? repoField : null;
  if (!url) {
    missing.push(`release notes: the registry names no repository for ${name}`);
    return undefined;
  }
  const repo = parseGitHubRepo(url);
  if (!repo) {
    missing.push(`release notes: ${name}'s repository is not on GitHub (${url})`);
    return undefined;
  }
  const base = `https://github.com/${repo.owner}/${repo.repo}`;

  for (const file of CHANGELOG_FILES) {
    const text = await io.fetchText(
      `https://raw.githubusercontent.com/${repo.owner}/${repo.repo}/HEAD/${file}`,
    );
    if (!text) continue;
    const excerpt = extractNotes(text, from, to);
    if (excerpt.length > 0) return { source: `${base}/blob/HEAD/${file}`, excerpt };
  }

  const releases = await io.fetchText(
    `https://api.github.com/repos/${repo.owner}/${repo.repo}/releases?per_page=100`,
  );
  if (releases) {
    try {
      const list = JSON.parse(releases) as { tag_name?: string; body?: string; html_url?: string }[];
      const asMarkdown = list
        .filter((r) => r.tag_name)
        .map((r) => `## ${r.tag_name ?? ""}\n${r.body ?? ""}`)
        .join("\n");
      const excerpt = extractNotes(asMarkdown, from, to);
      if (excerpt.length > 0) return { source: `${base}/releases`, excerpt };
    } catch {
      // not the JSON we expected
    }
  }

  missing.push(`release notes: found no changelog or release covering ${from} → ${to} in ${base}`);
  return undefined;
}

// ─── Dependents ───────────────────────────────────────────────────────────

function accepts(range: string | undefined, version: string): boolean {
  if (!range) return false;
  try {
    return semver.satisfies(version, range, { includePrerelease: false });
  } catch {
    return false;
  }
}

/**
 * Whether a declared range admits some release that clears the advisories,
 * that is, any version at or above `needed`.
 *
 * arbxz, 2026-12-14: tar's dropped override asked for 8.0.0, and the latest
 * @sanity/cli, @sanity/workbench-cli and skills declare ^8.1.2 or ^8.1.5.
 * Testing exactly 8.0.0 against those ranges reported "No release … accepts
 * tar 8.0.0 yet", when every one of them takes a patched tar 8.
 */
export function acceptsFix(range: string | undefined, needed: string): boolean {
  if (!range) return false;
  try {
    return semver.intersects(range, `>=${needed}`, { includePrerelease: false });
  } catch {
    return accepts(range, needed);
  }
}

/** The lowest release at or above `needed` that a range admits. */
export function lowestAccepted(range: string | undefined, needed: string): string {
  if (!range) return needed;
  try {
    const floor = semver.minVersion(new semver.Range(`${range} >=${needed}`));
    return floor ? floor.version : needed;
  } catch {
    return needed;
  }
}

async function latestOf(
  dependent: string,
  name: string,
  needed: string,
  cwd: string,
  io: ResearchIO,
): Promise<UpgradeDependent["latest"]> {
  const view = await io.npmView(
    dependent,
    ["version", "dependencies", "peerDependencies", "optionalDependencies"],
    cwd,
  );
  if (!view || typeof view !== "object" || Array.isArray(view)) return undefined;
  const v = view as Record<string, unknown>;
  if (typeof v.version !== "string") return undefined;
  const declares = depsOf(v)[name];
  return {
    version: v.version,
    declares,
    acceptsNeeded: declares === undefined ? true : acceptsFix(declares, needed),
  };
}

// ─── Routes to a direct dependency ────────────────────────────────────────

/**
 * Where an installed package's dependency resolves: Node's own lookup, from
 * its directory up through each node_modules to the project's. That covers
 * nested npm trees, pnpm's sibling links and yarn's flat layout. A tree
 * without the links (a partial install) falls back to any installed copy
 * the declared range admits.
 */
async function resolveDependency(
  fromDir: string,
  name: string,
  range: string,
  projectPath: string,
  byDir: Map<string, InstalledPackage>,
  installed: InstalledPackage[],
): Promise<InstalledPackage | undefined> {
  const top = path.resolve(projectPath);
  let dir = path.resolve(fromDir);
  for (;;) {
    try {
      const hit = byDir.get(await fs.realpath(path.join(dir, "node_modules", name)));
      if (hit) return hit;
    } catch {
      // not installed at this level
    }
    if (dir === top || !dir.startsWith(top)) break;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  const copies = installed
    .filter((p) => p.name === name && accepts(range, p.version))
    .sort((a, b) => semver.rcompare(a.version, b.version));
  return copies[0];
}

/** Who depends on whom in the installed tree, and which copies are the project's own. */
interface TreeIndex {
  parents: Map<InstalledPackage, InstalledPackage[]>;
  roots: Map<InstalledPackage, string>;
}

const treeIndexes = new WeakMap<InstalledPackage[], Promise<TreeIndex>>();

function indexTree(
  installed: InstalledPackage[],
  projectPath: string,
  rootDependencies: Record<string, string>,
): Promise<TreeIndex> {
  const cached = treeIndexes.get(installed);
  if (cached) return cached;
  const built = (async () => {
    const byDir = new Map(installed.map((p) => [p.dir, p]));
    const parents = new Map<InstalledPackage, InstalledPackage[]>();
    for (const pkg of installed) {
      for (const [name, range] of Object.entries(pkg.dependencies)) {
        const child = await resolveDependency(pkg.dir, name, range, projectPath, byDir, installed);
        if (!child || child === pkg) continue;
        const list = parents.get(child) ?? [];
        list.push(pkg);
        parents.set(child, list);
      }
    }
    const roots = new Map<InstalledPackage, string>();
    for (const [name, range] of Object.entries(rootDependencies)) {
      const pkg = await resolveDependency(projectPath, name, range, projectPath, byDir, installed);
      if (pkg) roots.set(pkg, name);
    }
    return { parents, roots };
  })();
  treeIndexes.set(installed, built);
  return built;
}

/**
 * The shortest installed path from each of the project's own dependencies
 * down to `dependent`, walking up its dependents. Bounded in depth and count.
 */
export function pathsToRoots(
  dependent: InstalledPackage,
  index: TreeIndex,
): InstalledPackage[][] {
  if (index.roots.has(dependent)) return [];
  const found: InstalledPackage[][] = [];
  const via = new Map<InstalledPackage, InstalledPackage | null>([[dependent, null]]);
  let level = [dependent];
  for (let depth = 0; depth < MAX_ROUTE_DEPTH && level.length > 0; depth++) {
    const next: InstalledPackage[] = [];
    for (const pkg of level) {
      for (const parent of index.parents.get(pkg) ?? []) {
        if (via.has(parent)) continue;
        via.set(parent, pkg);
        if (index.roots.has(parent)) {
          const chain: InstalledPackage[] = [];
          for (let at: InstalledPackage | null | undefined = parent; at; at = via.get(at)) chain.push(at);
          found.push(chain);
          if (found.length >= MAX_ROUTES_PER_DEPENDENT) return found;
        } else {
          next.push(parent);
        }
      }
    }
    level = next;
  }
  return found;
}

/** One release as `npm view` gives it; a range answers with a list, so take its newest. */
function newestView(view: unknown): { version: string; deps: Record<string, string> } | null {
  const list = Array.isArray(view) ? view : [view];
  let best: { version: string; deps: Record<string, string> } | null = null;
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const v = item as Record<string, unknown>;
    if (typeof v.version !== "string" || !semver.valid(v.version)) continue;
    if (!best || semver.gt(v.version, best.version)) best = { version: v.version, deps: depsOf(v) };
  }
  return best;
}

const VIEW_FIELDS = ["version", "dependencies", "peerDependencies", "optionalDependencies"];

/**
 * Follow a route's root at its newest release down the same path, on the
 * registry: at each hop, the release the declared range takes. A range that
 * still admits the installed copy keeps the path as installed, since that is
 * what the lockfile resolves to; one that does not is looked up again.
 */
async function followLatest(
  chain: InstalledPackage[],
  target: ResearchTarget,
  view: (spec: string) => Promise<unknown>,
): Promise<UpgradeRoute["latest"]> {
  const root = newestView(await view(chain[0].name));
  if (!root) return undefined;
  let current = { name: chain[0].name, ...root };
  const trail: string[] = [];
  const hops: { name: string; version: string }[] = [
    ...chain.slice(1),
    { name: target.name, version: "" },
  ];

  for (const hop of hops) {
    const subject = `${current.name} ${current.version}`;
    const declares = current.deps[hop.name];
    if (declares === undefined) {
      return { version: root.version, outcome: "drops", detail: `${subject} no longer depends on ${hop.name}` };
    }
    if (hop.name === target.name) {
      const said = `${trail.length > 0 ? trail.join(" → ") : subject} declares ${hop.name} ${declares}`;
      return acceptsFix(declares, target.needed)
        ? { version: root.version, outcome: "fixes", detail: said }
        : { version: root.version, outcome: "keeps", detail: said.replace(" declares ", " still declares ") };
    }
    if (accepts(declares, hop.version)) {
      return {
        version: root.version,
        outcome: "keeps",
        detail: `${subject} still declares ${hop.name} ${declares}, which takes the installed ${hop.version}`,
      };
    }
    const nextRelease = newestView(await view(`${hop.name}@${declares}`));
    if (!nextRelease) return undefined;
    current = { name: hop.name, ...nextRelease };
    trail.push(`${hop.name} ${nextRelease.version}`);
  }
  return undefined;
}

// ─── Verdict ──────────────────────────────────────────────────────────────

export function verdictFor(r: Omit<UpgradeResearch, "verdict">): string {
  const target = `${r.package} ${r.needed}`;
  const blocking = r.dependents.filter((d) => !d.acceptsNeeded);

  if (blocking.length === 0) {
    return r.directDependency
      ? `Nothing installed pins ${r.package} below ${r.needed}: raise it in package.json, read the release notes above, and verify.`
      : `Every dependent already accepts ${target}: a fresh install or an override within their ranges is enough.`;
  }

  const parts: string[] = [];

  // A direct dependency whose newest release drops or fixes the path is the
  // upgrade the project can make itself, so it comes first.
  const rootUpgrades = new Map<string, string>();
  for (const d of blocking) {
    for (const route of d.routes ?? []) {
      if (!route.latest || route.latest.outcome === "keeps" || rootUpgrades.has(route.root)) continue;
      const through = route.path.slice(1).map((p) => p.slice(0, p.lastIndexOf("@")));
      rootUpgrades.set(
        route.root,
        `Upgrade ${route.root} to ${route.latest.version}: it brings in ${r.package} through ${through.join(" → ")}, and ${route.latest.detail}.`,
      );
    }
  }
  parts.push(...rootUpgrades.values());

  const cleared = (d: UpgradeDependent) =>
    (d.routes?.length ?? 0) > 0 &&
    (d.routes ?? []).every((route) => route.latest && route.latest.outcome !== "keeps");
  const rest = blocking.filter((d) => !cleared(d));
  const held = (d: UpgradeDependent) =>
    (d.routes ?? []).filter((route) => !route.latest || route.latest.outcome === "keeps");

  const upgradable = rest.filter((d) => d.latest?.acceptsNeeded);
  const stuck = rest.filter((d) => d.latest && !d.latest.acceptsNeeded);
  const unknown = rest.filter((d) => !d.latest);
  const takes = (d: UpgradeDependent) =>
    `${r.package} ${lowestAccepted(d.latest?.declares, r.needed)}`;

  const own = upgradable.filter((d) => held(d).length === 0);
  if (own.length > 0) {
    const only = own.length === 1 ? own[0] : undefined;
    parts.push(
      only
        ? `Upgrade ${only.name} to ${only.latest?.version ?? "?"}, which accepts ${takes(only)}.`
        : `Upgrade ${own.map((d) => `${d.name} to ${d.latest?.version ?? "?"} (accepts ${takes(d)})`).join(", ")}.`,
    );
  }
  for (const d of upgradable.filter((x) => held(x).length > 0)) {
    const through = held(d).map((route) =>
      route.latest
        ? `${route.root}, whose latest release ${route.latest.version} still holds it`
        : `${route.root}, whose latest release could not be followed down`,
    );
    parts.push(
      `${d.name} ${d.latest?.version ?? "?"} accepts ${takes(d)}, but ${d.name} comes in through ${through.join("; and ")}: it needs an override of ${d.name} or a newer ${held(d).map((route) => route.root).join(" or ")}.`,
    );
  }
  if (stuck.length > 0) {
    const called = stuck.filter((d) => d.callSites.length > 0);
    parts.push(
      `No release of ${stuck.map((d) => d.name).join(", ")} accepts ${target} yet${
        called.length > 0
          ? `, and ${called.map((d) => d.name).join(", ")} call${called.length === 1 ? "s" : ""} it directly, so forcing it risks breaking that code`
          : ""
      }. Wait for a release, or record the advisory in "ignore" with a reason and an expiry.`,
    );
  }
  if (unknown.length > 0) {
    parts.push(`Could not look up the latest ${unknown.map((d) => d.name).join(", ")}; check by hand.`);
  }
  return parts.join(" ");
}

// ─── Orchestration ────────────────────────────────────────────────────────

export async function researchUpgrade(
  target: ResearchTarget,
  projectPath: string,
  installed: InstalledPackage[],
  rootDependencies: Record<string, string>,
  io: ResearchIO,
): Promise<UpgradeResearch> {
  const missing: string[] = [];
  const copies = installed.filter((p) => p.name === target.name);
  const versions = [...new Set(copies.map((p) => p.version))].sort(semver.compare);
  const from = versions.filter((v) => semver.lt(v, target.needed)).pop() ?? "0.0.0";

  const dependents: UpgradeDependent[] = [];
  const seen = new Set<string>();
  for (const pkg of installed) {
    const declares = pkg.dependencies[target.name];
    if (declares === undefined || pkg.name === target.name) continue;
    if (acceptsFix(declares, target.needed)) continue;
    const key = `${pkg.name}@${pkg.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (dependents.length >= MAX_DEPENDENTS) {
      missing.push(`dependents: listed the first ${String(MAX_DEPENDENTS)} only`);
      break;
    }
    dependents.push({
      name: pkg.name,
      version: pkg.version,
      declares,
      acceptsNeeded: false,
      callSites: await findCallSites(pkg.dir, target.name),
    });
  }

  for (const d of dependents) {
    d.latest = await latestOf(d.name, target.name, target.needed, projectPath, io);
    if (!d.latest) missing.push(`latest ${d.name}: the registry did not answer`);
  }

  // fujin, 2026-12-17: a dependent the project does not depend on itself
  // cannot be upgraded from its package.json. Walk up to the direct
  // dependency it comes in through, and ask the registry whether that
  // dependency's newest release still reaches the vulnerable package.
  const transitive = dependents.filter((d) => !(d.name in rootDependencies));
  if (transitive.length > 0) {
    const index = await indexTree(installed, projectPath, rootDependencies);
    const views = new Map<string, Promise<unknown>>();
    let budget = MAX_ROUTE_LOOKUPS;
    const view = (spec: string): Promise<unknown> => {
      const known = views.get(spec);
      if (known) return known;
      if (budget <= 0) return Promise.resolve(null);
      budget--;
      const asked = io.npmView(spec, VIEW_FIELDS, projectPath);
      views.set(spec, asked);
      return asked;
    };
    for (const d of transitive) {
      const pkg = installed.find((p) => p.name === d.name && p.version === d.version);
      if (!pkg) continue;
      const routes: UpgradeRoute[] = [];
      for (const chain of pathsToRoots(pkg, index)) {
        const root = chain[0];
        const route: UpgradeRoute = {
          root: index.roots.get(root) ?? root.name,
          rootVersion: root.version,
          path: chain.map((p) => `${p.name}@${p.version}`),
        };
        route.latest = await followLatest(chain, target, view);
        if (!route.latest) {
          missing.push(
            budget <= 0
              ? `route through ${route.root}: stopped after ${String(MAX_ROUTE_LOOKUPS)} registry lookups`
              : `route through ${route.root}: the registry did not answer`,
          );
        } else if (route.latest.outcome !== "keeps") {
          missing.push(
            `release notes: ${route.root} ${route.rootVersion} → ${route.latest.version}, read them by hand before upgrading`,
          );
        }
        routes.push(route);
      }
      if (routes.length > 0) d.routes = routes;
    }
  }

  const releaseNotes = await retrieveNotes(
    target.name,
    from,
    target.needed,
    projectPath,
    io,
    missing,
  );

  const partial = {
    package: target.name,
    installed: versions,
    needed: target.needed,
    directDependency: target.name in rootDependencies,
    advisories: target.advisories,
    releaseNotes,
    dependents,
    notRetrieved: [...new Set(missing)],
  };
  return { ...partial, verdict: verdictFor(partial) };
}

export const defaultIO: ResearchIO = {
  async npmView(spec, fields, cwd) {
    const result = await execa("npm", ["view", spec, ...fields, "--json"], {
      cwd,
      reject: false,
      timeout: 60_000,
    });
    if (result.exitCode !== 0 || !result.stdout.trim()) return null;
    try {
      return JSON.parse(result.stdout) as unknown;
    } catch {
      return null;
    }
  },
  async fetchText(url) {
    const headers: Record<string, string> = { "user-agent": "fujin" };
    // A token lifts GitHub's 60-requests-an-hour limit for anonymous callers.
    const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
    if (token && url.startsWith("https://api.github.com/")) {
      headers.authorization = `Bearer ${token}`;
    }
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
      return res.ok ? await res.text() : null;
    } catch {
      return null;
    }
  },
};

/** Research every report's major-only upgrades, in place. */
export async function researchMajorUpgrades(
  reports: ProjectReport[],
  config: Pick<FujinConfig, "timeouts">,
  io: ResearchIO = defaultIO,
): Promise<void> {
  for (const report of reports) {
    if (report.audit.error || report.audit.coveredBy) continue;
    const targets = researchTargets(report);
    if (targets.length === 0) continue;

    consola.start(
      `${report.project.name}: Researching ${String(targets.length)} upgrade(s) that need a new major…`,
    );
    const projectPath = report.project.path;
    const pkg = await readJson(path.join(projectPath, "package.json"));
    const rootDependencies = pkg
      ? { ...depsOf(pkg), ...((pkg.devDependencies as Record<string, string> | undefined) ?? {}) }
      : {};

    const work = (async () => {
      const installed = await scanInstalled(projectPath);
      const results: UpgradeResearch[] = [];
      for (const target of targets) {
        results.push(await researchUpgrade(target, projectPath, installed, rootDependencies, io));
      }
      return results;
    })();

    // Research informs a decision; it must never hold up or fail the run.
    const limit = timeoutMs(config, "audit");
    const timedOut = new Promise<null>((resolve) => setTimeout(() => resolve(null), limit).unref());
    try {
      const results = await Promise.race([work, timedOut]);
      if (results) {
        report.majorUpgrades = results;
      } else {
        consola.warn(`${report.project.name}: Upgrade research ran past the audit time limit and was skipped`);
      }
    } catch (err) {
      consola.warn(
        `${report.project.name}: Upgrade research failed — ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
