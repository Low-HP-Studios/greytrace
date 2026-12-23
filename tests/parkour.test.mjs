import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const RATES = [60, 144, 200];
const SHARES = ["tuck", "drop", "climb", "wallFoot", "away", "gunUp"];

const { Parkour } = await loadModule("/src/game/scene/runtime/parkour.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { getLabStation, LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { LabPilot } = await loadModule("/src/sim/movement/lab-run.ts");

describe("parkour body and hand", () => {
  /** Plays the first try of a station and calls `each` after every frame. */
  function play(id, hz, each, { gunBusy = 0, handBusy = false } = {}) {
    const station = getLabStation(id);
    const { start, drive, maxS } = station.tries[0];
    const sim = new MovementSim(LAB_WORLD);
    sim.reset(start.x, start.y, start.z, 0);
    sim.autopilot = new LabPilot(drive, maxS).fill;
    const parkour = new Parkour();
    const at = new THREE.Vector3();
    const dt = 1 / hz;
    let now = 1000;
    sim.advance(now, 0);
    for (let i = 0; i < maxS * hz; i += 1) {
      now += dt * 1000;
      const view = sim.advance(now, 0);
      at.set(view.x, view.y, view.z);
      parkour.step(view, at, 0, 0, gunBusy, handBusy, dt);
      each?.(view, parkour);
    }
    return parkour;
  }

  test("the hand's place is on the top edge of a real block and does not move", () => {
    for (const id of ["O3", "O4", "O6", "T4", "T6"]) {
      for (const hz of RATES) {
        let first = null;
        play(id, hz, (view, { hand }) => {
          if (hand.phase === "none" || hand.phase === "back" || (first && hand.spot.distanceTo(first) > 0.5)) return;
          first ??= hand.spot.clone();
          assert.ok(hand.spot.distanceTo(first) < 1e-6, `${id} at ${hz}: the place moved`);
          const { x, y, z } = hand.spot;
          const on = LAB_WORLD.boxes.find((box) =>
            Math.abs(box.maxY - y) < 1e-6 && x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ);
          assert.ok(on, `${id} at ${hz}: not on a block`);
          const in_ = Math.min(x - on.minX, on.maxX - x, z - on.minZ, on.maxZ - z);
          assert.ok(in_ < 0.1, `${id} at ${hz}: ${in_} m in from the edge`);
        });
        assert.ok(first, `${id} at ${hz}: no hand came up`);
      }
    }
  });

  test("everything is gone again after the move", () => {
    for (const id of ["O3", "O4", "O6", "T6", "W2"]) {
      const { cue, active } = play(id, 60);
      assert.equal(active, false, id);
      for (const share of SHARES) assert.ok(Math.abs(cue[share]) < 0.02, `${id}: ${share} ${cue[share]}`);
    }
  });

  test("the body does about the same at every frame rate", () => {
    for (const [id, share] of [["O4", "tuck"], ["O4", "drop"], ["T6", "climb"], ["W2", "wallFoot"], ["W2", "away"]]) {
      const [slow, ...others] = RATES.map((hz) => {
        let area = 0;
        play(id, hz, (_, { cue }) => { area += cue[share] / hz; });
        return area;
      });
      assert.ok(slow > 0.05, `${id} ${share} ${slow}`);
      for (const area of others) assert.ok(Math.abs(area - slow) < 0.04, `${id} ${share}: ${slow} and ${area}`);
    }
  });

  test("a busy hand stays on its work, a busy gun stays down", () => {
    play("T6", 60, (_, { hand, cue }) => {
      assert.equal(hand.phase, "none");
      assert.ok(cue.gunUp < 1e-6);
    }, { gunBusy: 1, handBusy: true });
  });

  test("low blocks are stepped over without a hand", () => {
    for (const id of ["O1", "O2"]) play(id, 60, (_, { hand }) => assert.equal(hand.phase, "none", id));
  });

  test("the kicked place is on the wall that was touched", () => {
    let kicks = 0;
    let wall = null;
    play("W2", 200, ({ wall: seen, kick }) => {
      if (seen.touching || seen.comingS >= 0) wall = { x: seen.x, z: seen.z };
      if (kick.ageS > 0.02) return;
      kicks += 1;
      assert.ok(Math.hypot(kick.x - wall.x, kick.z - wall.z) < 0.1);
    });
    assert.ok(kicks > 0);
  });
});
