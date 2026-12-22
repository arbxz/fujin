import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Presence, readAssistants } from "../src/presence.js";
import { pullAll, pullRepo } from "../src/pull.js";
import { projectId } from "../src/status.js";
import {
  cleanupTempDirs,
  commitAll,
  createRepo,
  fileExists,
  git,
  projectInfo,
  readFile,
  silenceLogs,
  tempDir,
  writeFile,
} from "./helpers/repo.js";

silenceLogs();
after(cleanupTempDirs);

/** A clone of an origin, and a second clone to push new commits from */
function setup() {
  const seed = createRepo({ branch: "main" });
  const origin = path.join(tempDir(), "origin.git");
  git(seed, "clone", "-q", "--bare", seed, origin);
  git(seed, "remote", "add", "origin", origin);
  git(seed, "fetch", "-q");
  git(seed, "branch", "-q", "--set-upstream-to=origin/main");
  const dir = path.join(tempDir(), "clone");
  git(seed, "clone", "-q", origin, dir);
  git(dir, "config", "user.name", "t");
  git(dir, "config", "user.email", "t@example.com");
  const push = (file: string, content = "new\n") => {
    writeFile(seed, file, content);
    git(seed, "add", "-Af");
    git(seed, "commit", "-qm", `add ${file}`);
    git(seed, "push", "-q", "origin", "main");
  };
  return { dir, origin, push, head: () => git(dir, "rev-parse", "HEAD") };
}

describe("pullRepo", () => {
  it("moves the branch forward and names changed lockfiles", async () => {
    const { dir, push } = setup();
    push("a.js");
    push("packages/x/pnpm-lock.yaml");
    const r = await pullRepo(dir);
    assert.deepEqual(r, { outcome: "pulled", branch: "main", commits: 2, lockfiles: ["packages/x/pnpm-lock.yaml"] });
    assert.ok(fileExists(dir, "a.js"));
    assert.equal((await pullRepo(dir)).outcome, "current");
  });

  it("only reports on a dry run", async () => {
    const { dir, push, head } = setup();
    push("package-lock.json", "{}\n");
    const before = head();
    const r = await pullRepo(dir, { dryRun: true });
    assert.equal(r.commits, 1);
    assert.deepEqual(r.lockfiles, ["package-lock.json"]);
    assert.equal(head(), before);
  });

  it("leaves uncommitted changes alone, staged or not", async () => {
    const { dir, push, head } = setup();
    push("a.js");
    const before = head();
    writeFile(dir, "src.js", "mine\n");
    assert.deepEqual([(await pullRepo(dir)).outcome, (await pullRepo(dir)).reason], ["skipped", "Uncommitted changes"]);
    git(dir, "add", "-A");
    assert.equal((await pullRepo(dir)).reason, "Uncommitted changes");
    assert.equal(head(), before);
    assert.equal(readFile(dir, "src.js"), "mine\n");
  });

  it("pulls past untracked files, but never over one", async () => {
    const { dir, push } = setup();
    writeFile(dir, "notes.txt", "mine\n");
    push("a.js");
    assert.equal((await pullRepo(dir)).outcome, "pulled");
    push("notes.txt");
    const r = await pullRepo(dir);
    assert.equal(r.outcome, "skipped");
    assert.match(r.reason ?? "", /^notes\.txt is not in git here/);
    assert.equal(readFile(dir, "notes.txt"), "mine\n");
  });

  it("never overwrites an ignored file such as .env", async () => {
    const { dir, push, head } = setup();
    fs.appendFileSync(path.join(dir, ".git/info/exclude"), "\n.env\n");
    writeFile(dir, ".env", "SECRET=mine\n");
    const before = head();
    push(".env", "SECRET=theirs\n");
    const r = await pullRepo(dir);
    assert.equal(r.outcome, "skipped");
    assert.equal(readFile(dir, ".env"), "SECRET=mine\n");
    assert.equal(head(), before);
  });

  it("does not merge a branch that has split", async () => {
    const { dir, push, head } = setup();
    push("a.js");
    writeFile(dir, "b.js", "mine\n");
    commitAll(dir, "mine");
    const before = head();
    const r = await pullRepo(dir);
    assert.match(r.reason ?? "", /split from its upstream: 1 to push, 1 to pull/);
    assert.equal(head(), before);
  });

  it("counts a branch that is only ahead as up to date", async () => {
    const { dir } = setup();
    writeFile(dir, "b.js", "mine\n");
    commitAll(dir, "mine");
    assert.equal((await pullRepo(dir)).outcome, "current");
  });

  it("skips a detached checkout, a branch with no upstream, and one whose upstream is gone", async () => {
    const { dir, origin } = setup();
    git(dir, "checkout", "-q", "--detach");
    assert.equal((await pullRepo(dir)).reason, "Not on a branch");
    git(dir, "checkout", "-qb", "local");
    assert.equal((await pullRepo(dir)).reason, "local has no upstream");
    git(dir, "push", "-q", "-u", "origin", "local");
    git(origin, "branch", "-D", "local");
    git(dir, "fetch", "-q", "--prune");
    assert.match((await pullRepo(dir)).reason ?? "", /upstream is gone/);
  });

  it("does not run the project's hooks", async () => {
    const { dir, push } = setup();
    const hook = path.join(dir, ".git/hooks/post-merge");
    writeFile(dir, ".git/hooks/post-merge", "#!/bin/sh\ntouch hook-ran\n");
    fs.chmodSync(hook, 0o755);
    push("a.js");
    assert.equal((await pullRepo(dir)).outcome, "pulled");
    assert.equal(fileExists(dir, "hook-ran"), false);
  });

  it("says why a fetch failed", async () => {
    const { dir } = setup();
    git(dir, "remote", "set-url", "origin", path.join(tempDir(), "nowhere"));
    const r = await pullRepo(dir);
    assert.equal(r.outcome, "failed");
    assert.match(r.reason ?? "", /^Could not fetch: .*nowhere/);
  });

  it("stays out of the way of an assistant's fix", async () => {
    const { dir, push, head } = setup();
    push("a.js");
    const before = head();
    const presenceDir = tempDir();
    const p = new Presence(presenceDir);
    p.open({ name: "claude-code" });
    const job = p.begin("apply_fix");
    job.project({ id: projectId(path.join(dir, "packages/x")), name: "x" });
    while (!(await readAssistants(presenceDir)).connected[0]?.current[0]?.project) {
      await new Promise((r) => setTimeout(r, 5));
    }
    assert.equal((await pullRepo(dir, { presenceDir })).reason, "Claude Code is fixing it right now");
    assert.equal(head(), before);
    await p.close();
    assert.equal((await pullRepo(dir, { presenceDir })).outcome, "pulled");
  });
});

describe("pullAll", () => {
  it("pulls a repository once, however many projects it holds", async () => {
    const { dir, push } = setup();
    push("a.js");
    const all = await pullAll([
      projectInfo(path.join(dir, "packages/x"), { gitRoot: dir }),
      projectInfo(dir, { name: "root", gitRoot: dir }),
      projectInfo(tempDir(), { hasGit: false }),
    ]);
    assert.equal(all.length, 1);
    assert.equal(all[0].project.name, "root");
    assert.equal(all[0].result.commits, 1);
  });
});
