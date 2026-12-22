import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const brain = await loadModule("/src/game/scene/playground/bot-brain.ts");
const { BOT_ARENA } = await loadModule("/src/game/scene/playground/layout.ts");
const { BOT_DIFFICULTIES } = await loadModule("/src/game/scene/playground/playground-store.ts");

const { roam, observer } = BOT_ARENA;

test("bots never leave their area", () => {
  for (const { tuning, label } of Object.values(BOT_DIFFICULTIES)) {
    for (const pattern of ["adad", "runline", "crouchpeek", "mixed"]) {
      const sim = brain.createBotSim(pattern, roam.minX + 2, roam.maxZ - 2, 0);
      let travelled = 0;
      for (let frame = 0; frame < 60 * 60; frame += 1) {
        if (frame % 400 === 0) brain.notifyBotHit(sim, tuning);
        brain.stepBotSim(sim, 1 / 60, observer[0], observer[1], 1.4, roam, tuning);
        travelled += sim.speed / 60;
        assert.ok(
          sim.x >= roam.minX && sim.x <= roam.maxX && sim.z >= roam.minZ && sim.z <= roam.maxZ,
          `${label} ${pattern} at ${sim.x}, ${sim.z}`,
        );
      }
      assert.ok(travelled > 30, `${label} ${pattern} moved only ${travelled.toFixed(1)} m`);
    }
  }
});

test("a new spot keeps its distance from the other bots", () => {
  const others = [{ x: roam.minX + 6, z: roam.minZ + 6 }];
  for (let i = 0; i < 200; i += 1) {
    const spot = brain.pickBotSpawn(roam, others, 4, { x: 0, z: 0 });
    assert.ok(Math.hypot(spot.x - others[0].x, spot.z - others[0].z) >= 4);
  }
});
