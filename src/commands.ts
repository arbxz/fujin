/**
 * The commands the dashboard's Commands panel can build. The page renders its
 * form from this list and the server checks every request against it, so a
 * line the page shows and a line the server runs come from the same code.
 *
 * Only commands that cannot change a project run from the page: `scan`, and
 * `run`, `pull` or `release` with --dry-run. Everything else is built for copying
 * into a terminal, where a person starts it.
 */

export type FlagKind = "toggle" | "choice" | "text";

export interface FlagSpec {
  /** The long option without its dashes: "dry-run", "no-fix", "fix-branch" */
  name: string;
  kind: FlagKind;
  label: string;
  help?: string;
  choices?: readonly string[];
  /** Toggles start on or off; text and choice fields start with this value */
  default?: boolean | string;
  placeholder?: string;
  /** Text the command needs before it can be copied */
  required?: boolean;
  /** Turning it on means the line can commit, push or release */
  writes?: boolean;
}

export interface CommandSpec {
  id: string;
  summary: string;
  /** Takes --root, --project and --config like the dashboard */
  discovery: boolean;
  /** "dry-run": runs from the page only while --dry-run is on */
  runs: "always" | "dry-run" | "never";
  flags: FlagSpec[];
}

const SEVERITY = ["critical", "high", "moderate", "low", "info"] as const;

export const COMMANDS: readonly CommandSpec[] = [
  {
    id: "scan",
    summary: "List every project fujin finds under your folders.",
    discovery: true,
    runs: "always",
    flags: [],
  },
  {
    id: "run",
    summary: "Audit, fix and verify. With a dry run it only reports what it would do.",
    discovery: true,
    runs: "dry-run",
    flags: [
      { name: "dry-run", kind: "toggle", label: "Dry run", help: "Report what would happen and change nothing", default: true },
      { name: "severity", kind: "choice", label: "Lowest severity to fix", choices: SEVERITY },
      { name: "no-fix", kind: "toggle", label: "Audit only", help: "Skip the fix step" },
      { name: "no-build", kind: "toggle", label: "Skip the build check" },
      { name: "no-research", kind: "toggle", label: "Skip upgrade research", help: "No release-note lookups for fixes that need a new major" },
      { name: "no-git", kind: "toggle", label: "No git", help: "No branches, commits, pushes or merges" },
      { name: "push", kind: "toggle", label: "Push fix branches", writes: true },
      { name: "merge", kind: "toggle", label: "Merge fix branches", writes: true },
      { name: "release", kind: "toggle", label: "Release after merging to main", writes: true },
      { name: "fail-on", kind: "choice", label: "Exit with an error at", choices: SEVERITY },
    ],
  },
  {
    id: "release",
    summary: "Cut a patch release of each repository with unreleased commits on main.",
    discovery: true,
    runs: "dry-run",
    flags: [
      { name: "dry-run", kind: "toggle", label: "Dry run", help: "List what would be released", default: true },
      { name: "yes", kind: "toggle", label: "Don't ask before releasing", writes: true },
    ],
  },
  {
    id: "pull",
    summary: "Fast-forward each project's current branch from its upstream.",
    discovery: true,
    runs: "dry-run",
    flags: [
      { name: "dry-run", kind: "toggle", label: "Dry run", help: "Fetch and list what would be pulled", default: true },
    ],
  },
  {
    id: "push",
    summary: "Push fix branches that an earlier run made.",
    discovery: true,
    runs: "never",
    flags: [
      { name: "fix-branch", kind: "text", label: "Fix branch", placeholder: "Empty for today's audit-fix branch" },
      { name: "yes", kind: "toggle", label: "Don't ask before pushing" },
    ],
  },
  {
    id: "merge",
    summary: "Merge fix branches into a target branch, locally unless you add Push.",
    discovery: true,
    runs: "never",
    flags: [
      { name: "fix-branch", kind: "text", label: "Fix branch", placeholder: "Empty for today's audit-fix branch" },
      { name: "branch", kind: "text", label: "Merge into", placeholder: "main" },
      { name: "push", kind: "toggle", label: "Push after merging" },
      { name: "yes", kind: "toggle", label: "Don't ask before merging" },
    ],
  },
  {
    id: "schedule",
    summary: "Keep running the pipeline on a cron schedule.",
    discovery: true,
    runs: "never",
    flags: [
      { name: "cron", kind: "text", label: "Cron expression", placeholder: "0 9 * * 1", required: true },
      { name: "timezone", kind: "text", label: "Timezone", placeholder: "Europe/Paris" },
      { name: "run-now", kind: "toggle", label: "Run once now too" },
    ],
  },
  {
    id: "init",
    summary: "Create a fujin config file in the current folder.",
    discovery: false,
    runs: "never",
    flags: [],
  },
];

export type FlagValues = Record<string, unknown>;

export class CommandError extends Error {}

export function findCommand(id: unknown): CommandSpec | undefined {
  return COMMANDS.find((c) => c.id === id);
}

function value(flag: FlagSpec, values: FlagValues): boolean | string | undefined {
  const v = Object.hasOwn(values, flag.name) ? values[flag.name] : flag.default;
  if (flag.kind === "toggle") {
    if (v === undefined) return false;
    if (typeof v !== "boolean") throw new CommandError(`${flag.label} must be on or off.`);
    return v;
  }
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string") throw new CommandError(`${flag.label} must be text.`);
  const text = v.trim();
  if (text === "") return undefined;
  if (flag.kind === "choice" && !flag.choices?.includes(text)) {
    throw new CommandError(`${flag.label} must be one of ${flag.choices?.join(", ")}.`);
  }
  // Each value is its own argument (no shell), but a leading dash would
  // still be read as another option.
  if (text.startsWith("-") || /[\r\n\0]/.test(text)) {
    throw new CommandError(`${flag.label} can't start with a dash or span lines.`);
  }
  return text;
}

/** The command and its options, without the CLI path or the folders */
export function commandArgs(id: unknown, values: FlagValues = {}): string[] {
  const spec = findCommand(id);
  if (!spec) throw new CommandError("Unknown command.");
  for (const key of Object.keys(values)) {
    if (!spec.flags.some((f) => f.name === key)) {
      throw new CommandError(`${spec.id} has no option "${key}".`);
    }
  }
  const args = [spec.id];
  for (const flag of spec.flags) {
    const v = value(flag, values);
    if (v === true) args.push(`--${flag.name}`);
    else if (typeof v === "string") args.push(`--${flag.name}`, v);
    else if (flag.required) throw new CommandError(`${flag.label} is needed.`);
  }
  return args;
}

/** Whether the page may start this line, and if not, why */
export function runsInApp(
  id: unknown,
  values: FlagValues = {},
): { ok: true } | { ok: false; reason: string } {
  const spec = findCommand(id);
  if (!spec) return { ok: false, reason: "Unknown command." };
  if (spec.runs === "never") {
    return { ok: false, reason: `${spec.id} changes your repositories, so it runs from a terminal.` };
  }
  if (spec.runs === "dry-run") {
    const on = (name: string) => value(spec.flags.find((f) => f.name === name) as FlagSpec, values) === true;
    if (!on("dry-run")) {
      return { ok: false, reason: "Without a dry run this changes your repositories, so it runs from a terminal." };
    }
    const writer = spec.flags.find((f) => f.writes && on(f.name));
    if (writer) return { ok: false, reason: `"${writer.label}" can change your repositories, so this runs from a terminal.` };
  }
  return { ok: true };
}

/**
 * How to start this CLI with the dashboard's folders: `node <entry>` plus the
 * --root, --project, --config and --depth it was given.
 */
export interface CliLaunch {
  command: string;
  args: string[];
  discovery: string[];
}

/** The discovery options for a launch, with the page's added folders as roots */
export function discoveryArgs(launch: CliLaunch, added: readonly string[]): string[] {
  return [...launch.discovery, ...added.flatMap((folder) => ["--root", folder])];
}
