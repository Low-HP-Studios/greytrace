import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { hashMarkSources, listMarks } from "../scripts/weapons/make-marks.mjs";

const asset = (path) => new URL(`../public/assets/weapons/${path}`, import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(asset(path), "utf8"));

test("every gun has a HUD mark with each of its sights, drawn from its present models", async () => {
  const marks = await listMarks(await readJson("weapons.json"));
  const drawnFrom = await readJson("marks/marks.json");
  assert.deepEqual(Object.keys(drawnFrom).sort(), marks.map(({ name }) => name).sort());
  for (const { name, ...models } of marks) {
    assert.ok(existsSync(asset(`marks/${name}.png`)), name);
    assert.equal(
      drawnFrom[name],
      await hashMarkSources(models),
      `the models of ${name} changed: run node scripts/weapons/make-marks.mjs`,
    );
  }
});
