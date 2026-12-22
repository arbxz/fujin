import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { defaultCachePath } from "./workspace.js";
import { writeFileAtomic } from "./write-file.js";

/**
 * How `fujin ui` knows an assistant is connected. Each `fujin mcp` process
 * keeps one small file saying which client started it, what it is doing and
 * what it did; the dashboard reads the folder. One file per process, so no two
 * writers ever share one.
 *
 * A file alone is not proof of life: a killed process leaves its own behind.
 * So a reader also wants a recent heartbeat and a pid that still exists.
 */

export const HEARTBEAT_MS = 10_000;
const STALE_MS = 45_000;
/** A closed session's activity stays readable this long, then its file goes. */
const KEEP_MS = 60 * 60_000;
const RECENT_LIMIT = 20;
const TEXT_LIMIT = 200;

/** One tool call */
export interface AssistantEvent {
  id: string;
  tool: string;
  project?: { id: string; name: string };
  startedAt: string;
  /** For a call that covers many projects */
  done?: number;
  total?: number;
  endedAt?: string;
  ok?: boolean;
  /** What came of it, in a few words */
  detail?: string;
}

interface PresenceFile {
  id: string;
  pid: number;
  client: string;
  connectedAt: string;
  seenAt: string;
  closedAt?: string;
  current: AssistantEvent[];
  recent: AssistantEvent[];
}

export interface Assistants {
  connected: { id: string; client: string; connectedAt: string; current: AssistantEvent[] }[];
  /** Finished calls, newest first, from these and recently closed sessions */
  recent: (AssistantEvent & { client: string })[];
}

export function defaultPresenceDir(): string {
  return path.join(path.dirname(defaultCachePath()), "assistants");
}

const KNOWN_CLIENTS: Record<string, string> = {
  "claude-code": "Claude Code",
  // What Claude Desktop calls itself in the handshake
  "claude-ai": "Claude Desktop",
};

function clip(text: string, limit = TEXT_LIMIT): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

/** The client's name for a person, from the MCP handshake */
export function clientName(info: { name?: string; title?: string } | undefined): string {
  const name = info?.name?.trim() ?? "";
  return clip(KNOWN_CLIENTS[name] ?? (info?.title?.trim() || name || "An assistant"), 40);
}

/** What `begin` hands back, to report on one call */
export interface Job {
  project(p: { id: string; name: string }): void;
  progress(done: number, total: number): void;
  end(ok: boolean, detail?: string): void;
}

/** The writing side, held by one `fujin mcp` process */
export class Presence {
  private file: PresenceFile | null = null;
  private timer: NodeJS.Timeout | null = null;
  private writing: Promise<void> | null = null;
  private again = false;

  constructor(private readonly dir: string) {}

  /** Call once the client has said who it is. Later calls do nothing. */
  open(info: { name?: string; title?: string } | undefined): void {
    if (this.file) return;
    const now = new Date().toISOString();
    this.file = {
      id: randomBytes(6).toString("hex"),
      pid: process.pid,
      client: clientName(info),
      connectedAt: now,
      seenAt: now,
      current: [],
      recent: [],
    };
    this.timer = setInterval(() => void this.save(), HEARTBEAT_MS);
    this.timer.unref();
    void this.save();
  }

  begin(tool: string): Job {
    const event: AssistantEvent = {
      id: randomBytes(6).toString("hex"),
      tool: clip(tool, 40),
      startedAt: new Date().toISOString(),
    };
    this.file?.current.push(event);
    void this.save();
    return {
      project: (p) => {
        event.project = { id: p.id, name: p.name };
        void this.save();
      },
      progress: (done, total) => {
        event.done = done;
        event.total = total;
        void this.save();
      },
      end: (ok, detail) => {
        if (!this.file || event.endedAt) return;
        event.endedAt = new Date().toISOString();
        event.ok = ok;
        if (detail) event.detail = clip(detail);
        this.file.current = this.file.current.filter((e) => e !== event);
        this.file.recent = [event, ...this.file.recent].slice(0, RECENT_LIMIT);
        void this.save();
      },
    };
  }

  /** Say goodbye. The file stays a while, so what was done can still be read. */
  async close(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (!this.file || this.file.closedAt) return;
    this.file.closedAt = new Date().toISOString();
    this.file.current = [];
    await this.save();
  }

  /**
   * Write the file, folding calls made during a write into one more. This is
   * only for show, so a full disk or a read-only folder must never fail the
   * tool call it reports on.
   */
  private save(): Promise<void> {
    if (!this.file) return Promise.resolve();
    if (this.writing) {
      this.again = true;
      return this.writing;
    }
    this.writing = (async () => {
      do {
        this.again = false;
        const file = this.file;
        if (!file) return;
        file.seenAt = new Date().toISOString();
        await writeFileAtomic(path.join(this.dir, `${file.id}.json`), JSON.stringify(file)).catch(() => {});
      } while (this.again);
    })().finally(() => {
      this.writing = null;
    });
    return this.writing;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // It exists but belongs to someone else.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

function parse(raw: string): PresenceFile | null {
  try {
    const f = JSON.parse(raw) as Partial<PresenceFile> | null;
    if (
      !f ||
      typeof f.id !== "string" ||
      typeof f.client !== "string" ||
      !Number.isInteger(f.pid) ||
      (f.pid as number) <= 0 ||
      Number.isNaN(Date.parse(f.seenAt ?? "")) ||
      !Array.isArray(f.current) ||
      !Array.isArray(f.recent)
    ) {
      return null;
    }
    return f as PresenceFile;
  } catch {
    return null;
  }
}

/** Who is connected now, and what was done lately. Clears out old files. */
export async function readAssistants(dir: string | null, now = Date.now()): Promise<Assistants> {
  const out: Assistants = { connected: [], recent: [] };
  if (!dir) return out;
  const names = (await fs.readdir(dir).catch(() => [])).filter((n) => n.endsWith(".json"));
  for (const name of names) {
    const file = path.join(dir, name);
    const f = parse(await fs.readFile(file, "utf-8").catch(() => ""));
    if (!f) continue;
    const age = now - Date.parse(f.seenAt);
    const connected = !f.closedAt && age < STALE_MS && alive(f.pid);
    if (connected) {
      out.connected.push({ id: f.id, client: f.client, connectedAt: f.connectedAt, current: f.current });
    } else if (age > KEEP_MS) {
      await fs.rm(file, { force: true }).catch(() => {});
      continue;
    }
    out.recent.push(...f.recent.map((e) => ({ ...e, client: f.client })));
  }
  out.connected.sort((a, b) => a.connectedAt.localeCompare(b.connectedAt));
  out.recent.sort((a, b) => (b.endedAt ?? "").localeCompare(a.endedAt ?? ""));
  out.recent.splice(RECENT_LIMIT);
  return out;
}

/** The assistant fixing a project inside `gitRoot` now, if there is one */
export async function fixingIn(dir: string | null, gitRoot: string): Promise<string | null> {
  const root = path.resolve(gitRoot);
  for (const a of (await readAssistants(dir)).connected) {
    for (const e of a.current) {
      if (e.tool !== "apply_fix" || !e.project) continue;
      // A project's id is its path (projectId in status.ts).
      const at = Buffer.from(e.project.id, "base64url").toString();
      if (at === root || at.startsWith(root + path.sep)) return a.client;
    }
  }
  return null;
}
