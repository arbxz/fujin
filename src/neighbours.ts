import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The user's other apps, gnom and Kodo. fujin never calls them and works the
 * same without them. All it does is look for the files they leave when they
 * run, and tell the assistant, which may be connected to them as well, how
 * they fit together. Each app does this for itself: nothing is shared.
 */

export type Neighbour = "gnom" | "kodo";

/** The apps that have run on this computer. Only checks that a file exists; reads nothing. */
export function findNeighbours(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): Neighbour[] {
  const support =
    platform === "win32"
      ? env.APPDATA || path.join(home, "AppData", "Roaming")
      : platform === "darwin"
        ? path.join(home, "Library", "Application Support")
        : env.XDG_DATA_HOME || path.join(home, ".local", "share");
  const gnom = path.join(support, "com.arbxz.gnom");
  const kodo = env.KODO_DATA_DIR || path.join(support, platform === "win32" || platform === "darwin" ? "Kodo" : "kodo");
  const found: Neighbour[] = [];
  if (["scan-settings.json", "last-scan.json"].some((f) => fs.existsSync(path.join(gnom, f)))) found.push("gnom");
  if (fs.existsSync(path.join(kodo, "kodo.db"))) found.push("kodo");
  return found;
}

const HINTS: Record<Neighbour, string> = {
  kodo: `- Kodo, the user's project tracker (connect it from Kodo's Settings). When an advisory needs a new major, or a fix was held, reverted or skipped, put it on a Kodo ticket: project_for_folder with the project's path, then create_ticket with the advisory's URL as source_ref, so a second run finds the same ticket. After apply_fix, add the fix branch to the ticket as a note. If Kodo doesn't track the folder, offer to add it.`,
  gnom: `- gnom, which measures the disk space dev work leaves behind (connect it from gnom's Settings). When an install or build fails for lack of space, or the user asks what fills the disk, use list_junk. It can't delete: the user does that in gnom's window.`,
};

/** What to add to the server's instructions; empty when neither app is here */
export function neighbourHints(apps: Neighbour[]): string {
  if (!apps.length) return "";
  return [
    "The user also has these on this computer, each with its own MCP connection:",
    "",
    ...apps.map((a) => HINTS[a]),
    "",
    "If you don't have an app's tools, carry on without it. Where it would have helped, say once that it can be connected, and don't look for its files or data yourself.",
  ].join("\n");
}
