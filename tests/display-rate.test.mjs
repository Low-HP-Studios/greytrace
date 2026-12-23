import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { namedRefreshHz } = await loadModule("/src/game/scene/runtime/display-rate.ts");

test("a measured rate gets the name of the screen, an odd one keeps its number", () => {
  assert.deepEqual([59, 60, 143, 166, 199, 201, 238].map(namedRefreshHz), [60, 60, 144, 165, 200, 200, 240]);
  assert.deepEqual([50, 110, 700].map(namedRefreshHz), [50, 110, 700]);
});
