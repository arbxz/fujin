import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import { adoptLegacyFiles, legacyPath } from "../src/legacy.js";
import { isBackupFile } from "@arbxz/repo-core";
import { cleanupTempDirs, readFile, silenceLogs, tempDir, writeJson } from "./helpers/repo.js";

silenceLogs();
after(cleanupTempDirs);

// fujin was depstorm until 2.0.0. Someone upgrading keeps their watched
// folders, preferences, cached audits and config files.

describe("adoptLegacyFiles", () => {
  it("copies depstorm's data files to fujin's folders", async () => {
    const base = tempDir();
    writeJson(base, "depstorm/monitored.json", { folders: ["/work/api"] });
    writeJson(base, "depstorm/prefs.json", { theme: "dark" });
    const monitored = path.join(base, "fujin", "monitored.json");
    const prefs = path.join(base, "fujin", "prefs.json");

    assert.deepEqual(await adoptLegacyFiles([monitored, prefs]), [monitored, prefs]);
    assert.deepEqual(JSON.parse(readFile(base, "fujin/monitored.json")), { folders: ["/work/api"] });
    // The old files stay, so going back to depstorm still works.
    assert.ok(fs.existsSync(path.join(base, "depstorm", "prefs.json")));
  });

  it("never replaces a file fujin already has", async () => {
    const base = tempDir();
    writeJson(base, "depstorm/prefs.json", { theme: "dark" });
    writeJson(base, "fujin/prefs.json", { theme: "light" });
    assert.deepEqual(await adoptLegacyFiles([path.join(base, "fujin", "prefs.json")]), []);
    assert.deepEqual(JSON.parse(readFile(base, "fujin/prefs.json")), { theme: "light" });
  });

  it("does nothing when there was no depstorm", async () => {
    const base = tempDir();
    assert.deepEqual(await adoptLegacyFiles([path.join(base, "fujin", "ui.json")]), []);
    assert.ok(!fs.existsSync(path.join(base, "fujin")));
  });

  it("maps each fujin file to the same file in depstorm's folder", () => {
    assert.equal(legacyPath(path.join("/c", "fujin", "ui.json")), path.join("/c", "depstorm", "ui.json"));
  });
});

describe("config files from before the rename", () => {
  const inside = async <T>(dir: string, fn: () => Promise<T>) => {
    const cwd = process.cwd();
    process.chdir(dir);
    try {
      return await fn();
    } finally {
      process.chdir(cwd);
    }
  };

  it("are still read", async () => {
    const dir = tempDir();
    writeJson(dir, ".depstorm.json", { severityThreshold: "critical" });
    const config = await inside(dir, () => loadConfig());
    assert.equal(config.severityThreshold, "critical");
  });

  it("give way to a fujin file in the same folder", async () => {
    const dir = tempDir();
    writeJson(dir, ".depstorm.json", { severityThreshold: "critical" });
    writeJson(dir, ".fujin.json", { severityThreshold: "low" });
    const config = await inside(dir, () => loadConfig());
    assert.equal(config.severityThreshold, "low");
  });
});

describe("isBackupFile", () => {
  it("knows the backups of a depstorm run that was cut short", () => {
    assert.ok(isBackupFile("pnpm-lock.yaml.fujin-backup"));
    assert.ok(isBackupFile("package.json.depstorm-backup"));
    assert.ok(!isBackupFile("package.json"));
  });
});
