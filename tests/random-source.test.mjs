import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const brain = await loadModule("/src/game/scene/playground/bot-brain.ts");
const flight = await loadModule("/src/game/scene/playground/drone-flight.ts");
const { BOT_ARENA, DRONE_FIELD } = await loadModule("/src/game/scene/playground/layout.ts");
const { BOT_DIFFICULTIES } = await loadModule("/src/game/scene/playground/playground-store.ts");

/** Runs `play` with a seed; a draw from Math.random fails. */
function seeded(seed, play) {
  const original = Math.random;
  Math.random = () => assert.fail("drew from Math.random");
  try {
    return play(createRandom(seed));
  } finally {
    Math.random = original;
  }
}

function assertRepeats(play) {
  assert.deepEqual(seeded(5, play), seeded(5, play));
  assert.notDeepEqual(seeded(5, play), seeded(6, play));
}

test("a seeded bot run repeats exactly", () => {
  const { roam, observer } = BOT_ARENA;
  const { tuning } = BOT_DIFFICULTIES.normal;
  assertRepeats((random) => {
    const path = [];
    for (const pattern of ["adad", "runline", "crouchpeek", "mixed"]) {
      const sim = brain.createBotSim(pattern, 60, 30, 0, random);
      for (let frame = 0; frame < 1800; frame += 1) {
        if (frame % 300 === 0) brain.notifyBotHit(sim, tuning);
        if (frame === 900) {
          const spot = brain.pickBotSpawn(roam, [], 4, { x: 0, z: 0 }, random);
          brain.resetBotSim(sim, spot.x, spot.z, random);
        }
        brain.stepBotSim(sim, 1 / 60, observer[0], observer[1], 1, roam, tuning, random);
        path.push([sim.x, sim.z, sim.yaw, sim.crouch]);
      }
    }
    return path;
  });
});

test("a seeded drone flight repeats exactly", () => {
  assertRepeats((random) => {
    const path = [];
    for (const kind of ["figure8", "wander", "dive", "dart"]) {
      const sim = flight.createDroneSim(kind, "medium", DRONE_FIELD.flight, random);
      for (let frame = 0; frame < 1800; frame += 1) {
        if (frame === 900) flight.respawnDroneSim(sim, DRONE_FIELD.flight, random);
        flight.stepDroneSim(sim, 1 / 60, DRONE_FIELD.flight, random);
        path.push([sim.x, sim.y, sim.z, sim.bank]);
      }
    }
    return path;
  });
});

test("a seeded spray repeats exactly", () => {
  const camera = new THREE.PerspectiveCamera();
  camera.updateMatrixWorld();
  for (const id of ["arc", "breach"]) {
    assertRepeats((random) => {
      const weapon = new WeaponSystem(random);
      weapon.equipSlotWithWeapon("slotA", id);
      const shots = [];
      for (let frame = 1; frame <= 120; frame += 1) {
        const nowMs = 100_000 + (frame * 1000) / 60;
        if (frame % 60 === 1) weapon.pressTrigger(nowMs);
        for (const shot of weapon.update(1 / 60, nowMs, camera)) {
          shots.push([...shot.direction.toArray(), shot.recoilPitchRadians, shot.recoilYawRadians]);
        }
      }
      assert.ok(shots.length > 5, id);
      return shots;
    });
  }
});

test("without a source the game draws from Math.random, whatever it is by then", () => {
  const original = Math.random;
  let draws = 0;
  Math.random = () => {
    draws += 1;
    return 0.5;
  };
  try {
    brain.createBotSim("mixed", 0, 0, 0);
  } finally {
    Math.random = original;
  }
  assert.ok(draws > 0);
});
