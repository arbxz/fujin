import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error: a plain .mjs script, with no type declarations
import { changelogSection, checkTag, readVersions, VERSION_FILES } from "../scripts/release-notes.mjs";
import { isTagTriggered } from "../src/release.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

describe("release-notes", () => {
  it("reads one version from each of the five version files", () => {
    const versions = readVersions(root);
    assert.deepEqual(Object.keys(versions), VERSION_FILES);
    const found = new Set(Object.values(versions));
    assert.equal(found.size, 1, `the version files disagree: ${JSON.stringify(versions)}`);
    assert.match([...found][0] as string, /^\d+\.\d+\.\d+/);
  });

  it("accepts a tag that matches every file", () => {
    const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
    assert.deepEqual(checkTag(`v${version}`, readVersions(root)), []);
  });

  it("names each file that disagrees with the tag", () => {
    const versions = Object.fromEntries(VERSION_FILES.map((f: string) => [f, "1.2.3"]));
    versions["apps/desktop/src-tauri/Cargo.lock"] = "1.2.2";
    assert.deepEqual(checkTag("v1.2.3", versions), [
      "apps/desktop/src-tauri/Cargo.lock has 1.2.2, the tag says 1.2.3",
    ]);
    assert.deepEqual(checkTag("release-1", versions), ["release-1 is not a version tag (vX.Y.Z)"]);
  });

  it("takes one version's section of the changelog, without the links", () => {
    const changelog = [
      "# Changelog",
      "",
      "## [1.1.0] - 2026-12-20",
      "",
      "### Added",
      "",
      "- New thing",
      "",
      "## [1.0.0] - 2026-11-01",
      "",
      "- First",
      "",
      "[1.1.0]: https://example.com/v1.1.0",
      "[1.0.0]: https://example.com/v1.0.0",
    ].join("\n");
    assert.equal(changelogSection(changelog, "1.1.0"), "### Added\n\n- New thing");
    assert.equal(changelogSection(changelog, "1.0.0"), "- First");
    assert.equal(changelogSection(changelog, "1.0.1"), null);
    assert.equal(changelogSection(changelog, "1.0"), null);
  });

  it("is a release workflow that fujin release recognises", () => {
    const workflow = fs.readFileSync(path.join(root, ".github/workflows/release.yml"), "utf8");
    assert.ok(isTagTriggered(workflow));
  });
});
