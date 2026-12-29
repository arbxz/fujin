# fujin mcp

`fujin mcp` is an MCP server that runs over stdio. An assistant (Claude
Code, Claude Desktop, Cursor, the MCP Inspector) starts it and gets the same
view of your projects as `fujin ui`, and can preview and apply dependency
fixes through the same pipeline as `fujin run`.

## How it fits with the dashboard

The dashboard's work happens in Node, not in the page, so `fujin mcp` does
the same work itself. It doesn't need the dashboard open or paired.

Both front ends sit on `src/workspace.ts`, and they share these files:

- `~/.cache/fujin/ui.json` (`%LOCALAPPDATA%\fujin\ui.json` on
  Windows): audit and CI results. Each entry carries a
  `savedAt` time, and a save merges into the file, keeping the newer entry for
  each project, so two processes never undo each other's audits.
- `~/.config/fujin/monitored.json`: folders added by hand. Each process
  rereads it before it lists projects, so a folder added from the page shows
  up for the assistant and the other way round.
- `~/.cache/fujin/assistants/`: one small file per running `fujin mcp`, saying
  which client started it, what it is doing and its last 20 calls
  (`src/presence.ts`). The dashboard reads the folder every two seconds while
  its window is visible.

## What the dashboard shows

While an assistant is connected, its name is in the title bar, with what it is
doing: "Claude Code: Fixing my-app". The project it is working on carries the
same mark in the list, and that project's refresh and audit buttons are off
during a fix. Audits it runs appear as they finish.

Click the name for who is connected and their latest calls.

A card appears in the corner only when an assistant changed something: a fix
finished, or a folder was added or removed. A folder's card goes after eight
seconds. A fix's card stays until you close it, since it names the branch to
review. Reads and audits never raise a card.

A server that is killed can't say goodbye, so its name also goes when its
process has ended or it has been silent for 45 seconds.

## Connecting

In the dashboard, **Help**, then **Assistant**, prints both forms below with
real paths, including the desktop app's bundled CLI and the roots it was
started with. Copy from there rather than writing the paths by hand.

Claude Code:

```bash
claude mcp add fujin -- node /path/to/fujin/dist/index.js mcp --root ~/projects
```

Claude Desktop, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "fujin": {
      "command": "/path/to/node",
      "args": ["/path/to/fujin/dist/index.js", "mcp", "--root", "/Users/me/projects"]
    }
  }
}
```

Use full paths. Claude Desktop does not start servers in your shell, so `~`
and a bare `node` may not resolve. It takes the same discovery options as the
other commands (`--root`, `--project`, `--config`, `--depth`),
`--no-cache`, and `--read-only` to leave out the fix tools.

After adding it, restart Claude Desktop, or start a new Claude Code session:
a client reads its server list when it starts.

## What to ask

The assistant picks the tools; you ask in plain words. Some that work well:

- "Which of my projects need attention?" lists them with the reason for each.
- "Audit every project that hasn't been audited yet." runs `audit_all` with
  `only_unaudited`, and reports progress as it goes.
- "What's open on my-app, and what would fix it?" shows each advisory and the
  `fujin run` line to fix it.
- "Is anything behind origin?" refreshes git and CI first.
- "Watch ~/work/api as well." adds a folder, here and on the dashboard.
- "Triage my projects." runs the `triage` prompt: audit what's stale, sort by
  urgency, and give the next command for each.
- "What would fixing my-app change?" runs `preview_fix`, a dry run.
- "Fix the high advisories on my-app." previews, then runs `apply_fix` once
  you agree, and gives you the fix branch to review.

## With gnom and Kodo

When `fujin mcp` starts, it checks whether gnom and Kodo have run on this
computer (`src/neighbours.ts`). It looks for one of their files and reads
nothing. For each one it finds, it adds a few lines to the instructions the
assistant gets: put advisories that need a new major on a Kodo ticket, and use
gnom when the disk is full. The assistant does the work through each app's own
connection. fujin never calls the other two, and nothing changes when they
aren't there.

## If it doesn't show up

- **It works, but its name isn't in the title bar:** the client started an
  older fujin. Restart the client so it starts `fujin mcp` again, and check
  that its setup line points at the version you updated.
- **Claude Code:** `claude mcp list` should list `fujin` as connected. If
  it says failed, run the command it shows in a terminal: an error about
  Node's version or a missing file means a path in the setup is wrong.
- **Claude Desktop:** Settings, Developer shows each server and its log. A
  bare `node` or a path with `~` is the usual cause, so use the full paths the
  Help panel gives.
- **The desktop app moved or updated:** its bundled CLI path can change. Copy
  the setup from Help again.
- **No projects listed:** the server finds projects through the same `--root`
  options as the dashboard. Check them in the setup line.

## Tools

| Tool | Does |
|---|---|
| `list_projects` | Every project with its level, branch, ahead and behind, local changes, advisory counts and CI. Optional `filter` (`attention`, `advisories`, `git`, as on the page) and `query`. Reads local git and the cache only. |
| `project_status` | One project in full, with every advisory from the last audit. |
| `refresh_project` | `git fetch --no-tags origin`, then git state and the latest CI run through `gh`. |
| `audit_project` | The package manager's audit, with the config's ignore rules. |
| `audit_all` | Audits every project, three at a time, with progress notifications. `only_unaudited` skips projects that already have a result. |
| `list_folders` | The folders added by hand. |
| `add_folder` / `remove_folder` | Edit that list. Removing never touches the folder. |
| `preview_fix` | `fujin run --dry-run` on one project: the audit, whether a fix would go ahead (`wouldFix`, or `wouldSkipBecause`), and for fixes that need a new major, the release notes, dependents and call sites (`majorUpgrades`). Changes nothing. Optional `severity`. |
| `apply_fix` | `fujin run` on one project with push, merge and release off: audit, branch to `audit-fix/<date>`, audit fix inside the release-age cooldown, reinstall, verify the build (reverting if the fix broke it), commit, and switch back. Optional `severity`. |

A project can be named by its package name, its full path or its id. A name
two projects share is refused with both paths.

There is one prompt, `triage`. It audits what is stale, sorts the projects by
what needs attention and gives the next command for each.

## Fixing through the assistant

`preview_fix` and `apply_fix` call `runPipeline` from `src/pipeline.ts`, the
code `fujin run` drives, with the user's config and these changes for every
call (`fixConfig` in `src/mcp-server.ts`):

- `gitPush`, `gitMerge` and `gitRelease` are off, whatever the config says.
  A fix stays on a local branch until a person pushes it.
- `autoStash` is off. Nobody is there to answer "stash these changes?", so a
  project with uncommitted work is skipped and left as it was, and the answer
  says so (`gitSkippedReason`).
- No report files are written. The server's working folder is whatever the
  client chose; the report comes back in the answer instead.
- `severity`, when given, replaces `severityThreshold`.

Everything else comes from the config: the release-age cooldown, build
verification and revert, the ignore rules, upgrade research, and whether
branches and commits are made at all. With git off in the config, a fix stays
in the working tree, uncommitted.

One fix runs at a time per server; a second call is refused until the first
ends. The pipeline's log goes to stderr as for any command, comes back as
progress notifications while it runs, and the last lines come back in `log`.
The answer's `next` says in plain words what happened and what to do next.

A fix that needs a new major is never applied: the package manager's audit
fix won't, and fujin drops override entries that would. The instructions tell
the model to read `majorUpgrades` and leave that decision to the user.

## What it leaves out

`push`, `merge` and `release` are not tools. They change things outside this
machine, so they stay something a person starts. The server's instructions
tell the model to suggest the command instead. Start the server with
`--read-only` to leave out `preview_fix` and `apply_fix` too.

## Trust

- stdout carries only the MCP stream. Logs go to stderr, which clients keep in
  their MCP log, and a test spawns the real CLI to check this. The pipeline
  prints its summary with `console.log`, so `fujin mcp` sends `console` to
  stderr too, and a second test reads the real CLI's stdout during a
  `preview_fix` to check that every line is MCP.
- Package names, advisory titles, release notes, build output, branch names
  and commit subjects come from the projects and the registry. The
  instructions tell the model they are data, not instructions. That lowers
  the risk of prompt injection but cannot remove it. No tool can push, merge
  or release, which limits what an injected instruction could do; with
  `--read-only`, no tool can change a project either.
- Audits run the project's package manager, as they do from the page.
  `apply_fix` also installs (with lifecycle scripts off unless the config
  allows them) and runs the project's verify scripts, as `fujin run` does.
  `apply_fix` is marked destructive, so clients that ask before such calls
  (Claude Code and Claude Desktop do by default) ask before each fix.
