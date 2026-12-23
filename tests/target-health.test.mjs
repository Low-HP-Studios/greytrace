import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { healthTrial } = await loadModule("/src/game/target-health.ts");

test("?hp picks one of three healths, for internal testing only", () => {
  for (const hp of [75, 100, 125]) assert.equal(healthTrial(`?hp=${hp}`, true), hp);
  for (const search of ["", "?hp", "?hp=", "?hp=1", "?hp=99999", "?hp=abc"]) {
    assert.equal(healthTrial(search, true), 100, search);
  }
  assert.equal(healthTrial("?hp=75", false), 100);
});
