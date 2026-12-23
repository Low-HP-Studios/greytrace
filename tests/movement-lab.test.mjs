import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { SWEEPS } from "./movement-lab-sweeps.mjs";

const { LAB_STATIONS, runStation } = await loadModule("/src/sim/movement/lab.ts");

test("every station has its own id", () => {
  assert.equal(new Set(LAB_STATIONS.map(({ id }) => id)).size, LAB_STATIONS.length);
});

test("movement lab", async (t) => {
  for (const station of LAB_STATIONS) {
    await t.test(`${station.id} ${station.label}`, () => {
      const { pass, text } = runStation(station);
      assert.ok(pass, text);
    });
  }
});

// A tenth of the runs of `pnpm lab --all`.
test("movement lab sweeps", async (t) => {
  for (const { name, run } of SWEEPS) {
    await t.test(name, () => {
      const { pass, lines } = run(0.1);
      assert.ok(pass, lines.join("\n"));
    });
  }
});
