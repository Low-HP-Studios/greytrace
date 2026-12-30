// What a phone keeps of the game's files (src/game/phone/file-store.ts): each file with the start of its checksum
// and its size, as the module "virtual:phone-files". In a build the models also lie there packed, named by their
// checksum: hosts send .glb files as they are, and packed they are half as large.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

const ID = "virtual:phone-files";
const pack = promisify(gzip);
/** Only what the game loads by itself. Clips made elsewhere (animations/) are never opened. */
const FOLDERS = ["audio", "models", "weapons", "phone"];
const KINDS = /\.(glb|flac|json|webp|png)$/;

/** Name under public/assets, of every file a phone may ask for. */
async function findFiles(assets) {
  const found = [];
  for (const folder of FOLDERS) {
    for (const entry of await readdir(path.join(assets, folder), { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && KINDS.test(entry.name)) {
        found.push(path.relative(assets, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"));
      }
    }
  }
  const all = new Set(found);
  // Of two files a phone takes its own; the marks' lists are for the script that draws them.
  return found.filter((name) => !all.has(`phone/${name}`) && !/marks\/.*\.json$/.test(name)).sort();
}

/** { "/assets/...": [checksum, bytes, bytes when packed] }, and what is packed by checksum. */
export async function listPhoneFiles(assets, packs = false) {
  const list = {};
  const packed = new Map();
  await Promise.all((await findFiles(assets)).map(async (name) => {
    const data = await readFile(path.join(assets, name));
    const checksum = createHash("sha256").update(data).digest("hex").slice(0, 16);
    list[`/assets/${name}`] = [checksum, data.length];
    if (!packs || !name.endsWith(".glb")) return;
    const small = await pack(data, { level: 9 });
    if (small.length > data.length * 0.9) return;
    list[`/assets/${name}`].push(small.length);
    packed.set(checksum, small);
  }));
  return { list: Object.fromEntries(Object.entries(list).sort(([a], [b]) => (a < b ? -1 : 1))), packed };
}

/** @returns {import("vite").Plugin} */
export function phoneFilesPlugin() {
  let config;
  return {
    name: "greytrace-phone-files",
    configResolved(resolved) {
      config = resolved;
    },
    resolveId: (id) => (id === ID ? `\0${ID}` : null),
    async load(id) {
      if (id !== `\0${ID}`) return null;
      const builds = config.command === "build";
      const { list, packed } = await listPhoneFiles(path.join(config.publicDir, "assets"), builds);
      for (const [checksum, source] of packed) {
        this.emitFile({ type: "asset", fileName: `assets/packed/${checksum}.bin`, source });
      }
      return `export default JSON.parse(${JSON.stringify(JSON.stringify(list))});`;
    },
  };
}
