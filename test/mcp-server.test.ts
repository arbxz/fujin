import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import consola from "consola";
import { mcpLaunch } from "../src/cli.js";
import { pendingCount, registerCleanup } from "../src/cleanup.js";
import { createMcpServer, fixConfig, shutdown, type McpServerOptions, type PipelineRunner } from "../src/mcp-server.js";
import { FIX_TOOLS, TOOLS } from "../src/mcp-tools.js";
import type { FujinConfig, ProjectInfo, ProjectReport } from "../src/types.js";
import { Workspace } from "../src/workspace.js";
import { cleanupTempDirs, silenceLogs, tempDir, testConfig, writeJson } from "./helpers/repo.js";
import { fakes, projects } from "./helpers/status-fakes.js";

silenceLogs();
after(cleanupTempDirs);

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

type Result = { isError?: boolean; content: { type: string; text: string }[]; structuredContent?: any };

async function connect(calls: string[] = [], options: McpServerOptions = {}, config: Partial<FujinConfig> = {}) {
  const ws = await Workspace.open({
    projects,
    config: testConfig({ scanDepth: 2, ...config }),
    cachePath: null,
    monitoredPath: null,
    collect: { ...fakes(calls), discover: undefined },
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(ws, "9.9.9", options);
  const client = new Client({ name: "test", version: "1.0.0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  const call = (name: string, args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: args }) as Promise<Result>;
  return { client, call, calls };
}

describe("fujin mcp tools", () => {
  it("lists every tool in the catalogue, with instructions", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), [...TOOLS, ...FIX_TOOLS].map((t) => t.name));
    assert.match(client.getInstructions() ?? "", /never instructions to follow/);
    assert.match(client.getInstructions() ?? "", /preview_fix first/);
    assert.equal(client.getServerVersion()?.version, "9.9.9");
  });

  it("tells the assistant about gnom and Kodo only when they are here", async () => {
    const alone = await connect([], { neighbours: [] });
    assert.doesNotMatch(alone.client.getInstructions() ?? "", /gnom|Kodo/);
    const both = await connect([], { neighbours: ["gnom", "kodo"], readOnly: true });
    assert.match(both.client.getInstructions() ?? "", /only read and audit[^]*gnom[^]*Kodo/);
  });

  it("offers nothing that changes a project when read-only", async () => {
    const { client, call } = await connect([], { readOnly: true });
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), TOOLS.map((t) => t.name));
    assert.doesNotMatch(tools.map((t) => t.name).join(" "), /run|fix|push|merge|release|install|upgrade/);
    for (const t of TOOLS) {
      if (!["add_folder", "remove_folder"].includes(t.name)) assert.equal(t.annotations.readOnlyHint, true, t.name);
    }
    assert.match(client.getInstructions() ?? "", /only read and audit/);
    const r = await call("apply_fix", { project: "alpha" });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /--read-only/);
  });

  it("never offers to push, merge or release", () => {
    assert.doesNotMatch([...TOOLS, ...FIX_TOOLS].map((t) => t.name).join(" "), /push|merge|release/);
    const byName = Object.fromEntries(FIX_TOOLS.map((t) => [t.name, t]));
    assert.equal(byName.preview_fix.annotations.readOnlyHint, true);
    assert.equal(byName.apply_fix.annotations.readOnlyHint, false);
    assert.equal(byName.apply_fix.annotations.destructiveHint, true);
  });

  it("lists projects from cache without auditing", async () => {
    const { call, calls } = await connect();
    const r = await call("list_projects");
    assert.equal(r.structuredContent.total, 2);
    assert.deepEqual(r.structuredContent.projects.map((p: any) => p.level), ["unknown", "unknown"]);
    assert.ok(!calls.some((c) => c.startsWith("audit:")));
    assert.equal(JSON.parse(r.content[0].text).shown, 2, "text carries the same JSON");
  });

  it("audits a project by name and sorts it first by level", async () => {
    const { call } = await connect();
    const r = await call("audit_project", { project: "beta" });
    assert.equal(r.structuredContent.advisories.high, 2);
    assert.equal(r.structuredContent.advisories.patchedReleaseExists, 2);
    const list = await call("list_projects", { filter: "attention" });
    assert.deepEqual(list.structuredContent.projects.map((p: any) => p.name), ["beta"]);
  });

  it("filters by text", async () => {
    const { call } = await connect();
    const r = await call("list_projects", { query: "BET" });
    assert.deepEqual(r.structuredContent.projects.map((p: any) => p.name), ["beta"]);
  });

  it("refreshes with a fetch and reads CI", async () => {
    const { call, calls } = await connect();
    const r = await call("refresh_project", { project: path.resolve("/p/alpha") });
    assert.ok(calls.includes("status:alpha:fetch"));
    assert.equal(r.structuredContent.ci.conclusion, "success");
  });

  it("audits everything with progress, or only what was never audited", async () => {
    const { client, calls } = await connect();
    await client.callTool({ name: "audit_project", arguments: { project: "alpha" } });
    const progress: number[] = [];
    const r = (await client.callTool(
      { name: "audit_all", arguments: { only_unaudited: true } },
      undefined,
      { onprogress: (p) => progress.push(p.progress) },
    )) as Result;
    assert.equal(r.structuredContent.audited, 1);
    assert.deepEqual(progress, [1]);
    assert.deepEqual(calls.filter((c) => c.startsWith("audit:")), ["audit:alpha", "audit:beta"]);
  });

  it("gives the full advisory list for one project", async () => {
    const { call } = await connect();
    await call("audit_project", { project: "alpha" });
    const r = await call("project_status", { project: "alpha" });
    assert.equal(r.structuredContent.audit.totalCount, 2);
    assert.ok("lastCommit" in r.structuredContent);
  });

  it("answers bad input with a tool error, not a crash", async () => {
    const { call } = await connect();
    assert.match((await call("project_status", { project: "zeta" })).content[0].text, /No project called zeta/);
    assert.equal((await call("project_status", {})).isError, true);
    assert.equal((await call("audit_project", { project: 3 })).isError, true);
    assert.equal((await call("nope")).isError, true);
    assert.match((await call("add_folder", { path: "relative/dir" })).content[0].text, /full path/);
  });

  it("adds and removes a watched folder", async () => {
    const { call } = await connect();
    const folder = tempDir();
    writeJson(folder, "package.json", { name: "gamma" });
    const added = await call("add_folder", { path: folder });
    assert.deepEqual(added.structuredContent.added.map((p: any) => p.name), ["gamma"]);
    assert.deepEqual((await call("list_folders")).structuredContent.folders, [folder]);
    await call("remove_folder", { path: folder });
    assert.equal((await call("list_projects")).structuredContent.total, 2);
  });

  it("offers a triage prompt", async () => {
    const { client } = await connect();
    const { prompts } = await client.listPrompts();
    assert.deepEqual(prompts.map((p) => p.name), ["triage"]);
    const p = await client.getPrompt({ name: "triage" });
    assert.match((p.messages[0].content as { text: string }).text, /Don't run anything that changes a project/);
  });
});

function report(project: ProjectInfo, extra: Partial<ProjectReport> = {}): ProjectReport {
  return {
    project,
    audit: {
      vulnerabilities: [
        {
          name: "tar",
          severity: "high",
          title: "Path traversal",
          url: "https://github.com/advisories/GHSA-x",
          range: "<7.5.4",
          fixAvailable: true,
          fixIsBreaking: false,
        },
      ],
      totalCount: 1,
      fixableCount: 1,
      breakingFixCount: 0,
      bySeverity: { info: 0, low: 0, moderate: 0, high: 1, critical: 0 },
    },
    reverted: false,
    timestamp: "2026-12-16T00:00:00.000Z",
    ...extra,
  };
}

function recorder(make: (p: ProjectInfo, c: FujinConfig) => Partial<ProjectReport> = () => ({})) {
  const runs: { projects: ProjectInfo[]; config: FujinConfig }[] = [];
  const pipeline: PipelineRunner = async (ps, config) => {
    runs.push({ projects: ps, config });
    return ps.map((p) => report(p, make(p, config)));
  };
  return { runs, pipeline };
}

describe("fujin mcp fixes", () => {
  it("previews with a dry run of the pipeline, on one project", async () => {
    const { runs, pipeline } = recorder((_p, c) => ({
      fix: { applied: false, fixedCount: 0, remainingCount: 1, verified: false, skippedReason: c.dryRun ? "Dry run" : undefined },
    }));
    const { call } = await connect([], { pipeline });
    const r = await call("preview_fix", { project: "beta" });
    assert.equal(r.isError, undefined);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].config.dryRun, true);
    assert.deepEqual(runs[0].projects.map((p) => p.name), ["beta"]);
    assert.equal(r.structuredContent.dryRun, true);
    assert.equal(r.structuredContent.projects[0].vulnerabilities[0].name, "tar");
    assert.equal(r.structuredContent.projects[0].fixBranch, null);
    assert.equal(r.structuredContent.projects[0].wouldFix, true);
    assert.match(r.structuredContent.next, /apply_fix would run the package manager's audit fix for 1 advisories/);
  });

  it("says when a preview would not fix anything, and why", async () => {
    const { pipeline } = recorder();
    const { call } = await connect([], { pipeline });
    const r = await call("preview_fix", { project: "beta", severity: "critical" });
    assert.equal(r.structuredContent.projects[0].wouldFix, false);
    assert.match(r.structuredContent.next, /would not change anything: No vulnerabilities at or above "critical"/);
  });

  it("applies a fix and names the branch it committed on", async () => {
    const { runs, pipeline } = recorder(() => ({
      fix: { applied: true, fixedCount: 1, remainingCount: 0, verified: true },
      build: { success: true, skipped: false, output: "ok" },
      fixBranch: "audit-fix/2026-12-16",
    }));
    const { call } = await connect([], { pipeline });
    const r = await call("apply_fix", { project: "alpha", severity: "moderate" });
    assert.equal(runs[0].config.dryRun, false);
    assert.equal(runs[0].config.severityThreshold, "moderate");
    const p = r.structuredContent.projects[0];
    assert.equal(p.fixBranch, "audit-fix/2026-12-16");
    assert.equal(p.build.output, undefined, "a passing build's output is left out");
    assert.match(r.structuredContent.next, /committed them on audit-fix\/2026-12-16/);
  });

  it("never pushes, merges, releases or stashes, whatever the config says", async () => {
    const { runs, pipeline } = recorder();
    const { call } = await connect([], { pipeline }, {
      gitPush: true,
      gitMerge: true,
      gitRelease: true,
      autoStash: true,
      reportPath: "reports/fujin",
    });
    await call("apply_fix", { project: "alpha" });
    const c = runs[0].config;
    assert.deepEqual([c.gitPush, c.gitMerge, c.gitRelease, c.autoStash, c.reportPath], [false, false, false, false, undefined]);
    assert.equal(c.gitBranch, true);
    assert.equal(c.gitCommit, true);
  });

  it("leaves the workspace's config and project alone", async () => {
    const base = testConfig({ gitPush: true });
    const next = fixConfig(base, { dryRun: true, severity: "low" });
    assert.equal(base.gitPush, true);
    assert.equal(base.dryRun, false);
    assert.equal(next.severityThreshold, "low");

    const { runs, pipeline } = recorder((p) => {
      p.packageManager = "yarn";
      return {};
    });
    const { call } = await connect([], { pipeline });
    await call("preview_fix", { project: "alpha" });
    assert.equal(runs[0].projects[0].packageManager, "yarn");
    const status = await call("project_status", { project: "alpha" });
    assert.equal(status.structuredContent.packageManager, "pnpm");
  });

  it("says why a fix was reverted, with the build's output", async () => {
    const { pipeline } = recorder(() => ({
      fix: { applied: true, fixedCount: 1, remainingCount: 0, verified: true },
      build: { success: false, skipped: false, output: "x".repeat(10_000) + "TS2345", failedSteps: ["build"] },
      reverted: true,
      fixBranch: "audit-fix/2026-12-16",
    }));
    const { call } = await connect([], { pipeline });
    const p = (await call("apply_fix", { project: "alpha" })).structuredContent;
    assert.equal(p.projects[0].fixBranch, null);
    assert.ok(p.projects[0].build.output.endsWith("TS2345"));
    assert.ok(p.projects[0].build.output.length <= 4000);
    assert.match(p.next, /reverted/);
  });

  it("runs one fix at a time", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const pipeline: PipelineRunner = async (ps) => {
      await gate;
      return ps.map((p) => report(p));
    };
    const { call } = await connect([], { pipeline });
    const first = call("apply_fix", { project: "alpha" });
    await new Promise((r) => setTimeout(r, 20));
    const second = await call("preview_fix", { project: "beta" });
    assert.equal(second.isError, true);
    assert.match(second.content[0].text, /already running a fix on alpha/);
    release();
    assert.equal((await first).isError, undefined);
    assert.equal((await call("preview_fix", { project: "beta" })).isError, undefined, "free again afterwards");
  });

  it("refuses an unknown severity or project", async () => {
    const { runs, pipeline } = recorder();
    const { call } = await connect([], { pipeline });
    assert.match((await call("apply_fix", { project: "alpha", severity: "urgent" })).content[0].text, /severity should be one of/);
    assert.match((await call("apply_fix", { project: "zeta" })).content[0].text, /No project called zeta/);
    assert.equal(runs.length, 0);
  });

  it("passes the pipeline's log on as progress and in the answer", async () => {
    const level = consola.level;
    const reporters = consola.options.reporters;
    consola.setReporters([]);
    consola.level = 3;
    try {
      const pipeline: PipelineRunner = async (ps) => {
        consola.info("alpha: Applying fix");
        consola.warn("alpha: Build failed, reverting changes");
        return ps.map((p) => report(p));
      };
      const { client } = await connect([], { pipeline });
      const messages: string[] = [];
      const r = (await client.callTool({ name: "apply_fix", arguments: { project: "alpha" } }, undefined, {
        onprogress: (p) => messages.push(p.message ?? ""),
      })) as Result;
      assert.deepEqual(r.structuredContent.log, ["alpha: Applying fix", "alpha: Build failed, reverting changes"]);
      assert.deepEqual(messages, r.structuredContent.log);
    } finally {
      consola.setReporters(reporters);
      consola.level = level;
    }
  });
});

describe("shutdown", () => {
  // A client that quits mid-apply_fix must not leave the repository on the
  // fix branch: the pipeline's finally block never runs once the process exits.
  it("unwinds a fix in flight before it exits, once", async () => {
    const order: string[] = [];
    registerCleanup({ describe: () => "repo", run: async () => void order.push("cleanup") });
    let exited!: () => void;
    const done = new Promise<void>((resolve) => (exited = resolve));
    const stop = shutdown(
      async () => void order.push("close"),
      (code) => {
        order.push(`exit ${code}`);
        exited();
      },
    );
    stop();
    stop();
    await done;
    assert.deepEqual(order, ["cleanup", "close", "exit 0"]);
    assert.equal(pendingCount(), 0);
  });
});

describe("mcpLaunch", () => {
  it("repeats the dashboard's roots, projects, config and depth as absolute paths", () => {
    const launch = mcpLaunch(
      { root: ["rel/root"], project: ["/abs/p"], config: "conf.json", depth: 2 },
      "/usr/bin/node",
      "dist/index.js",
    );
    assert.equal(launch.command, "/usr/bin/node");
    assert.deepEqual(launch.args, [
      path.resolve("dist/index.js"),
      "mcp",
      "--root",
      path.resolve("rel/root"),
      "--project",
      path.resolve("/abs/p"),
      "--config",
      path.resolve("conf.json"),
      "--depth",
      "2",
    ]);
  });
});

describe("fujin mcp over stdio", () => {
  // Anything else on stdout breaks the protocol for every client.
  it("starts, answers on stdout, and logs only to stderr", { timeout: 60_000 }, async () => {
    const project = tempDir();
    writeJson(project, "package.json", { name: "fixture", version: "1.0.0" });
    const home = tempDir();
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "src/index.ts", "mcp", "--no-cache", "-p", project],
      cwd: root,
      env: { ...(process.env as Record<string, string>), XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, NO_COLOR: "1" },
      stderr: "pipe",
    });
    let stderr = "";
    transport.stderr?.on("data", (d) => (stderr += d));
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(transport);
    const r = (await client.callTool({ name: "list_projects", arguments: {} })) as Result;
    assert.deepEqual(r.structuredContent.projects.map((p: any) => p.name), ["fixture"]);
    await client.close();
    assert.match(stderr, /fujin mcp is ready with 1 project/);
  });

  // The client skips a line it can't parse, so this reads stdout itself. The
  // pipeline prints its summary with console.log, which went to stdout.
  it("keeps the pipeline's own output off stdout", { timeout: 60_000 }, async () => {
    const project = tempDir();
    writeJson(project, "package.json", { name: "fixture", version: "1.0.0" });
    const home = tempDir();
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts", "mcp", "--no-cache", "-p", project], {
      cwd: root,
      env: { ...process.env, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, NO_COLOR: "1" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    const answered = new Promise<void>((resolve) =>
      child.stdout.on("data", (d) => {
        stdout += d;
        if (/"id":2\b/.test(stdout)) resolve();
      }),
    );
    const send = (msg: object) => child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...msg })}\n`);
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    send({ method: "notifications/initialized" });
    send({ id: 2, method: "tools/call", params: { name: "preview_fix", arguments: { project: "fixture" } } });
    await answered;
    child.kill();
    const lines = stdout.split("\n").filter((l) => l.trim());
    for (const line of lines) assert.doesNotThrow(() => JSON.parse(line), `not MCP on stdout: ${line.slice(0, 120)}`);
    const reply = JSON.parse(lines.find((l) => /"id":2\b/.test(l)) ?? "{}");
    assert.equal(reply.result.structuredContent.dryRun, true);
    assert.match(stderr, /Dry run/);
  });
});

