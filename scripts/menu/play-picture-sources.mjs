// What the pictures of the Play page are made from, as short hashes: make-play-pictures.cjs writes them down, and the
// dev server compares them with the files of today. The cameras are written down beside them (tests/play-page.test.mjs).
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const LIST_FILE = "src/game/menu/play/play-pictures.json";
const SCENE = "src/game/scene";

/** Every picture shows these. */
const ALL = [
  `${SCENE}/map-palette.ts`, `${SCENE}/surface-detail.ts`, `${SCENE}/wear-texture.ts`, `${SCENE}/robot-look.ts`,
];
const HALL = [`${SCENE}/hall/`, `${SCENE}/playground/layout.ts`];
const OUTDOORS = [`${SCENE}/beach/`, `${SCENE}/day-environment.ts`, `${SCENE}/block-material.ts`, `${SCENE}/ground-shade.ts`];
const ROBOT = ["public/assets/models/character/robot/"];
const DRONES = ["shape", "look", "shade"].map((part) => `${SCENE}/playground/drone-${part}.ts`);

/** By the map a picture is taken on: a map that is new here needs its line. A name with a slash at its end is a folder. */
const BY_MAP = {
  range: [...HALL, ...ROBOT],
  bots: [...HALL, ...ROBOT],
  drones: [...HALL, ...DRONES],
  lab: [...OUTDOORS, `${SCENE}/lab/`, "src/sim/movement/lab-blocks.ts"],
  saltern: [...OUTDOORS, ...ROBOT, `${SCENE}/saltern/`, "src/sim/maps/saltern.ts"],
};

/** Text counts the same with either kind of line end. */
const hashOf = async (file) => {
  const content = /\.(tsx?|json)$/.test(file) ? (await readFile(file, "utf8")).replace(/\r\n/g, "\n") : await readFile(file);
  return createHash("sha256").update(content).digest("hex").slice(0, 10);
};

/** Hash of every file the pictures of this map are made from, by its path from the project root. */
export async function readPlaySources(root, map) {
  if (!BY_MAP[map]) throw new Error(`play-picture-sources.mjs does not know what ${map} is made from.`);
  const files = await Promise.all([...ALL, ...BY_MAP[map]].map(async (name) =>
    name.endsWith("/") ? (await readdir(path.join(root, name))).filter((file) => /\.(tsx?|glb)$/.test(file)).map((file) => name + file) : [name]));
  return Object.fromEntries(await Promise.all(files.flat().sort().map(async (file) => [file, await hashOf(path.join(root, file))])));
}

/** The places whose pictures are out of date, each with the files that have changed since. */
export async function findStalePlayPictures(root) {
  const { places } = JSON.parse(await readFile(path.join(root, LIST_FILE), "utf8"));
  const stale = [];
  for (const [place, { map, sources }] of Object.entries(places)) {
    const now = await readPlaySources(root, map);
    const changed = [...new Set([...Object.keys(now), ...Object.keys(sources)])].filter((file) => now[file] !== sources[file]);
    if (changed.length > 0) stale.push({ place, changed });
  }
  return stale;
}

export const tellStale = (stale) => stale.map(({ place, changed }) => `${place} (${changed.join(", ")})`).join("; ");
