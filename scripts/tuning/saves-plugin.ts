import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { promisify } from "node:util";
import type { Plugin } from "vite";

/** Letters, digits, spaces, - and _: nothing that could leave the folder. */
const PLAIN_NAME = /^[a-z0-9][a-z0-9 _-]{0,39}$/i;
/** Windows gives these names to devices, whatever comes after them. */
const DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const MAX_BYTES = 512 * 1024;
const MAX_LISTED = 200;

/** The plan's folder of the main checkout: worktrees lie inside it, so all of them share one. */
function findSavesDir(root: string): string {
  if (process.env.TUNING_DIR) return path.resolve(process.env.TUNING_DIR);
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    const plan = path.join(dir, ".claude", "rebuild-plan");
    if (existsSync(plan)) return path.join(plan, "tuning");
    if (path.dirname(dir) === dir) return path.join(root, ".claude", "rebuild-plan", "tuning");
  }
}

async function readBody(req: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    // Read on to the end without keeping it, so the answer still arrives.
    if (size <= MAX_BYTES) chunks.push(chunk as Buffer);
  }
  return size <= MAX_BYTES ? Buffer.concat(chunks).toString("utf8") : null;
}

/**
 * Dev-only backend of the tuning menu (src/game/tuning). Not part of the build.
 *
 *   GET  /__tuning          { files: [{ name, save }] }, newest first
 *   POST /__tuning/<name>   writes <name>.json (readable JSON, at most 512 KB)
 *
 * The files go to .claude/rebuild-plan/tuning of the main checkout, or to
 * TUNING_DIR. Only pages of this server may write: a JSON body and an Origin
 * that is this server's own.
 */
export function tuningSavesPlugin(): Plugin {
  return {
    name: "greytrace-tuning-saves",
    apply: "serve",
    configureServer(server) {
      const { root } = server.config;
      const savesDir = findSavesDir(root);
      const run = promisify(execFile);
      const describeGame = () =>
        run("git", ["log", "-1", "--format=%h%d"], { cwd: root }).then(({ stdout }) => stdout.trim(), () => "unknown");

      const listSaves = async () => {
        const files: { name: string; at: number; save: unknown }[] = [];
        for (const entry of await readdir(savesDir).catch(() => [])) {
          const name = path.basename(entry, ".json");
          if (!entry.endsWith(".json") || !PLAIN_NAME.test(name)) continue;
          const file = path.join(savesDir, entry);
          const info = await stat(file).catch(() => null);
          if (!info?.isFile() || info.size > MAX_BYTES) continue;
          try {
            files.push({ name, at: info.mtimeMs, save: JSON.parse(await readFile(file, "utf8")) });
          } catch {
            // Being written, or edited by hand and broken: leave it out.
          }
        }
        return files.sort((a, b) => b.at - a.at).slice(0, MAX_LISTED).map(({ name, save }) => ({ name, save }));
      };

      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url !== "/__tuning" && !url.startsWith("/__tuning/")) {
          next();
          return;
        }
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(body));
        };

        const handle = async () => {
          if (req.method === "GET" && url === "/__tuning") {
            send(200, { files: await listSaves() });
            return;
          }
          if (req.method !== "POST" || url === "/__tuning") {
            send(404, { error: "Unknown tuning endpoint." });
            return;
          }
          const isJson = (req.headers["content-type"] ?? "").startsWith("application/json");
          const { origin, host } = req.headers;
          if (!isJson || !origin || origin.replace(/^https?:\/\//, "") !== host) {
            send(403, { error: "Only the game's own page may save." });
            return;
          }
          let name = "";
          try {
            name = decodeURIComponent(url.slice("/__tuning/".length));
          } catch {
            // Stays empty, which is no plain name.
          }
          if (!PLAIN_NAME.test(name) || DEVICE_NAME.test(name) || name.endsWith(" ")) {
            send(400, { error: "Use letters, numbers, spaces, - and _ for the name, at most 40." });
            return;
          }
          const text = await readBody(req);
          if (text === null) {
            send(413, { error: "Too much to save: at most 512 KB." });
            return;
          }
          let save: unknown;
          try {
            save = JSON.parse(text);
          } catch {
            save = null;
          }
          if (!save || typeof save !== "object" || Array.isArray(save)) {
            send(400, { error: "A save must be a JSON object." });
            return;
          }
          const file = path.join(savesDir, `${name}.json`);
          await mkdir(savesDir, { recursive: true });
          await writeFile(file, `${JSON.stringify({ name, game: await describeGame(), ...save }, null, 2)}\n`);
          send(200, { file: file.replaceAll("\\", "/") });
        };

        handle().catch((error: unknown) => {
          send(500, { error: String(error) });
        });
      });
    },
  };
}
