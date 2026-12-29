# Changelog

All notable changes to fujin are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and fujin uses
[semantic versioning](https://semver.org/). The release workflow publishes the
section for a version as that release's notes.

## [2.7.2] - 2026-12-29

### Fixed

- The dashboard draws as fast as it did before 2.7.1: its styles arrive in one
  file again.

## [2.7.1] - 2026-12-29

Versions 2.6.2 and 2.7.0 were not published on their own. This release includes
everything in them: the Other apps tab in Help, and advice to assistants on
using fujin with gnom and Kodo.

### Changed

- The dashboard takes its colours, type and controls from the styles shared
  with the other Shadowscript apps. It looks the same as before.

## [2.7.0] - 2026-12-29

### Added

- When gnom or Kodo is on the same computer, `fujin mcp` tells the assistant
  how to use them together, such as putting an advisory that needs a new major
  on a Kodo ticket. fujin works the same without them.

## [2.6.2] - 2026-12-29

### Added

- Help has an Other apps tab that points to gnom, which frees disk space, and
  Kodo, which tracks projects.

## [2.6.1] - 2026-12-25

### Changed

- Pushes and CI now check for heavy images, videos and other binaries. Nothing
  changes in the app or the command line.

## [2.6.0] - 2026-12-22

Versions 2.4.3 and 2.5.0 were tagged but never published, because their Mac
builds were cancelled. This release includes everything in them.

### Added

- Pull all: one button brings every project's current branch up to date with
  its remote, and a project with something to pull has its own button too.
  fujin only fast-forwards. A project with uncommitted changes, commits on both sides, no
  upstream branch or a fix in progress is left alone, and the results say why.
  `fujin pull` does the same from a terminal, and `fujin pull --dry-run` shows
  what it would do.
- The title bar shows when an assistant is connected through `fujin mcp`: its
  name, and what it is doing while it works. The project it is working on
  carries the same mark, and clicking the name lists its latest calls.
- A card appears when an assistant finishes a fix, naming the branch to review,
  or adds or removes a folder.

### Changed

- Audits an assistant runs appear in the dashboard as they finish, without a
  reload.

### Fixed

- npm projects: when the release cooldown holds a fix, fujin can now fall back
  to an older, settled release of a direct dependency. npm used to refuse the
  temporary override (EOVERRIDE), so the fix stayed on hold.
- Untracked files no longer make fujin skip a project, unless one is a manifest
  or lockfile the fix would write. They stay where they are.

After updating, restart your assistant so it starts the new `fujin mcp`.

## [2.5.0] - 2026-12-22

Never published. Included in 2.6.0.

### Added

- The title bar shows when an assistant is connected through `fujin mcp`: its
  name, and what it is doing while it works. The project it is working on
  carries the same mark, and clicking the name lists its latest calls.
- A card appears when an assistant finishes a fix, naming the branch to review,
  or adds or removes a folder.

### Changed

- Audits an assistant runs appear in the dashboard as they finish, without a
  reload.

After updating, restart your assistant so it starts the new `fujin mcp`.

## [2.4.3] - 2026-12-22

Never published. Included in 2.6.0.

### Fixed

- npm projects: when the release cooldown holds a fix, fujin can now fall back
  to an older, settled release of a direct dependency. npm used to refuse the
  temporary override (EOVERRIDE), so the fix stayed on hold.
- Untracked files no longer make fujin skip a project, unless one is a manifest
  or lockfile the fix would write. They stay where they are.

## [2.4.2] - 2026-12-18

### Changed

- The installers carry fujin's look. On Windows, setup.exe uses fujin's icon
  and shows a header and a side panel with the icon and wordmark, and the MSI
  gets the same panel and a banner. On macOS the disk image window shows an
  arrow from fujin to Applications.

## [2.4.1] - 2026-12-18

### Fixed

- On Windows the window has its minimize, maximize and close buttons
  again, and you can move it by dragging its title bar. The page now draws
  these controls itself; the script the app used to add never ran there.

## [2.4.0] - 2026-12-18

### Added

- The desktop app can update itself. Help > Updates shows the version you
  have, checks for a newer one and installs it, then restarts fujin. When
  "Check when fujin opens" is on (the default), a notice at the top of the
  window tells you when there's a newer version. The app installs an update
  only if it carries fujin's signature.
- Install this version by hand. From here on, newer versions install from
  inside the app.

## [2.3.0] - 2026-12-18

### Added

- In the desktop app, "Add folder" has a Browse button that opens the
  system's folder picker and fills in the path. In a browser you type the
  path, as before. The dashboard can open that one dialog and nothing else:
  it gets the path you chose, not access to your files.

### Fixed

- The desktop window moves again when you drag its title bar, and a double
  click on the bar maximizes it.
- On Windows and Linux the minimize, maximize and close buttons are set up
  again once the page has loaded, in case the first try came too early.

## [2.2.1] - 2026-12-17

### Fixed

- Security: semver is now 7.8.6 (GHSA-rfgr-cjwv-66j6), and the Lighthouse
  tooling moves to `@lhci/cli` 0.17, which no longer pulls in glob 7
  (GHSA-c6wh-w8c3-cv3g).
- Upgrade research now follows a held-back package up to the dependency your
  project actually lists. For glob 7 it used to say "upgrade rimraf", which
  isn't a dependency of the project; it now says "upgrade `@lhci/cli` to
  0.17.0", two levels up, where the fix really is.
- When a fix keeps an override within one major, fujin now flags any older
  major of the same package that stays vulnerable, and researches an upgrade
  for it.
- A fix is no longer reported as raising the Node requirement when the
  project already needed that version. fujin says so in an info line instead.

## [2.2.0] - 2026-12-17

### Changed

- The dashboard and the desktop app have a new look, shared with oriie and
  gnom: warm paper, ink, 1px rules, square corners and one accent, fujin's
  vermilion. Dark mode keeps the same design on warm charcoal.
- Text is set in Familjen Grotesk and Geist Mono. Both ship with fujin and
  load from the local server, so the page still needs no network.
- In the severity bar and the advisory tags, critical is a deep red and high
  is vermilion. Moderate is hatched and low is an empty box, so the bar reads
  without relying on colour alone.

## [2.1.1] - 2026-12-16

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

[2.4.3]: https://github.com/arbxz/fujin/releases/tag/v2.4.3
[2.4.2]: https://github.com/arbxz/fujin/releases/tag/v2.4.2
[2.4.1]: https://github.com/arbxz/fujin/releases/tag/v2.4.1
[2.4.0]: https://github.com/arbxz/fujin/releases/tag/v2.4.0
[2.3.0]: https://github.com/arbxz/fujin/releases/tag/v2.3.0
[2.2.1]: https://github.com/arbxz/fujin/releases/tag/v2.2.1
[2.2.0]: https://github.com/arbxz/fujin/releases/tag/v2.2.0
[2.1.1]: https://github.com/arbxz/fujin/releases/tag/v2.1.1
