import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { findNeighbours, neighbourHints } from "../src/neighbours.js";
import { cleanupTempDirs, tempDir } from "./helpers/repo.js";

after(cleanupTempDirs);

function touch(...parts: string[]) {
  const file = path.join(...parts);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "");
}

describe("findNeighbours", () => {
  it("finds nothing on a computer without them", () => {
    const home = tempDir();
    for (const p of ["darwin", "win32", "linux"] as const) assert.deepEqual(findNeighbours({}, p, home), []);
  });

  it("finds each app by the file it leaves, where that platform keeps it", () => {
    const places = { darwin: ["Library", "Application Support"], win32: ["AppData", "Roaming"], linux: [".local", "share"] } as const;
    for (const [platform, base] of Object.entries(places)) {
      const home = tempDir();
      touch(home, ...base, "com.arbxz.gnom", "last-scan.json");
      assert.deepEqual(findNeighbours({}, platform as NodeJS.Platform, home), ["gnom"], platform);
      touch(home, ...base, platform === "linux" ? "kodo" : "Kodo", "kodo.db");
      assert.deepEqual(findNeighbours({}, platform as NodeJS.Platform, home), ["gnom", "kodo"], platform);
    }
  });

  it("follows KODO_DATA_DIR", () => {
    const [home, data] = [tempDir(), tempDir()];
    touch(data, "kodo.db");
    assert.deepEqual(findNeighbours({ KODO_DATA_DIR: data }, "darwin", home), ["kodo"]);
  });
});

describe("neighbourHints", () => {
  it("names only the apps that are here", () => {
    assert.equal(neighbourHints([]), "");
    assert.match(neighbourHints(["kodo"]), /source_ref/);
    assert.doesNotMatch(neighbourHints(["kodo"]), /gnom/);
  });
});
