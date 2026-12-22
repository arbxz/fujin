import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcpServer, outcome, type PipelineRunner } from "../src/mcp-server.js";
import { FIX_TOOLS, TOOLS } from "../src/mcp-tools.js";
import { clientName, Presence, readAssistants } from "../src/presence.js";
import { Workspace } from "../src/workspace.js";
import { cleanupTempDirs, readFile, silenceLogs, tempDir, testConfig } from "./helpers/repo.js";
import { fakes, projects } from "./helpers/status-fakes.js";

silenceLogs();
after(cleanupTempDirs);

const open: Presence[] = [];
after(() => Promise.all(open.map((p) => p.close())));
function presence(dir: string) {
  const p = new Presence(dir);
  open.push(p);
  return p;
}

/** Writes happen in the background, so wait for what they should lead to */
async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean): Promise<T> {
  for (let i = 0; ; i++) {
    const v = await read();
    if (ok(v)) return v;
    if (i > 200) assert.fail(`never got there: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

async function onlyFile(dir: string) {
  const [name] = (await fs.readdir(dir)).filter((n) => n.endsWith(".json"));
  const file = path.join(dir, name);
  return { file, data: JSON.parse(await fs.readFile(file, "utf-8")) };
}

describe("assistant presence", () => {
  it("names the client for a person", () => {
    assert.equal(clientName({ name: "claude-code" }), "Claude Code");
    assert.equal(clientName({ name: "x", title: "My Client" }), "My Client");
    assert.equal(clientName({ name: "cursor-vscode" }), "cursor-vscode");
    assert.equal(clientName(undefined), "An assistant");
    assert.ok(clientName({ name: "a".repeat(500) }).length <= 40);
  });

  it("shows a call while it runs, then what came of it", async () => {
    const dir = tempDir();
    const p = presence(dir);
    p.open({ name: "claude-code" });
    const job = p.begin("audit_project");
    job.project({ id: "1", name: "alpha" });
    const during = await until(() => readAssistants(dir), (a) => !!a.connected[0]?.current[0]?.project);
    assert.equal(during.connected[0].client, "Claude Code");
    assert.equal(during.connected[0].current[0].project?.name, "alpha");
    job.end(true, "2 advisories");
    const done = await until(() => readAssistants(dir), (a) => a.recent.length === 1);
    assert.deepEqual(done.connected[0].current, []);
    assert.equal(done.recent[0].detail, "2 advisories");
    assert.equal(done.recent[0].client, "Claude Code");
  });

  it("is gone once closed, and keeps what was done", async () => {
    const dir = tempDir();
    const p = presence(dir);
    p.open({ name: "a" });
    p.begin("audit_all").end(true, "2 audited");
    await p.close();
    const a = await readAssistants(dir);
    assert.deepEqual(a.connected, []);
    assert.equal(a.recent.length, 1);
  });

  it("does not trust a file left by a process that died or went quiet", async () => {
    const dir = tempDir();
    const p = presence(dir);
    p.open({ name: "a" });
    await until(() => readAssistants(dir), (a) => a.connected.length === 1);
    assert.equal((await readAssistants(dir, Date.now() + 60_000)).connected.length, 0, "no heartbeat");
    const { file, data } = await onlyFile(dir);
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    await fs.writeFile(file, JSON.stringify({ ...data, pid: dead }));
    assert.equal((await readAssistants(dir)).connected.length, 0, "its process has ended");
  });

  it("clears out old files and skips broken ones", async () => {
    const dir = tempDir();
    const p = presence(dir);
    p.open({ name: "a" });
    await p.close();
    await fs.writeFile(path.join(dir, "bad.json"), "{");
    await fs.writeFile(path.join(dir, "odd.json"), "null");
    await readAssistants(dir, Date.now() + 2 * 60 * 60_000);
    assert.deepEqual((await fs.readdir(dir)).sort(), ["bad.json", "odd.json"]);
    assert.deepEqual(await readAssistants(path.join(dir, "missing")), { connected: [], recent: [] });
  });

  it("never fails a call when its folder can't be written", async () => {
    const file = path.join(tempDir(), "file");
    await fs.writeFile(file, "");
    const p = presence(path.join(file, "sub"));
    p.open({ name: "a" });
    p.begin("audit_all").end(true);
    await p.close();
  });
});

describe("fujin mcp presence", () => {
  async function connect(pipeline?: PipelineRunner) {
    const dir = tempDir();
    const ws = await Workspace.open({
      projects,
      config: testConfig({ scanDepth: 2 }),
      cachePath: null,
      monitoredPath: null,
      collect: { ...fakes([]), discover: undefined },
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    const server = createMcpServer(ws, "9.9.9", { presence: presence(dir), ...(pipeline ? { pipeline } : {}) });
    const client = new Client({ name: "claude-code", version: "1.0.0" });
    await Promise.all([server.connect(a), client.connect(b)]);
    return { dir, client };
  }

  it("announces the client on connecting, before any call", async () => {
    const { dir } = await connect();
    const a = await until(() => readAssistants(dir), (x) => x.connected.length === 1);
    assert.equal(a.connected[0].client, "Claude Code");
  });

  it("records the project and result of an audit", async () => {
    const { dir, client } = await connect();
    await client.callTool({ name: "audit_project", arguments: { project: "beta" } });
    const [e] = (await until(() => readAssistants(dir), (x) => x.recent.length === 1)).recent;
    assert.equal(e.project?.name, "beta");
    assert.equal(e.ok, true);
    assert.match(e.detail ?? "", /^\d+ advisor(y|ies)$/);
  });

  it("records a refused call, and one that throws, as failed", async () => {
    const { dir, client } = await connect(async () => {
      throw new Error("npm fell over");
    });
    await client.callTool({ name: "audit_project", arguments: { project: "nope" } });
    await client.callTool({ name: "apply_fix", arguments: { project: "beta" } }).catch(() => {});
    const a = await until(() => readAssistants(dir), (x) => x.recent.length === 2);
    assert.deepEqual(a.recent.map((e) => e.ok), [false, false]);
    assert.ok(a.recent.some((e) => e.detail === "npm fell over"));
    assert.deepEqual(a.connected[0].current, []);
  });

  it("says what a fix did in a few words", () => {
    const say = (p: object) => outcome("apply_fix", { content: [], structuredContent: { projects: [p] } });
    assert.equal(say({ fixBranch: "audit-fix/x", fix: { fixedCount: 1 } }), "1 advisory fixed on audit-fix/x, not pushed");
    assert.match(say({ reverted: true }), /undone/);
    assert.equal(say({ gitSkippedReason: "uncommitted changes" }), "Not fixed: uncommitted changes");
  });

  it("has words on the page for every tool", () => {
    const page = readFile(path.resolve("ui"), "app.js");
    const work = page.slice(page.indexOf("const WORK = {"), page.indexOf("const doing ="));
    for (const t of [...TOOLS, ...FIX_TOOLS]) assert.match(work, new RegExp(`\\b${t.name}: \\{`), t.name);
  });
});
