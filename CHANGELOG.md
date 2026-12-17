# Changelog

All notable changes to fujin are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and fujin uses
[semantic versioning](https://semver.org/). The release workflow publishes the
section for a version as that release's notes.

## [Unreleased]

### Changed

- Discovery, git status, CI lookup, audits, ignore rules, the workspace cache
  and the shared types now come from the npm package `@arbxz/repo-core`
  instead of copies in `src/`. Kodo uses the same package, so fixes there
  reach both. Behaviour is unchanged: the moved code is fujin 2.1.1's, and its
  tests moved with it. See "Shared code" in the README.

## [2.1.1] - Unreleased

The first release of fujin; 2.0.0 and 2.1.0 were never published. It is
depstorm 1.4.1 under a new name, plus the changes below.
[Upgrading from depstorm](https://github.com/arbxz/fujin#upgrading-from-depstorm)
covers what carries over.

### Added

- `fujin mcp` gains `preview_fix` and `apply_fix`, so an assistant can run a
  dry run, then a fix, through fujin on one project. `apply_fix` works on an
  `audit-fix/<date>` branch, checks the build, commits and switches back. It
  never pushes, merges, releases or stashes, and it skips a project with
  uncommitted work. `fujin mcp --read-only` turns both tools off.
  ([docs/mcp.md](https://github.com/arbxz/fujin/blob/main/docs/mcp.md#fixing-through-the-assistant))
- Releases. Pushing a `vX.Y.Z` tag builds the desktop app for macOS (Apple
  silicon and Intel), Windows and Linux, packs the CLI, and publishes both on
  GitHub Releases with this changelog's section as the notes.

### Changed

- The command, the desktop app (`com.arbxz.fujin`), the config file
  (`.fujin.json`) and the data folders (`~/.config/fujin`, `~/.cache/fujin`)
  are named fujin.

### Fixed

- `fujin mcp` sends console output to stderr, so a summary printed during a
  run no longer breaks the MCP stream on stdout.

### Kept from depstorm

- `.depstorm.json` and `.depstormrc*` are still read when a folder has no
  fujin config, with a hint to rename them.
- Watched folders, the dashboard theme and cached audits are copied from
  depstorm's folders on the first run. The desktop app copies its
  `settings.json` from `com.arbxz.depstorm`. The old files are left in place.
- `*.depstorm-backup` files from an interrupted run still count as fujin's.

[2.1.1]: https://github.com/arbxz/fujin/releases/tag/v2.1.1
