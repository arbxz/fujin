import path from "node:path";
import { execa } from "execa";
import { redactGitError } from "./git.js";
import { fixingIn } from "./presence.js";
import { mapWithLimit } from "./semaphore.js";
import type { ProjectInfo } from "./types.js";

/**
 * `fujin pull` and the dashboard's pull buttons: bring the branch each
 * repository is on up to date with its upstream.
 *
 * Only ever a fast-forward of the current branch. Anything that would need a
 * decision (local changes, a branch that has split from its upstream) is left
 * as it was, with the reason. The project's git hooks do not run: a post-merge
 * hook often installs, and it can come from the commits just pulled.
 */

export interface PullResult {
  outcome: "pulled" | "current" | "skipped" | "failed";
  branch: string | null;
  /** Commits brought in, or that a dry run would bring in */
  commits: number;
  /** Lockfiles those commits change, relative to the repository */
  lockfiles: string[];
  /** Why it was skipped or failed */
  reason?: string;
}

export interface PullOptions {
  /** Fetch and report, but leave the branch where it is */
  dryRun?: boolean;
  /** Where assistants say what they are fixing; null to not look */
  presenceDir?: string | null;
  fetchTimeoutMs?: number;
}

const LOCKFILES = new Set(["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock"]);

const running = new Map<string, Promise<PullResult>>();

/** Pull one repository. Two calls for the same one share the work. */
export function pullRepo(gitRoot: string, options: PullOptions = {}): Promise<PullResult> {
  const key = `${options.dryRun ? "dry:" : ""}${path.resolve(gitRoot)}`;
  const already = running.get(key);
  if (already) return already;
  const work = pull(gitRoot, options).finally(() => running.delete(key));
  running.set(key, work);
  return work;
}

async function pull(gitRoot: string, options: PullOptions): Promise<PullResult> {
  const result: PullResult = { outcome: "skipped", branch: null, commits: 0, lockfiles: [] };
  const skip = (reason: string): PullResult => ({ ...result, outcome: "skipped", reason });
  const fail = (what: string, err: unknown): PullResult => ({
    ...result,
    outcome: "failed",
    reason: `${what}: ${gitMessage(err)}`,
  });
  const git = async (args: string[], timeout = 60_000) =>
    (
      await execa("git", args, {
        cwd: gitRoot,
        timeout,
        stdin: "ignore",
        // English messages, since one of them is read below.
        env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      })
    ).stdout.trim();
  const ask = (args: string[]) => git(args).catch(() => "");

  try {
    const branch = await ask(["symbolic-ref", "--quiet", "--short", "HEAD"]);
    if (!branch) return skip("Not on a branch");
    result.branch = branch;

    const remote = await ask(["config", "--get", `branch.${branch}.remote`]);
    const merges = await ask(["config", "--get", `branch.${branch}.merge`]);
    if (!remote || !merges) return skip(`${branch} has no upstream`);
    if (remote === ".") return skip(`${branch} follows another local branch`);

    const fixer = await fixingIn(options.presenceDir ?? null, gitRoot);
    if (fixer) return skip(`${fixer} is fixing it right now`);

    if (await git(["status", "--porcelain", "--untracked-files=no"])) return skip("Uncommitted changes");

    try {
      await git(["fetch", "--quiet", "--no-tags", remote], options.fetchTimeoutMs ?? 60_000);
    } catch (err) {
      return fail("Could not fetch", err);
    }

    const upstream = await ask(["rev-parse", "--verify", "--quiet", "@{upstream}^{commit}"]);
    if (!upstream) return skip(`${branch}'s upstream is gone from ${remote}`);
    const head = await ask(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
    if (!head) return skip(`${branch} has no commits yet`);

    const [ahead, behind] = (await git(["rev-list", "--left-right", "--count", `${head}...${upstream}`]))
      .split(/\s+/)
      .map(Number);
    if (behind === 0) return { ...result, outcome: "current" };
    if (ahead > 0) {
      return skip(`${branch} has split from its upstream: ${ahead} to push, ${behind} to pull`);
    }

    const changed = await git(["diff", "--name-only", "-z", "--no-renames", head, upstream]);
    const lockfiles = changed.split("\0").filter((f) => LOCKFILES.has(path.posix.basename(f)));

    if (!options.dryRun) {
      try {
        await git([
          "-c",
          "core.hooksPath=/dev/null",
          "merge",
          "--ff-only",
          "--quiet",
          "--no-autostash",
          // Without this git replaces an ignored file, such as .env, when a
          // pulled commit starts tracking one of the same name.
          "--no-overwrite-ignore",
          upstream,
        ]);
      } catch (err) {
        const text = String((err as { stderr?: unknown }).stderr ?? "");
        const file = /untracked working tree files would be overwritten by merge:\s*\n\s*(.+)/.exec(text)?.[1];
        if (file) return skip(`${file.trim()} is not in git here, and pulling would overwrite it`);
        return fail("Could not update", err);
      }
    }
    return { ...result, outcome: "pulled", commits: behind, lockfiles };
  } catch (err) {
    return fail("Could not read the repository", err);
  }
}

/** What git said first, such as GitHub's "ERROR: Repository not found.", without credentials */
function gitMessage(err: unknown): string {
  const e = err as { timedOut?: boolean; stderr?: unknown };
  if (e.timedOut) return "it took too long";
  const lines = redactGitError(typeof e.stderr === "string" && e.stderr.trim() ? e.stderr : err)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return (lines.find((l) => /^(fatal|error):/i.test(l)) ?? lines[0] ?? "git gave no reason").replace(/^(fatal|error): /i, "");
}

export interface RepoPull {
  gitRoot: string;
  /** The repository's own project where there is one, else the first found in it */
  project: ProjectInfo;
  result: PullResult;
}

/** Pull every repository the projects live in, each one once, four at a time. */
export async function pullAll(projects: ProjectInfo[], options: PullOptions = {}): Promise<RepoPull[]> {
  const repos = new Map<string, ProjectInfo>();
  for (const p of projects) {
    const root = p.gitRoot ?? (p.hasGit ? p.path : null);
    if (root && (!repos.has(root) || p.path === root)) repos.set(root, p);
  }
  return mapWithLimit([...repos], 4, async ([gitRoot, project]) => ({
    gitRoot,
    project,
    result: await pullRepo(gitRoot, options),
  }));
}
