import fs from "node:fs/promises";
import path from "node:path";
import { defaultMonitoredPath } from "./monitored.js";
import { defaultPrefsPath } from "./prefs.js";
import { defaultCachePath } from "./workspace.js";

/**
 * fujin was called depstorm until 2.0.0. Its data folders were named after
 * it: ~/.config/depstorm for the watched folders and the dashboard's
 * preferences, ~/.cache/depstorm for the results cache (or their Windows
 * equivalents). The first run under the new name copies each file across,
 * so nothing the user set up is lost. The old files stay where they were.
 */

export const LEGACY_NAME = "depstorm";

/** The same file in the folder depstorm used: .../fujin/x.json -> .../depstorm/x.json */
export function legacyPath(file: string): string {
  return path.join(path.dirname(path.dirname(file)), LEGACY_NAME, path.basename(file));
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copies each old file to its new place when the new one does not exist yet.
 * Returns the files it copied. A failure leaves that file to be set up again,
 * and never stops the run.
 */
export async function adoptLegacyFiles(files: readonly string[]): Promise<string[]> {
  const copied: string[] = [];
  for (const file of files) {
    const old = legacyPath(file);
    if ((await exists(file)) || !(await exists(old))) continue;
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.copyFile(old, file, fs.constants.COPYFILE_EXCL);
      copied.push(file);
    } catch {
      /* unreadable or raced by another process: start without it */
    }
  }
  return copied;
}

/** The data files fujin keeps for the user, at their default places */
export function dataFiles(): string[] {
  return [defaultMonitoredPath(), defaultPrefsPath(), defaultCachePath()];
}
