import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { OPTICS, opticOfModel, zoomStepShare } = await loadModule("/src/game/weapons/optics.ts");
const { getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const guns = JSON.parse(readFileSync(new URL("../public/assets/weapons/weapons.json", import.meta.url), "utf8"));

/** Names of a GLB's nodes. */
function nodes(url) {
  const data = readFileSync(new URL(`../public${url}`, import.meta.url));
  return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()).nodes.map((node) => node.name);
}

test("every gun's optic is known, has a glass and an eye point, and zooms as it says", () => {
  for (const [id, { optic, opticMagnification }] of Object.entries(guns)) {
    if (!optic) continue;
    const known = opticOfModel(optic);
    assert.ok(known, `${id}: ${optic}`);
    const names = nodes(optic);
    assert.ok(names.includes("sight_glass") && names.includes("sight_eye"), optic);
    assert.equal(names.includes("part_lever"), OPTICS[known].zoomLights, optic);
    const { adsZoom } = getWeapon(id);
    assert.equal(OPTICS[known].scope, opticMagnification > 1, id);
    if (OPTICS[known].scope) assert.equal(Math.max(...adsZoom), opticMagnification, id);
    assert.equal(OPTICS[known].zoomLights, adsZoom.length > 1, id);
  }
  assert.equal(opticOfModel("/assets/weapons/gt_opt_none.glb"), null);
  assert.equal(opticOfModel("/assets/weapons/gt_wpn_arc.glb"), null);
});

test("each optic has the data its finishes need", () => {
  for (const id of Object.keys(OPTICS)) {
    assert.ok(existsSync(new URL(`../public/assets/weapons/finishes/gt_fin_opt_${id}.webp`, import.meta.url)), id);
  }
});

test("the lever goes from the first step to the last, evenly by zoom", () => {
  assert.equal(zoomStepShare(4, [4, 8]), 0);
  assert.equal(zoomStepShare(8, [4, 8]), 1);
  assert.ok(Math.abs(zoomStepShare(Math.sqrt(32), [4, 8]) - 0.5) < 1e-12);
  assert.equal(zoomStepShare(12, [4, 8]), 1);
  assert.equal(zoomStepShare(3, [3]), 0);
});
