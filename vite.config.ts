import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { phoneFilesPlugin } from "./scripts/phone/file-list-plugin.mjs";
import { findStalePlayPictures, tellStale } from "./scripts/menu/play-picture-sources.mjs";
import { findStalePictures } from "./scripts/weapons/picture-sources.mjs";
import { tuningSavesPlugin } from "./scripts/tuning/saves-plugin";

const REVIEW_CONTENT_TYPES: Record<string, string> = {
  ".glb": "model/gltf-binary",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
};

/**
 * Dev-only backend of the gun review page (review/, http://localhost:1420/review/).
 * Not part of the build: `apply: "serve"`, and the build input stays index.html.
 *
 *   GET  /__review/picks        review/picks.json, or {} before the first save
 *   POST /__review/picks        writes review/picks.json (pretty JSON)
 *   GET  /__review/index        { files: { "<path under review/assets>": mtimeMs } }
 *   GET  /__review/assets/<p>   one file under review/assets, never cached
 *
 * REVIEW_ASSETS_DIR / REVIEW_PICKS_FILE point it at other locations (used to
 * test the page with throwaway assets).
 */
function reviewPlugin(): Plugin {
  const assetsDir = path.resolve(
    process.env.REVIEW_ASSETS_DIR ?? "review/assets",
  );
  const picksFile = path.resolve(
    process.env.REVIEW_PICKS_FILE ?? "review/picks.json",
  );

  const listFiles = async (dir: string, prefix: string, out: Record<string, number>) => {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await listFiles(full, rel, out);
      } else if (entry.isFile()) {
        const info = await stat(full).catch(() => null);
        // Skip files that are still being written.
        if (info && info.size > 0) out[rel] = Math.round(info.mtimeMs);
      }
    }
  };

  return {
    name: "greytrace-review",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url === "/review") {
          res.statusCode = 302;
          res.setHeader("Location", "/review/");
          res.end();
          return;
        }
        if (!url.startsWith("/__review/")) {
          next();
          return;
        }

        const sendJson = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(typeof body === "string" ? body : JSON.stringify(body));
        };

        const handle = async () => {
          if (url === "/__review/picks" && req.method === "GET") {
            const text = await readFile(picksFile, "utf8").catch(() => "{}");
            sendJson(200, text.trim() ? text : "{}");
            return;
          }
          if (url === "/__review/picks" && req.method === "POST") {
            const chunks: Buffer[] = [];
            for await (const chunk of req) chunks.push(chunk as Buffer);
            let picks: unknown;
            try {
              picks = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            } catch {
              sendJson(400, { error: "Body is not JSON." });
              return;
            }
            if (!picks || typeof picks !== "object" || Array.isArray(picks)) {
              sendJson(400, { error: "Picks must be a JSON object." });
              return;
            }
            await mkdir(path.dirname(picksFile), { recursive: true });
            await writeFile(picksFile, `${JSON.stringify(picks, null, 2)}\n`);
            sendJson(200, { ok: true });
            return;
          }
          if (url === "/__review/index" && req.method === "GET") {
            const files: Record<string, number> = {};
            await listFiles(assetsDir, "", files);
            sendJson(200, { files });
            return;
          }
          if (url.startsWith("/__review/assets/") && req.method === "GET") {
            const rel = decodeURIComponent(url.slice("/__review/assets/".length));
            const full = path.resolve(assetsDir, rel);
            const inside = full.startsWith(assetsDir + path.sep);
            const info = inside ? await stat(full).catch(() => null) : null;
            if (!info || !info.isFile()) {
              sendJson(404, { error: "Not built yet." });
              return;
            }
            res.statusCode = 200;
            res.setHeader(
              "Content-Type",
              REVIEW_CONTENT_TYPES[path.extname(full).toLowerCase()] ??
                "application/octet-stream",
            );
            res.setHeader("Content-Length", String(info.size));
            res.setHeader("Cache-Control", "no-store");
            createReadStream(full).pipe(res);
            return;
          }
          sendJson(404, { error: "Unknown review endpoint." });
        };

        handle().catch((error: unknown) => {
          sendJson(500, { error: String(error) });
        });
      });
    },
  };
}

/** Says so in the dev server's console when still pictures made out of the game are out of date: those of the rack and of the Play page. */
function gamePicturesPlugin(): Plugin {
  return {
    name: "greytrace-game-pictures",
    apply: "serve",
    configureServer(server) {
      findStalePictures(server.config.root).then((changed) => {
        if (changed.length === 0) return;
        server.config.logger.warn(
          `[Rack pictures] Out of date, run scripts/weapons/make-pictures.cjs. Changed: ${changed.join(", ")}`,
        );
      }).catch((error: unknown) => {
        server.config.logger.warn(`[Rack pictures] Could not check them: ${String(error)}`);
      });
      findStalePlayPictures(server.config.root).then((stale) => {
        if (stale.length === 0) return;
        server.config.logger.warn(`[Play pictures] Out of date, run scripts/menu/make-play-pictures.cjs. Changed: ${tellStale(stale)}`);
      }).catch((error: unknown) => {
        server.config.logger.warn(`[Play pictures] Could not check them: ${String(error)}`);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), phoneFilesPlugin(), reviewPlugin(), gamePicturesPlugin(), tuningSavesPlugin()],
  base: "/",
  server: {
    port: 1420,
    strictPort: true,
  },
});
