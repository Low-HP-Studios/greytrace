// What the rack's still pictures are made from, as short hashes: make-pictures.cjs
// writes them down, and the dev server compares them with the files of today.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const DATA_FILE = "src/game/hud/rack/gun-pictures.json";
const WEAPONS = "public/assets/weapons";
/** A file for each gun of a collection, `<gun>-<collection>.ts`: where its light is. */
const LOOKS = "src/game/weapons/collections";
const CODE = [
  `${WEAPONS}/weapons.json`,
  "review/pictures/main.ts",
  "src/game/weapons/finishes/catalog.ts",
  "src/game/weapons/finishes/finish-shader.ts",
  "src/game/weapons/finishes/detail-texture.ts",
  "src/game/weapons/finishes/zones.ts",
  "src/game/scene/day-environment.ts",
];

/** Text counts the same with either kind of line end. */
const readContent = async (file) =>
  /\.(ts|json)$/.test(file) ? (await readFile(file, "utf8")).replace(/\r\n/g, "\n") : readFile(file);

/** Hash of every source, by its path from the project root. */
export async function readPictureSources(root) {
  const list = async (folder, wanted) =>
    (await readdir(path.join(root, folder))).filter((name) => wanted.test(name)).map((name) => `${folder}/${name}`);
  const files = [
    ...CODE,
    ...await list(WEAPONS, /\.glb$/),
    // Every collection has a folder of models.
    ...await list(`${WEAPONS}/strake`, /\.glb$/),
    ...await list(LOOKS, /^\w+-\w+\.ts$/),
    ...await list(`${WEAPONS}/finishes`, /\.(json|webp)$/),
  ].sort();
  const hashes = await Promise.all(files.map(async (file) =>
    createHash("sha256").update(await readContent(path.join(root, file))).digest("hex").slice(0, 10)));
  return Object.fromEntries(files.map((file, index) => [file, hashes[index]]));
}

/** The sources that have changed since the pictures were made. */
export async function findStalePictures(root) {
  const [now, { sources = {} }] = await Promise.all([
    readPictureSources(root),
    readFile(path.join(root, DATA_FILE), "utf8").then(JSON.parse),
  ]);
  return [...new Set([...Object.keys(now), ...Object.keys(sources)])]
    .filter((file) => now[file] !== sources[file]);
}
