#!/usr/bin/env node
// Checks that a release tag matches the version in all five version files,
// then prints that version's section of CHANGELOG.md for the release notes.
// The release workflow (.github/workflows/release.yml) runs it on the tag.
//
// Usage: node scripts/release-notes.mjs --tag v2.1.0 [--root .]
//
// A release cut by `fujin release` bumps the version files but not the
// changelog, so a version with no section prints a one-line note instead of
// failing; the workflow then adds GitHub's generated notes below it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The files that carry the app's version (CLAUDE.md, "Practices"). */
export const VERSION_FILES = [
  "package.json",
  "apps/desktop/package.json",
  "apps/desktop/src-tauri/tauri.conf.json",
  "apps/desktop/src-tauri/Cargo.toml",
  "apps/desktop/src-tauri/Cargo.lock",
];

/** The version each file carries, or null when it can't be found. */
export function readVersions(root) {
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const json = (file) => JSON.parse(read(file)).version ?? null;
  // The [package] table: from its header to the next table header.
  const pkg = read("apps/desktop/src-tauri/Cargo.toml").split(/^\[package\]\s*$/m)[1]?.split(/^\[/m)[0] ?? "";
  const toml = /^version\s*=\s*"([^"]+)"/m.exec(pkg);
  const crate = /^name\s*=\s*"([^"]+)"/m.exec(pkg)?.[1];
  const lock = crate
    ? new RegExp(`^name = "${crate}"\\r?\\nversion = "([^"]+)"`, "m").exec(
        read("apps/desktop/src-tauri/Cargo.lock"),
      )
    : null;
  return {
    "package.json": json("package.json"),
    "apps/desktop/package.json": json("apps/desktop/package.json"),
    "apps/desktop/src-tauri/tauri.conf.json": json("apps/desktop/src-tauri/tauri.conf.json"),
    "apps/desktop/src-tauri/Cargo.toml": toml?.[1] ?? null,
    "apps/desktop/src-tauri/Cargo.lock": lock?.[1] ?? null,
  };
}

/** Problems that should stop a release of `tag`, empty when there are none. */
export function checkTag(tag, versions) {
  const want = tag.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(want)) {
    return [`${tag} is not a version tag (vX.Y.Z)`];
  }
  return Object.entries(versions)
    .filter(([, v]) => v !== want)
    .map(([file, v]) => `${file} has ${v ?? "no version"}, the tag says ${want}`);
}

/** The body of `## [version]` in a Keep a Changelog file, or null. */
export function changelogSection(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const head = new RegExp(`^## \\[?v?${escaped}\\]?(\\s|$)`);
  const start = lines.findIndex((l) => head.test(l));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = lines.length;
  // Drop the link definitions at the foot of the file.
  const body = lines.slice(start + 1, end).filter((l) => !/^\[[^\]]+\]:\s/.test(l));
  const text = body.join("\n").trim();
  return text || null;
}

function main(argv) {
  const opt = (name, fallback) => {
    const i = argv.indexOf(`--${name}`);
    return i === -1 ? fallback : argv[i + 1];
  };
  const tag = opt("tag", process.env.GITHUB_REF_NAME);
  const root = path.resolve(opt("root", "."));
  if (!tag) {
    console.error("release-notes: pass --tag vX.Y.Z");
    return 1;
  }
  const problems = checkTag(tag, readVersions(root));
  if (problems.length) {
    for (const p of problems) console.error(`release-notes: ${p}`);
    return 1;
  }
  const version = tag.replace(/^v/, "");
  const file = path.join(root, "CHANGELOG.md");
  const section = fs.existsSync(file)
    ? changelogSection(fs.readFileSync(file, "utf8"), version)
    : null;
  if (section) console.log(section);
  else {
    console.error(`release-notes: CHANGELOG.md has no section for ${version}`);
    console.log(`fujin ${version}. CHANGELOG.md has no entry for this version.`);
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
