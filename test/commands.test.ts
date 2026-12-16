import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COMMANDS, CommandError, commandArgs, discoveryArgs, runsInApp } from "../src/commands.js";

describe("commandArgs", () => {
  it("starts run as a dry run, and adds options in a fixed order", () => {
    assert.deepEqual(commandArgs("run"), ["run", "--dry-run"]);
    assert.deepEqual(commandArgs("run", { "no-git": true, severity: "high", "dry-run": false }), [
      "run",
      "--severity",
      "high",
      "--no-git",
    ]);
  });

  it("refuses an unknown command, option or choice", () => {
    assert.throws(() => commandArgs("rm"), CommandError);
    assert.throws(() => commandArgs("scan", { root: "/" }), /no option "root"/);
    assert.throws(() => commandArgs("run", { severity: "urgent" }), /one of critical/);
    assert.throws(() => commandArgs("run", { "no-fix": "yes" }), /on or off/);
  });

  it("refuses text that would read as another option or another line", () => {
    assert.throws(() => commandArgs("push", { "fix-branch": "--force" }), /dash/);
    assert.throws(() => commandArgs("push", { "fix-branch": "a\nb" }), /lines/);
    assert.deepEqual(commandArgs("push", { "fix-branch": " audit-fix/x " }), ["push", "--fix-branch", "audit-fix/x"]);
  });

  it("asks for text a command needs", () => {
    assert.throws(() => commandArgs("schedule"), /Cron expression is needed/);
    assert.deepEqual(commandArgs("schedule", { cron: "0 9 * * 1" }), ["schedule", "--cron", "0 9 * * 1"]);
  });
});

describe("runsInApp", () => {
  it("runs scan and dry runs only", () => {
    assert.deepEqual(runsInApp("scan"), { ok: true });
    assert.deepEqual(runsInApp("run"), { ok: true });
    assert.deepEqual(runsInApp("release"), { ok: true });
    assert.equal(runsInApp("run", { "dry-run": false }).ok, false);
    assert.equal(runsInApp("release", { "dry-run": false }).ok, false);
    for (const id of ["push", "merge", "schedule", "init"]) assert.equal(runsInApp(id).ok, false, id);
  });

  it("refuses a dry run that also asks to push, merge, release or skip the question", () => {
    for (const flag of ["push", "merge", "release"]) {
      const r = runsInApp("run", { [flag]: true });
      assert.equal(r.ok, false, flag);
    }
    assert.equal(runsInApp("release", { yes: true }).ok, false);
  });

  it("marks every option that can write", () => {
    // Every command that runs in the app must name its writing options, or a
    // new one would slip through as "safe".
    for (const c of COMMANDS.filter((c) => c.runs === "dry-run")) {
      assert.ok(c.flags.some((f) => f.name === "dry-run" && f.default === true), c.id);
    }
  });
});

describe("discoveryArgs", () => {
  it("adds the page's folders as roots after the dashboard's own", () => {
    const launch = { command: "node", args: ["cli.js"], discovery: ["--root", "/p", "--config", "/c.json"] };
    assert.deepEqual(discoveryArgs(launch, ["/extra"]), ["--root", "/p", "--config", "/c.json", "--root", "/extra"]);
  });
});
