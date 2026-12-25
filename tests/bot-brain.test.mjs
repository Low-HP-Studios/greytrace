import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const brain = await loadModule("/src/game/scene/playground/bot-brain.ts");
const { botFits, botIsOpen } = await loadModule("/src/game/scene/playground/bot-nav.ts");
const { BOT_ARENA, BOT_PAD, PLAYGROUND_BOTS } = await loadModule("/src/game/scene/playground/layout.ts");
const { BOT_DIFFICULTIES } = await loadModule("/src/game/scene/playground/playground-store.ts");

const { roam } = BOT_ARENA;

test("bots never leave their area or stand in a block", () => {
  const random = createRandom(7);
  for (const { tuning, label } of Object.values(BOT_DIFFICULTIES)) {
    const crowd = PLAYGROUND_BOTS.map(({ pattern }) => {
      const spot = brain.pickBotSpawn(roam, [], 0, { x: 0, z: 0 }, random);
      return brain.createBotSim(pattern, spot.x, spot.z, 0, random);
    });
    const travelled = crowd.map(() => 0);
    for (let frame = 0; frame < 60 * 60; frame += 1) {
      crowd.forEach((sim, index) => {
        if (frame % 400 === 0) brain.notifyBotHit(sim, tuning);
        brain.stepBotSim(sim, 1 / 60, BOT_PAD[0], BOT_PAD[1], 1.4, roam, tuning, crowd, random);
        travelled[index] += sim.speed / 60;
        // On an edge the rounding may fall to either side.
        assert.ok(
          botFits(sim.x, sim.z) || botFits(sim.x + 1e-6, sim.z) || botFits(sim.x - 1e-6, sim.z) ||
            botFits(sim.x, sim.z + 1e-6) || botFits(sim.x, sim.z - 1e-6),
          `${label} ${sim.basePattern} at ${sim.x}, ${sim.z}`,
        );
      });
    }
    travelled.forEach((metres, index) => {
      assert.ok(metres > 30, `${label} ${PLAYGROUND_BOTS[index].id} moved only ${metres.toFixed(1)} m`);
    });
  }
});

test("a new spot is in the open and keeps its distance from the other bots", () => {
  const others = [{ x: roam.minX + 6, z: roam.minZ + 6 }];
  for (let i = 0; i < 200; i += 1) {
    const spot = brain.pickBotSpawn(roam, others, 4, { x: 0, z: 0 });
    assert.ok(botIsOpen(spot.x, spot.z));
    assert.ok(Math.hypot(spot.x - others[0].x, spot.z - others[0].z) >= 4);
  }
});

test("bots never run through each other, and nobody stands still for long because of it", () => {
  for (const { tuning, label } of Object.values(BOT_DIFFICULTIES)) {
    for (const speed of [0.65, 1.3]) {
      const random = createRandom(3);
      const crowd = [];
      for (const { pattern } of PLAYGROUND_BOTS) {
        const spot = brain.pickBotSpawn(roam, crowd, 4, { x: BOT_PAD[0], z: BOT_PAD[1] }, random);
        crowd.push(brain.createBotSim(pattern, spot.x, spot.z, 0, random));
      }
      const still = crowd.map(() => 0);
      for (let frame = 0; frame < 60 * 180; frame += 1) {
        crowd.forEach((sim, i) => {
          brain.stepBotSim(sim, 1 / 60, BOT_PAD[0], BOT_PAD[1], speed, roam, tuning, crowd, random);
          still[i] = sim.speed > 0.3 ? 0 : still[i] + 1 / 60;
          assert.ok(still[i] < 8, `${label} ${sim.basePattern} stands for ${still[i]} s at ${sim.x}, ${sim.z}`);
          for (const other of crowd) {
            if (other === sim) continue;
            const gap = Math.hypot(sim.x - other.x, sim.z - other.z);
            assert.ok(gap > 0.5, `${label}: ${gap} m between two bots at ${sim.x}, ${sim.z}`);
          }
        });
      }
    }
  }
});
