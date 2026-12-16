/**
 * The tools `fujin mcp` offers.
 *
 * TOOLS only read and audit. FIX_TOOLS run the fix pipeline, the same
 * runPipeline `fujin run` drives: preview_fix as a dry run, apply_fix for
 * real, one project at a time. apply_fix stops at a local fix branch and
 * commit. Pushing, merging and releasing stay something a person starts from
 * the CLI, whatever the config says, and `fujin mcp --read-only` leaves
 * FIX_TOOLS out altogether.
 */

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties: false;
  };
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
    openWorldHint: boolean;
  };
}

const project = {
  type: "string",
  description: "The project's name, its full path (~ works) or its id, as list_projects gives them.",
};

const folder = {
  type: "string",
  description: "A full path to a folder; ~ is the home folder.",
};

export const TOOLS: ToolDef[] = [
  {
    name: "list_projects",
    title: "List projects",
    description:
      "Every project fujin watches, with its level (danger, warn, ok, or unknown when never audited), branch, unpushed and unpulled commits, local changes, advisory counts from the last audit, and the latest CI run. Read from local git and fujin's cache, so it is quick and may be out of date: refresh_project and audit_project bring a project up to date.",
    inputSchema: {
      type: "object",
      properties: {
        filter: {
          type: "string",
          enum: ["all", "attention", "advisories", "git"],
          description:
            "attention: danger or warn. advisories: open advisories in the last audit. git: local changes or commits not pushed or pulled. Default all.",
        },
        query: { type: "string", description: "Only projects whose name, path or branch contains this." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "project_status",
    title: "Project status",
    description:
      "One project in full: git state, last tag and commit, CI, and every advisory from the last audit with its severity, affected range and whether a patched release exists or the fix needs a new major.",
    inputSchema: { type: "object", properties: { project }, required: ["project"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "refresh_project",
    title: "Refresh git and CI",
    description:
      "Fetch from origin (never pulls, merges or touches the working tree), read the git state again, and ask GitHub for the latest CI run on the current branch.",
    inputSchema: { type: "object", properties: { project }, required: ["project"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "audit_project",
    title: "Audit a project",
    description:
      "Run the project's package manager audit against the registry, with the ignore rules from fujin's config. Takes from a few seconds to a minute. The result is saved, so the dashboard shows it too.",
    inputSchema: { type: "object", properties: { project }, required: ["project"], additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "audit_all",
    title: "Audit every project",
    description:
      "Audit every project, three at a time, and return the summary list_projects gives. Can take several minutes with many projects; progress is reported as it goes.",
    inputSchema: {
      type: "object",
      properties: {
        only_unaudited: { type: "boolean", description: "Skip projects that already have an audit result." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "list_folders",
    title: "List added folders",
    description: "Folders added by hand to fujin's watch list, on top of the roots in its config.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: "add_folder",
    title: "Watch a folder",
    description:
      "Add a folder to fujin's watch list: a project, or a folder holding several, found the way the configured roots are. The dashboard shows them too.",
    inputSchema: { type: "object", properties: { path: folder }, required: ["path"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  {
    name: "remove_folder",
    title: "Stop watching a folder",
    description:
      "Take a folder off the watch list. Only the list changes; the folder and its projects are left alone.",
    inputSchema: { type: "object", properties: { path: folder }, required: ["path"], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
  },
];

const severity = {
  type: "string",
  enum: ["critical", "high", "moderate", "low", "info"],
  description: "Lowest severity to fix. Default: severityThreshold from fujin's config (high unless set).",
};

export const FIX_TOOLS: ToolDef[] = [
  {
    name: "preview_fix",
    title: "Preview a fix",
    description:
      "A dry run of fujin's fix pipeline for one project (`fujin run --dry-run`): audit, then say what the fix would do or why it would be skipped, with no file, dependency or branch changed. For advisories whose only fix is a new major it also retrieves release notes, the packages that hold the upgrade back and where they call it (majorUpgrades). Takes up to a few minutes; progress is reported as it goes.",
    inputSchema: {
      type: "object",
      properties: { project, severity },
      required: ["project"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "apply_fix",
    title: "Apply a fix",
    description:
      "Run fujin's fix pipeline for one project, as `fujin run` does: audit, branch off (audit-fix/<date>), apply the package manager's audit fix inside the release-age cooldown, reinstall, verify the build and revert if the fix broke it, then commit on the fix branch and switch back. Never pushes, merges or releases. A project with uncommitted changes is skipped rather than stashed. Installs and builds can take several minutes; progress is reported as it goes. Run preview_fix first and tell the user what it will change.",
    inputSchema: {
      type: "object",
      properties: { project, severity },
      required: ["project"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  },
];
