import { randomBytes } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type CliLaunch,
  COMMANDS,
  CommandError,
  commandArgs,
  discoveryArgs,
  findCommand,
  runsInApp,
} from "./commands.js";
import { defaultPrefsPath, isTheme, readPrefs, writePrefs } from "./prefs.js";
import { defaultPresenceDir, readAssistants } from "./presence.js";
import type { FujinConfig, ProjectInfo } from "./types.js";
import { Workspace, WorkspaceError, type Collectors } from "./workspace.js";

export { defaultCachePath, type Collectors } from "./workspace.js";

/**
 * The local server behind `fujin ui`. It listens on loopback only and
 * every API call must carry the token printed into the page, so another
 * site open in the same browser cannot read the status or trigger audits.
 * One thing it serves changes a project: a pull, which only fast-forwards the
 * branch a repository is on (pull.ts). The commands in commands.ts run only
 * where they are read-only (scan, or a dry run).
 * Besides its cache it writes the folders the user chose to monitor and the
 * page's preferences.
 */

/** The page's own files, shipped beside dist/ and src/ */
export const UI_DIR = fileURLToPath(new URL("../ui/", import.meta.url));

const STATIC: Record<string, string> = {
  "/": "index.html",
  "/app.js": "app.js",
  "/window-chrome.js": "window-chrome.js",
  "/styles.css": "styles.css",
  "/fujin.png": "fujin.png",
  "/fujin-128.png": "fujin-128.png",
  // Self-hosted, so the page needs no network: Familjen Grotesk and Geist Mono (OFL)
  "/fonts/familjen-grotesk.woff2": "fonts/familjen-grotesk.woff2",
  "/fonts/geist-mono.woff2": "fonts/geist-mono.woff2",
};

/**
 * What /styles.css is made of, in order: the styles shared with the other
 * products (copied from arbxz/shadowscript-theme), then fujin's own, which win.
 * Sent as one file without its comments, because both delay the first paint.
 */
const STYLES = ["sheet/tokens.css", "sheet/parts.css", "styles.css"];

const readText = (file: string) => fs.readFile(path.join(UI_DIR, file), "utf-8");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

/** How an MCP client starts `fujin mcp` with the same projects as this page */
export interface McpLaunch {
  command: string;
  args: string[];
}

export interface UiServerOptions {
  projects: ProjectInfo[];
  config: FujinConfig;
  port?: number;
  /** Where audit and CI results are kept between runs; null keeps them in memory */
  cachePath?: string | null;
  /** Folders added from the page; null keeps them in memory */
  monitoredPath?: string | null;
  /** The page's theme; null keeps it in memory */
  prefsPath?: string | null;
  /** Where running `fujin mcp` processes say what they are doing; null for none */
  presenceDir?: string | null;
  /** Shown in the Assistant panel; left out, the panel says how to find it */
  mcp?: McpLaunch;
  /** How the Commands panel starts this CLI; left out, nothing runs from the page */
  cli?: CliLaunch;
  /** Fixed for tests; random otherwise */
  token?: string;
  /** Replaces the real collectors in tests */
  collect?: Partial<Collectors>;
}

/** Largest JSON body the API accepts; a folder path is all it ever needs. */
const MAX_BODY = 16 * 1024;

export interface UiServer {
  url: string;
  port: number;
  token: string;
  close: () => Promise<void>;
}

/** Host headers the server answers to; anything else may be DNS rebinding. */
export function allowedHost(host: string | undefined, port: number): boolean {
  if (!host) return false;
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`].includes(
    host.toLowerCase(),
  );
}

export async function startUiServer(opts: UiServerOptions): Promise<UiServer> {
  const token = opts.token ?? randomBytes(24).toString("hex");
  const prefsPath = opts.prefsPath === undefined ? defaultPrefsPath() : opts.prefsPath;
  const presenceDir = opts.presenceDir === undefined ? defaultPresenceDir() : opts.presenceDir;
  const ws = await Workspace.open(opts);
  let prefs = await readPrefs(prefsPath);

  const template = (await fs.readFile(path.join(UI_DIR, "index.html"), "utf-8"))
    .replace("%%TOKEN%%", token);
  // The theme goes into the markup, so the first paint is already right.
  const page = () =>
    prefs.theme === "system"
      ? template
      : template.replace('<html lang="en">', `<html lang="en" data-theme="${prefs.theme}">`);

  let port = opts.port ?? 0;
  // One command at a time: two dry runs over the same repositories would
  // only interleave their output.
  let running: ChildProcess | null = null;

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (err instanceof WorkspaceError) return send(res, err.status, { error: err.message });
      send(res, 500, { error: err instanceof Error ? err.message : String(err) });
    });
  });

  async function handle(req: http.IncomingMessage, res: http.ServerResponse) {
    if (!allowedHost(req.headers.host, port)) {
      return send(res, 421, { error: "Unexpected Host header" });
    }
    const url = new URL(req.url ?? "/", "http://localhost");

    if (!url.pathname.startsWith("/api/")) {
      const file = STATIC[url.pathname];
      if (!file || req.method !== "GET") return send(res, 404, { error: "Not found" });
      const body =
        file === "index.html"
          ? page()
          : /\.(png|woff2)$/.test(file)
            ? await fs.readFile(path.join(UI_DIR, file))
            : file === "styles.css"
              ? (await Promise.all(STYLES.map(readText))).join("\n").replace(/\/\*[\s\S]*?\*\//g, "")
              : await readText(file);
      res.writeHead(200, {
        "content-type": TYPES[path.extname(file)],
        "content-length": Buffer.byteLength(body),
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "content-security-policy":
          "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      });
      return res.end(body);
    }

    if (req.headers["x-fujin-token"] !== token) {
      return send(res, 403, { error: "Missing or wrong token" });
    }

    if (req.method === "GET" && url.pathname === "/api/state") {
      const projects = await ws.list();
      return send(res, 200, {
        generatedAt: new Date().toISOString(),
        home: os.homedir(),
        monitored: ws.monitored,
        theme: prefs.theme,
        introSeen: prefs.introSeen === true,
        mcp: opts.mcp ?? null,
        cli: opts.cli
          ? { command: opts.cli.command, args: opts.cli.args, discovery: discoveryArgs(opts.cli, ws.monitored) }
          : null,
        commands: COMMANDS,
        projects,
      });
    }

    // Polled every couple of seconds, so it stays apart from the heavier state.
    if (req.method === "GET" && url.pathname === "/api/assistants") {
      return send(res, 200, await readAssistants(presenceDir));
    }

    if (req.method === "POST" && url.pathname === "/api/prefs") {
      const body = await readJson(req);
      const theme = body?.theme;
      const intro = body?.introSeen;
      if (
        !body ||
        (theme === undefined && intro === undefined) ||
        (theme !== undefined && !isTheme(theme)) ||
        (intro !== undefined && intro !== true)
      ) {
        return send(res, 400, {
          error: 'Send { "theme": "system" | "light" | "dark" } or { "introSeen": true }.',
        });
      }
      prefs = {
        ...prefs,
        ...(isTheme(theme) ? { theme } : {}),
        ...(intro === true ? { introSeen: true as const } : {}),
      };
      await writePrefs(prefsPath, prefs);
      return send(res, 200, prefs);
    }

    if (req.method === "POST" && url.pathname === "/api/monitored") {
      const body = await readJson(req);
      if (typeof body?.path !== "string") return send(res, 400, { error: "Send { \"path\": \"…\" }." });
      return send(res, 200, await ws.addFolder(body.path));
    }

    if (req.method === "POST" && url.pathname === "/api/monitored/remove") {
      const body = await readJson(req);
      if (typeof body?.path !== "string") return send(res, 400, { error: "Send { \"path\": \"…\" }." });
      return send(res, 200, await ws.removeFolder(body.path));
    }

    if (req.method === "POST" && url.pathname === "/api/commands/run") {
      return runCommand(req, res);
    }

    const m = /^\/api\/projects\/([A-Za-z0-9_-]+)\/(refresh|audit|pull)$/.exec(url.pathname);
    if (req.method === "POST" && m) {
      if (!ws.has(m[1])) return send(res, 404, { error: "Unknown project" });
      if (m[2] === "pull") return send(res, 200, await ws.pull(m[1], { presenceDir }));
      return send(res, 200, m[2] === "refresh" ? await ws.refresh(m[1]) : await ws.audit(m[1]));
    }

    return send(res, 404, { error: "Not found" });
  }

  /**
   * Runs one read-only command and streams it back as JSON lines:
   * { type: "start", args }, then { type: "output", text } as it prints,
   * then { type: "exit", code, signal }. Closing the request stops it.
   */
  async function runCommand(req: http.IncomingMessage, res: http.ServerResponse) {
    const body = await readJson(req);
    if (!opts.cli) {
      return send(res, 503, { error: "This dashboard was started without its command line." });
    }
    const values = body?.values ?? {};
    if (!body || !findCommand(body.command) || typeof values !== "object" || Array.isArray(values)) {
      return send(res, 400, { error: 'Send { "command": "scan", "values": { … } }.' });
    }
    let args: string[];
    try {
      args = commandArgs(body.command, values as Record<string, unknown>);
      const allowed = runsInApp(body.command, values as Record<string, unknown>);
      if (!allowed.ok) return send(res, 403, { error: allowed.reason });
    } catch (err) {
      if (err instanceof CommandError) return send(res, 400, { error: err.message });
      throw err;
    }
    if (running) return send(res, 409, { error: "A command is already running." });

    const full = [...args, ...discoveryArgs(opts.cli, ws.monitored)];
    const child = spawn(opts.cli.command, [...opts.cli.args, ...full], {
      // No stdin: every prompt in the CLI checks for a terminal and skips.
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      windowsHide: true,
    });
    running = child;
    res.writeHead(200, {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    const write = (line: object) => {
      if (!res.writableEnded) res.write(JSON.stringify(line) + "\n");
    };
    write({ type: "start", args: full });
    const out = (chunk: Buffer) => write({ type: "output", text: chunk.toString("utf-8") });
    child.stdout?.on("data", out);
    child.stderr?.on("data", out);
    child.on("error", (err) => {
      write({ type: "output", text: `Could not start: ${err.message}\n` });
    });
    child.on("close", (code, signal) => {
      if (running === child) running = null;
      write({ type: "exit", code, signal });
      res.end();
    });
    // The page went away or pressed Stop.
    res.on("close", () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
    });
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (address && typeof address === "object") port = address.port;

  return {
    url: `http://127.0.0.1:${port}/`,
    port,
    token,
    close: () =>
      new Promise<void>((resolve) => {
        running?.kill();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

function send(res: http.ServerResponse, code: number, body: unknown): void {
  if (res.headersSent) return void res.end();
  res.writeHead(code, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown> | null> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk as Buffer);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
    return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
