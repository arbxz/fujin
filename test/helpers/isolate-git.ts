// Loaded before every test file (see the "test" script in package.json).

// fujin, 2026-12-14: git runs hooks with GIT_DIR and friends set to the
// repository being pushed (always so from a linked worktree). The pre-push
// hook runs `pnpm test`, every git command in the tests inherited them, and
// the fixtures' init, commit, branch -M and config went to the real
// repository instead of their temporary ones: local main overwritten, a
// branch deleted, core.bare set and a test identity written to its config.
// Drop them so each test's git finds its repository from its own folder.

import { LOCAL_GIT_ENV } from "./local-git-env.js";

for (const name of LOCAL_GIT_ENV) delete process.env[name];
