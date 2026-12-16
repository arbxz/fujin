# Using the fujin command line

The dashboard and the assistant only read. Everything that changes a project
(fixing, committing, pushing, merging, releasing) runs from the command line,
so a person always starts it. This guide walks through a normal round. The
README's [Commands](../README.md#commands) section lists every option.

## Starting it

From a clone of this repository, after `pnpm install` and `pnpm run build`:

```bash
node dist/index.js --help
```

The desktop app carries its own copy of the CLI. Open **Help**, then
**Command line**: it shows the full path and a ready-made alias, so you can
type `fujin` in a terminal:

```bash
alias fujin='/path/to/node /path/to/fujin/cli/index.mjs'
```

On Windows the same tab gives a PowerShell function for your `$PROFILE`
instead.

Every command takes the same discovery options as the dashboard:

| Option | Does |
|---|---|
| `--root <paths...>` | Folders to look for projects in, a few levels down |
| `--project <paths...>` | Exact project folders |
| `--config <path>` | A config file, otherwise `.fujin.json` or `.fujinrc` is searched for from the current folder up |
| `--depth <n>` | How far below each root to look |

## A normal round

**1. See what it finds.**

```bash
fujin scan --root ~/projects
```

This lists each project with its package manager and repository. Nothing runs
in the projects.

**2. Try it without changing anything.**

```bash
fujin run --root ~/projects --dry-run
```

It audits every project and says what a fix would do: which advisories, which
`audit fix` it would run, which fixes need a new major. No files, branches or
dependencies change. Start here whenever you're unsure.

**3. Fix.**

```bash
fujin run --root ~/projects
```

In each repository with something to fix, fujin:

1. pulls the current branch (fast-forward only),
2. makes a fix branch, `audit-fix/<date>`,
3. runs the package manager's fix, then installs and builds to check it,
4. commits if the build still passes, and reverts if it doesn't.

Nothing is pushed unless you ask. A repository with uncommitted work is asked
about first (or skipped when there's no terminal to ask in), so your work in
progress is never swept into a fix commit.

**4. Send the fixes on.** Look at the fix branches, then:

```bash
fujin push  --root ~/projects --fix-branch audit-fix/2026-12-14
fujin merge --root ~/projects --fix-branch audit-fix/2026-12-14 --branch main --push
```

Both list the repositories and ask before doing anything. `merge` stays local
unless you add `--push`.

**5. Release.** Where `main` now has fixes that were never released:

```bash
fujin release --root ~/projects --dry-run
fujin release --root ~/projects
```

The dry run lists each version bump and tag. The real one asks first, then
bumps every version file, commits, tags and pushes, which starts the
repository's own release workflow if it has one.

## Building a line in the app

**Commands** in the dashboard's title bar builds any of these lines with its
options and this window's folders already filled in. `scan`, `run --dry-run`
and `release --dry-run` run right there, with their output in the panel and a
Stop button. Lines that can commit, push, merge or release are copied into a
terminal instead.

## Recipes

Fail a CI job when a high or critical advisory is left, without touching git:

```bash
fujin run --project . --no-git --fail-on high
```

One project, audit only:

```bash
fujin run --project ~/projects/my-app --no-fix
```

Every Monday at 9:

```bash
fujin schedule --root ~/projects --cron "0 9 * * 1" --timezone Europe/Paris
```

A config file for the options you always use:

```bash
fujin init
```

## Exit codes

| Code | Means |
|---|---|
| `0` | Done, nothing over the threshold |
| `1` | Something failed: an audit, a fix, a revert, or putting stashed work back |
| `2` | `--fail-on` or `--fail-on-quality` was crossed |
