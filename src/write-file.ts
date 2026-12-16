import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

/**
 * Write a file owner-only, all at once. The dashboard and `fujin mcp`
 * read each other's files, so a reader must never see half a write, and two
 * writes in one process must not share a temporary name.
 */
export async function writeFileAtomic(file: string, data: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await fs.writeFile(tmp, data, { mode: 0o600 });
    await renameRetrying(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true });
    throw err;
  }
}

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"]);

/**
 * fujin, 2026-12-14: on Windows, renaming onto a file that another save
 * is replacing or reading fails with EPERM for a moment ("survives two saves
 * at once" failed 13 runs in 15). Retry briefly, as graceful-fs does.
 */
async function renameRetrying(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (process.platform !== "win32" || !code || !BUSY.has(code) || attempt >= 10) throw err;
      await new Promise((r) => setTimeout(r, 10 * (attempt + 1)));
    }
  }
}
