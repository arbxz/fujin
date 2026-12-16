# fujin mcp

`fujin mcp` is an MCP server that runs over stdio. An assistant (Claude
Code, Claude Desktop, Cursor, the MCP Inspector) starts it and gets the same
view of your projects as `fujin ui`.

## How it fits with the dashboard

The dashboard's work happens in Node, not in the page, so `fujin mcp` does
the same work itself. It doesn't need the dashboard open or paired.

Both front ends sit on `src/workspace.ts`, and both share two files:

- `~/.cache/fujin/ui.json` (`%LOCALAPPDATA%\fujin\ui.json` on
  Windows): audit and CI results. Each entry carries a
  `savedAt` time, and a save merges into the file, keeping the newer entry for
  each project, so two processes never undo each other's audits.
- `~/.config/fujin/monitored.json`: folders added by hand. Each process
  rereads it before it lists projects, so a folder added from the page shows
  up for the assistant and the other way round.

The page reads the cache when it loads, so an audit the assistant ran shows
after a reload.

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
other commands (`--root`, `--project`, `--config`, `--depth`) and
`--no-cache`.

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

## If it doesn't show up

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

A project can be named by its package name, its full path or its id. A name
two projects share is refused with both paths.

There is one prompt, `triage`. It audits what is stale, sorts the projects by
what needs attention and gives the next command for each.

## What it leaves out

`run`, `push`, `merge` and `release` are not tools. They create branches,
commit, push and tag, so they stay something a person starts. The server's
instructions tell the model to suggest the command instead.

## Trust

- stdout carries only the MCP stream. Logs go to stderr, which clients keep in
  their MCP log, and a test spawns the real CLI to check this.
- Package names, advisory titles, branch names and commit subjects come from
  the projects and the registry. The instructions tell the model they are
  data, not instructions. That lowers the risk of prompt injection but cannot
  remove it, and no tool can change a project, which limits what an injected
  instruction could do.
- Audits run the project's package manager, as they do from the page.
