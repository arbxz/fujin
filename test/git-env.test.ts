import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { LOCAL_GIT_ENV } from "./helpers/local-git-env.js";

// fujin, 2026-12-14: run from a pre-push hook, the tests inherited
// GIT_DIR and rewrote the real repository. See helpers/isolate-git.ts.
describe("test environment", () => {
  it("carries none of git's repository variables, even when run from a hook", () => {
    const leaked = LOCAL_GIT_ENV.filter((name) => process.env[name] !== undefined);
    assert.deepEqual(leaked, []);
  });
});
