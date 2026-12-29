import { after, describe, it } from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allowedHost, defaultCachePath, startUiServer, UI_DIR, type Collectors, type UiServer } from "../src/ui-server.js";
import { Presence } from "../src/presence.js";
import { projectId, type ProjectStatus } from "../src/status.js";
import { fakes, projects } from "./helpers/status-fakes.js";
import {
  cleanupTempDirs,
  readFile,
  silenceLogs,
  tempDir,
  testConfig,
  writeJson,
} from "./helpers/repo.js";

silenceLogs();
after(cleanupTempDirs);

const TOKEN = "t0ken";

const servers: UiServer[] = [];
after(async () => {
  for (const s of servers) await s.close();
});

async function start(
  calls: string[] = [],
  cachePath: string | null = null,
  monitoredPath: string | null = null,
) {
  const s = await startUiServer({
    projects,
    config: testConfig({ scanDepth: 2 }),
    token: TOKEN,
    cachePath,
    monitoredPath,
    prefsPath: null,
    // Real discovery, on temp folders: it is the part worth testing here.
    collect: { ...fakes(calls), discover: undefined },
  });
  servers.push(s);
  return s;
}

function request(
  s: UiServer,
  urlPath: string,
  {
    method = "GET",
    token,
    host,
    body,
  }: { method?: string; token?: string; host?: string; body?: string } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: s.port,
        path: urlPath,
        method,
        headers: {
          host: host ?? `127.0.0.1:${s.port}`,
          ...(token ? { "x-fujin-token": token } : {}),
          ...(body !== undefined
            ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) }
            : {}),
        },
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

describe("defaultCachePath", () => {
  // Safety audit, 2026-12-10, from the Node docs (no Windows run yet): on Windows the cache went to %USERPROFILE%\\.cache, a Unix
  // convention, rather than the local app-data folder.
  it("uses LOCALAPPDATA on Windows and XDG_CACHE_HOME or ~/.cache elsewhere", () => {
    assert.equal(
      defaultCachePath("win32", { LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" }, "C:\\Users\\a"),
      path.join("C:\\Users\\a\\AppData\\Local", "fujin", "ui.json"),
    );
    assert.equal(defaultCachePath("linux", { XDG_CACHE_HOME: "/x" }, "/home/a"), path.join("/x", "fujin", "ui.json"));
    assert.equal(defaultCachePath("darwin", {}, "/Users/a"), path.join("/Users/a", ".cache", "fujin", "ui.json"));
  });
});

describe("allowedHost", () => {
  it("accepts loopback names on the server's port only", () => {
    assert.ok(allowedHost("127.0.0.1:4710", 4710));
    assert.ok(allowedHost("localhost:4710", 4710));
    assert.ok(!allowedHost("localhost:4711", 4710));
    assert.ok(!allowedHost("evil.example:4710", 4710));
    assert.ok(!allowedHost(undefined, 4710));
  });
});

describe("fujin ui server", () => {
  it("listens on loopback", async () => {
    const s = await start();
    assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  });

  it("serves the page with the token and a strict CSP", async () => {
    const s = await start();
    const res = await request(s, "/");
    assert.equal(res.status, 200);
    assert.ok(res.body.includes(`content="${TOKEN}"`));
    assert.ok(!res.body.includes("%%TOKEN%%"));
    assert.match(String(res.headers["content-security-policy"]), /default-src 'self'/);
    assert.equal((await request(s, "/app.js")).status, 200);
    assert.equal((await request(s, "/styles.css")).status, 200);
  });

  it("sends the shared styles and fujin's own as one stylesheet, its own last", async () => {
    const s = await start();
    const { body: page } = await request(s, "/");
    assert.deepEqual([...page.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]), ["/styles.css"]);
    const { body } = await request(s, "/styles.css");
    const files = await Promise.all(
      ["sheet/tokens.css", "sheet/parts.css", "styles.css"].map((f) => fs.readFile(path.join(UI_DIR, f), "utf8")),
    );
    const rules = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim();
    assert.equal(rules(body), rules(files.join("\n")));
    assert.ok(!body.includes("/*"));
  });

  it("keeps the shared styles as unedited copies from arbxz/shadowscript-theme", async () => {
    for (const file of ["tokens.css", "parts.css"]) {
      const css = await fs.readFile(path.join(UI_DIR, "sheet", file), "utf8");
      const cut = css.indexOf("\n");
      const hash = createHash("sha256").update(css.slice(cut + 1)).digest("hex");
      assert.ok(css.slice(0, cut).includes(`sha256:${hash}`), `${file} was edited here`);
    }
  });

  it("serves the favicon as unaltered PNG bytes", async () => {
    const s = await start();
    const res = await request(s, "/fujin.png");
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"], "image/png");
    const onDisk = await fs.stat(path.join(UI_DIR, "fujin.png"));
    assert.equal(Number(res.headers["content-length"]), onDisk.size);
  });

  it("serves its self-hosted fonts as unaltered woff2 bytes", async () => {
    const s = await start();
    for (const name of ["familjen-grotesk.woff2", "geist-mono.woff2"]) {
      const res = await request(s, `/fonts/${name}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers["content-type"], "font/woff2");
      const onDisk = await fs.stat(path.join(UI_DIR, "fonts", name));
      assert.equal(Number(res.headers["content-length"]), onDisk.size);
    }
  });

  // arbxz, 2026-12-18: on Windows the caption buttons never appeared, because
  // the script the app injected didn't run on the dashboard. Both pages now
  // load the window chrome module themselves.
  it("serves the window chrome module, which the dashboard and the loading page load", async () => {
    const s = await start();
    const res = await request(s, "/window-chrome.js");
    assert.equal(res.status, 200);
    assert.match(String(res.headers["content-type"]), /^text\/javascript/);
    assert.match(res.body, /data-window-titlebar/);
    const app = await fs.readFile(path.join(UI_DIR, "app.js"), "utf-8");
    assert.match(app, /^import "\.\/window-chrome\.js";$/m);
    const loader = await fs.readFile(path.join(UI_DIR, "../apps/desktop/src/index.html"), "utf-8");
    assert.match(loader, /<script type="module" src="window-chrome\.js"><\/script>/);
  });

  it("serves nothing outside its own files", async () => {
    const s = await start();
    assert.equal((await request(s, "/../package.json")).status, 404);
    assert.equal((await request(s, "/index.html")).status, 404);
  });

  it("refuses a foreign Host header (DNS rebinding)", async () => {
    const s = await start();
    const res = await request(s, "/api/state", { token: TOKEN, host: "evil.example" });
    assert.equal(res.status, 421);
  });

  it("refuses API calls without the token", async () => {
    const s = await start();
    assert.equal((await request(s, "/api/state")).status, 403);
    assert.equal((await request(s, "/api/state", { token: "wrong" })).status, 403);
  });

  it("returns every project's git state with a level, without auditing", async () => {
    const calls: string[] = [];
    const s = await start(calls);
    const res = await request(s, "/api/state", { token: TOKEN });
    const body = JSON.parse(res.body) as { projects: (ProjectStatus & { level: string })[] };
    assert.deepEqual(body.projects.map((p) => p.name).sort(), ["alpha", "beta"]);
    assert.ok(body.projects.every((p) => p.level === "unknown"));
    assert.ok(!calls.some((c) => c.startsWith("audit")));
    assert.ok(calls.every((c) => c.endsWith(":local")), "no fetch on start");
  });

  it("audits one project on request", async () => {
    const calls: string[] = [];
    const s = await start(calls);
    const id = projectId(path.resolve("/p/beta"));
    const res = await request(s, `/api/projects/${id}/audit`, { method: "POST", token: TOKEN });
    const body = JSON.parse(res.body) as ProjectStatus & { level: string };
    assert.equal(res.status, 200);
    assert.equal(body.audit?.totalCount, 2);
    assert.equal(body.level, "danger");
    assert.ok(body.auditedAt);
    assert.deepEqual(calls.filter((c) => c.startsWith("audit")), ["audit:beta"]);
  });

  it("refreshes with a fetch and keeps the last audit", async () => {
    const calls: string[] = [];
    const s = await start(calls);
    const id = projectId(path.resolve("/p/alpha"));
    await request(s, `/api/projects/${id}/audit`, { method: "POST", token: TOKEN });
    const res = await request(s, `/api/projects/${id}/refresh`, { method: "POST", token: TOKEN });
    const body = JSON.parse(res.body) as ProjectStatus;
    assert.ok(calls.includes("status:alpha:fetch"));
    assert.equal(body.audit?.totalCount, 2);
    assert.equal(body.ci?.conclusion, "success");
  });

  it("rejects ids that are not a discovered project", async () => {
    const s = await start();
    const outside = projectId("/etc");
    const res = await request(s, `/api/projects/${outside}/audit`, { method: "POST", token: TOKEN });
    assert.equal(res.status, 404);
  });

  it("only runs actions on POST", async () => {
    const calls: string[] = [];
    const s = await start(calls);
    const res = await request(s, `/api/projects/${projectId(path.resolve("/p/alpha"))}/audit`, { token: TOKEN });
    assert.equal(res.status, 404);
    assert.ok(!calls.some((c) => c.startsWith("audit")));
  });

  it("keeps audit results for the next session", async () => {
    const cachePath = path.join(tempDir(), "ui.json");
    const first = await start([], cachePath);
    const id = projectId(path.resolve("/p/alpha"));
    await request(first, `/api/projects/${id}/audit`, { method: "POST", token: TOKEN });
    assert.match(readFile(path.dirname(cachePath), "ui.json"), /"totalCount":2/);

    const second = await start([], cachePath);
    const body = JSON.parse((await request(second, "/api/state", { token: TOKEN })).body) as {
      projects: ProjectStatus[];
    };
    assert.equal(body.projects.find((p) => p.id === id)?.audit?.totalCount, 2);
  });
});

describe("monitored folders", () => {
  const post = (s: UiServer, p: unknown, route = "/api/monitored") =>
    request(s, route, { method: "POST", token: TOKEN, body: JSON.stringify({ path: p }) });

  it("adds every project under a folder and lists it", async () => {
    const folder = tempDir();
    writeJson(folder, "package.json", { name: "mono", version: "1.0.0" });
    writeJson(folder, "pnpm-lock.yaml", {});
    writeJson(folder, "packages/lib/package.json", { name: "lib" });
    const file = path.join(tempDir(), "monitored.json");
    const s = await start([], null, file);

    const res = await post(s, folder);
    assert.equal(res.status, 200, res.body);
    const body = JSON.parse(res.body) as { added: (ProjectStatus & { addedFrom: string })[]; monitored: string[] };
    assert.deepEqual(body.monitored, [folder]);
    assert.ok(body.added.some((p) => p.name === "mono"));
    assert.ok(body.added.every((p) => p.addedFrom === folder));

    const state = JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as {
      monitored: string[];
      projects: ProjectStatus[];
    };
    assert.deepEqual(state.monitored, [folder]);
    assert.ok(state.projects.some((p) => p.path === folder));
    assert.deepEqual(JSON.parse(readFile(path.dirname(file), "monitored.json")).folders, [folder]);
  });

  it("brings added folders back in the next session", async () => {
    const folder = tempDir();
    writeJson(folder, "package.json", { name: "kept" });
    const file = path.join(tempDir(), "monitored.json");
    await post(await start([], null, file), folder);

    const next = await start([], null, file);
    const state = JSON.parse((await request(next, "/api/state", { token: TOKEN })).body) as {
      projects: ProjectStatus[];
    };
    assert.ok(state.projects.some((p) => p.name === "kept"));
  });

  it("removes only what the folder added, and never touches the folder", async () => {
    const folder = tempDir();
    writeJson(folder, "package.json", { name: "temp-project" });
    const file = path.join(tempDir(), "monitored.json");
    const s = await start([], null, file);
    await post(s, folder);

    const res = await post(s, folder, "/api/monitored/remove");
    assert.equal(res.status, 200);
    const state = JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as {
      monitored: string[];
      projects: ProjectStatus[];
    };
    assert.deepEqual(state.monitored, []);
    assert.deepEqual(state.projects.map((p) => p.name).sort(), ["alpha", "beta"]);
    assert.equal(readFile(folder, "package.json").includes("temp-project"), true);
  });

  it("keeps a project the configured roots found when its added folder is removed", async () => {
    const folder = tempDir();
    writeJson(folder, "package.json", { name: "both" });
    const s = await startUiServer({
      projects: [{ name: "both", path: folder, packageManager: "npm", hasGit: false }],
      config: testConfig(),
      token: TOKEN,
      cachePath: null,
      monitoredPath: null,
      prefsPath: null,
      collect: { status: fakes([]).status },
    });
    servers.push(s);
    const added = JSON.parse((await post(s, folder)).body) as { added: unknown[]; alreadyListed: number };
    assert.equal(added.added.length, 0);
    assert.equal(added.alreadyListed, 1);
    await post(s, folder, "/api/monitored/remove");
    const state = JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as { projects: ProjectStatus[] };
    assert.deepEqual(state.projects.map((p) => p.name), ["both"]);
  });

  it("explains a folder with no projects in it", async () => {
    const s = await start();
    const res = await post(s, tempDir());
    assert.equal(res.status, 400);
    assert.match(JSON.parse(res.body).error, /No package\.json/);
  });

  it("refuses a missing folder, a relative path and a non-string", async () => {
    const s = await start();
    assert.match(JSON.parse((await post(s, "/nonexistent/fujin-test")).body).error, /No folder at/);
    assert.match(JSON.parse((await post(s, "projects/app")).body).error, /full path/);
    assert.equal((await post(s, 42)).status, 400);
  });

  it("refuses the same folder twice", async () => {
    const folder = tempDir();
    writeJson(folder, "package.json", { name: "twice" });
    const s = await start();
    assert.equal((await post(s, folder)).status, 200);
    assert.equal((await post(s, folder)).status, 409);
  });

  it("needs the token", async () => {
    const s = await start();
    const res = await request(s, "/api/monitored", { method: "POST", body: JSON.stringify({ path: tempDir() }) });
    assert.equal(res.status, 403);
  });

  it("refuses an oversized body", async () => {
    const s = await start();
    const res = await request(s, "/api/monitored", {
      method: "POST",
      token: TOKEN,
      body: JSON.stringify({ path: "/" + "a".repeat(20_000) }),
    });
    assert.equal(res.status, 400);
  });
});

describe("theme and assistant", () => {
  async function startWithPrefs(prefsPath: string | null) {
    const s = await startUiServer({
      projects,
      config: testConfig(),
      token: TOKEN,
      cachePath: null,
      monitoredPath: null,
      prefsPath,
      mcp: { command: "/usr/bin/node", args: ["/opt/fujin/cli.mjs", "mcp"] },
      collect: fakes([]),
    });
    servers.push(s);
    return s;
  }

  const setTheme = (s: UiServer, theme: unknown) =>
    request(s, "/api/prefs", { method: "POST", token: TOKEN, body: JSON.stringify({ theme }) });

  it("follows the system until a theme is chosen", async () => {
    const s = await startWithPrefs(null);
    assert.doesNotMatch((await request(s, "/")).body, /<html[^>]*data-theme/);
    const state = JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as { theme: string };
    assert.equal(state.theme, "system");
  });

  it("puts the chosen theme in the page and keeps it for the next session", async () => {
    const prefsPath = path.join(tempDir(), "prefs.json");
    const first = await startWithPrefs(prefsPath);
    assert.equal((await setTheme(first, "light")).status, 200);
    assert.match((await request(first, "/")).body, /<html lang="en" data-theme="light">/);

    const second = await startWithPrefs(prefsPath);
    assert.match((await request(second, "/")).body, /data-theme="light"/);
    await setTheme(second, "system");
    assert.doesNotMatch((await request(second, "/")).body, /<html[^>]*data-theme/);
  });

  it("refuses a theme it does not know, and needs the token", async () => {
    const s = await startWithPrefs(null);
    assert.equal((await setTheme(s, "sepia")).status, 400);
    assert.equal((await setTheme(s, "<x>")).status, 400);
    const noToken = await request(s, "/api/prefs", { method: "POST", body: '{"theme":"dark"}' });
    assert.equal(noToken.status, 403);
  });

  it("tells the page how to start the MCP server", async () => {
    const s = await startWithPrefs(null);
    const state = JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as { mcp: unknown };
    assert.deepEqual(state.mcp, { command: "/usr/bin/node", args: ["/opt/fujin/cli.mjs", "mcp"] });
  });
});

describe("commands", () => {
  const FAKE_CLI = fileURLToPath(new URL("./helpers/fake-cli.mjs", import.meta.url));

  async function startWithCli(monitoredPath: string | null = null) {
    const s = await startUiServer({
      projects,
      config: testConfig(),
      token: TOKEN,
      cachePath: null,
      monitoredPath,
      prefsPath: null,
      cli: { command: process.execPath, args: [FAKE_CLI], discovery: ["--root", "/projects"] },
      collect: fakes([]),
    });
    servers.push(s);
    return s;
  }

  const run = (s: UiServer, body: unknown) =>
    request(s, "/api/commands/run", { method: "POST", token: TOKEN, body: JSON.stringify(body) });

  const lines = (body: string) =>
    body
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as { type: string; text?: string; code?: number; args?: string[] });

  it("lists the commands and the launch line for the page", async () => {
    const s = await startWithCli();
    const state = JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as {
      commands: { id: string }[];
      cli: { discovery: string[] };
    };
    assert.ok(state.commands.some((c) => c.id === "run"));
    assert.deepEqual(state.cli.discovery, ["--root", "/projects"]);
  });

  it("runs a dry run with the dashboard's folders and streams its output", async () => {
    const s = await startWithCli();
    const res = await run(s, { command: "run", values: { "no-build": true } });
    assert.equal(res.status, 200);
    const events = lines(res.body);
    assert.deepEqual(events[0], { type: "start", args: ["run", "--dry-run", "--no-build", "--root", "/projects"] });
    const output = events.filter((e) => e.type === "output").map((e) => e.text).join("");
    assert.match(output, /args \["run","--dry-run","--no-build","--root","\/projects"\]/);
    // No stdin, so the CLI never waits on a prompt.
    assert.match(output, /stdin none/);
    assert.deepEqual(events.at(-1), { type: "exit", code: 0, signal: null });
  });

  it("passes the exit code on", async () => {
    const s = await startWithCli();
    const events = lines((await run(s, { command: "release" })).body);
    assert.equal(events.at(-1)?.code, 3);
  });

  it("refuses anything that can change a repository", async () => {
    const s = await startWithCli();
    assert.equal((await run(s, { command: "run", values: { "dry-run": false } })).status, 403);
    assert.equal((await run(s, { command: "run", values: { push: true } })).status, 403);
    assert.equal((await run(s, { command: "merge", values: { "fix-branch": "x" } })).status, 403);
    assert.equal((await run(s, { command: "init" })).status, 403);
  });

  it("refuses bad input and needs the token", async () => {
    const s = await startWithCli();
    assert.equal((await run(s, { command: "sh" })).status, 400);
    assert.equal((await run(s, { command: "run", values: { severity: "--x" } })).status, 400);
    assert.equal((await run(s, { command: "run", values: ["--push"] })).status, 400);
    const noToken = await request(s, "/api/commands/run", { method: "POST", body: '{"command":"scan"}' });
    assert.equal(noToken.status, 403);
  });

  it("says so when it has no command line to start", async () => {
    const s = await start();
    assert.equal((await run(s, { command: "scan" })).status, 503);
  });

  it("runs one command at a time, and stops one when the page lets go", async () => {
    const dir = tempDir();
    // A folder added from the page goes on the line too; "/slow" keeps the
    // fake CLI waiting.
    writeJson(dir, "monitored.json", { folders: ["/slow"] });
    const monitoredPath = path.join(dir, "monitored.json");
    const s = await startWithCli(monitoredPath);

    const first = http.request({
      host: "127.0.0.1",
      port: s.port,
      path: "/api/commands/run",
      method: "POST",
      headers: { host: `127.0.0.1:${s.port}`, "x-fujin-token": TOKEN, "content-type": "application/json" },
    });
    const started = new Promise<string>((resolve, reject) => {
      first.on("response", (res) => {
        let body = "";
        res.on("data", (c) => {
          body += c;
          if (body.includes("waiting")) resolve(body);
        });
      });
      first.on("error", reject);
    });
    first.end(JSON.stringify({ command: "scan" }));
    assert.match(await started, /"--root","\/slow"/);

    assert.equal((await run(s, { command: "scan" })).status, 409);

    first.destroy();
    // The child is killed and the slot frees up.
    for (let i = 0; i < 50; i++) {
      const next = await run(s, { command: "release" });
      if (next.status === 200) return;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.fail("the first command was never stopped");
  });
});

describe("first-run steps", () => {
  it("are shown until finished once, then stay finished", async () => {
    const prefsPath = path.join(tempDir(), "prefs.json");
    const open = async () => {
      const s = await startUiServer({
        projects,
        config: testConfig(),
        token: TOKEN,
        cachePath: null,
        monitoredPath: null,
        prefsPath,
        collect: fakes([]),
      });
      servers.push(s);
      return s;
    };
    const intro = async (s: UiServer) =>
      (JSON.parse((await request(s, "/api/state", { token: TOKEN })).body) as { introSeen: boolean }).introSeen;

    const first = await open();
    assert.equal(await intro(first), false);
    const seen = await request(first, "/api/prefs", { method: "POST", token: TOKEN, body: '{"introSeen":true}' });
    assert.equal(seen.status, 200);
    assert.equal(await intro(await open()), true);
    // Choosing a theme afterwards keeps it.
    await request(first, "/api/prefs", { method: "POST", token: TOKEN, body: '{"theme":"dark"}' });
    assert.equal(await intro(await open()), true);

    const bad = await request(first, "/api/prefs", { method: "POST", token: TOKEN, body: '{"introSeen":"no"}' });
    assert.equal(bad.status, 400);
  });
});

describe("fujin ui assistants", () => {
  it("says who is connected, to a caller with the token only", async () => {
    const dir = tempDir();
    const p = new Presence(dir);
    p.open({ name: "claude-code" });
    const s = await startUiServer({
      projects,
      config: testConfig({ scanDepth: 2 }),
      token: TOKEN,
      cachePath: null,
      monitoredPath: null,
      prefsPath: null,
      presenceDir: dir,
      collect: { ...fakes([]), discover: undefined },
    });
    servers.push(s);
    assert.equal((await request(s, "/api/assistants")).status, 403);
    p.begin("audit_all").end(true, "2 audited");
    await p.close();
    const r = await request(s, "/api/assistants", { token: TOKEN });
    assert.equal(r.status, 200);
    const body = JSON.parse(r.body);
    assert.deepEqual(body.connected, []);
    assert.equal(body.recent[0].client, "Claude Code");
  });
});

describe("fujin ui pull", () => {
  it("pulls a repository and answers with every project in it", async () => {
    const pulled: string[] = [];
    const root = projects[0].path;
    const base = fakes([]);
    const s = await startUiServer({
      projects,
      config: testConfig({ scanDepth: 2 }),
      token: TOKEN,
      cachePath: null,
      monitoredPath: null,
      prefsPath: null,
      presenceDir: null,
      collect: {
        ...base,
        // Both projects live in one repository.
        status: async (p, o) => ({ ...(await base.status!(p, o)), gitRoot: root }),
        pull: async (gitRoot) => {
          pulled.push(gitRoot);
          return { outcome: "pulled", branch: "main", commits: 3, lockfiles: [] };
        },
      },
    });
    servers.push(s);
    const url = `/api/projects/${projectId(projects[1].path)}/pull`;
    assert.equal((await request(s, url, { method: "POST" })).status, 403, "needs the token");
    assert.deepEqual(pulled, []);
    await request(s, `/api/projects/${projectId(projects[1].path)}/audit`, { method: "POST", token: TOKEN });
    const r = await request(s, url, { method: "POST", token: TOKEN });
    assert.equal(r.status, 200);
    const body = JSON.parse(r.body);
    assert.deepEqual(pulled, [root]);
    assert.equal(body.result.commits, 3);
    assert.deepEqual(body.projects.map((p: { name: string }) => p.name), ["alpha", "beta"]);
    assert.equal(body.projects[1].audit.totalCount, 2, "keeps the last audit");
  });
});
