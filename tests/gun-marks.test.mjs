import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { hashMarkSources } from "../scripts/weapons/make-marks.mjs";

const readJson = async (path) =>
  JSON.parse(await readFile(new URL(`../public/assets/weapons/${path}`, import.meta.url), "utf8"));

test("every gun has a HUD mark drawn from its present models", async () => {
  const guns = await readJson("weapons.json");
  const drawnFrom = await readJson("marks/marks.json");
  assert.deepEqual(Object.keys(drawnFrom).sort(), Object.keys(guns).sort());
  for (const [id, gun] of Object.entries(guns)) {
    assert.equal(
      drawnFrom[id],
      await hashMarkSources(gun),
      `the ${id} model changed: run node scripts/weapons/make-marks.mjs`,
    );
  }
});
