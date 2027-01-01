// Nothing is gone over without a jump, and the boost: jump again in the moment one comes onto a ledge.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { at, box, worldOf } from "./movement-lab-sweeps.mjs";

const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { findEvent, highest, last, play } = await loadModule("/src/sim/movement/lab-run.ts");
const { VIEW_TUNING } = await loadModule("/src/game/movement.ts");
const { RUN_PIECES } = await loadModule("/src/game/scene/hall/halls.ts");
const { LIVE_WORLD } = await import("./live-maps-sweeps.mjs");

const RATES = [60, 144, 240];
const RUN = { w: true, shift: true };
const boosted = (event) => event.boosted;
const GOOD = MOVE.sprint + MOVE.ledgeBoost;
const PERFECT = MOVE.sprint + MOVE.ledgePerfect;

/** Runs at a block, jumps `from` metres before it, and presses again `after` seconds later. */
function run([height, depth, from], after, hz = 60, more = () => ({})) {
  return play(worldOf([box(-5, 5, -depth, 0, height)]), {
    start: at(0, 12), maxS: 4,
    drive: (state, t, memory) => {
      if (state.z - MOVE.radius < from) memory.at ??= t;
      const since = memory.at === undefined ? -1 : t - memory.at;
      return { ...RUN, jump: (since >= 0 && since < 0.04) || (after !== null && since >= after && since < after + 0.04), ...more(since, state) };
    },
  }, { hz });
}
const BLOCKS = {
  "a thin one": [0.8, 0.45, 1], "a thin one, high": [1.1, 0.45, 2], "a thick one": [1, 6, 1.2],
  "a clean jump onto a thick one": [1, 6, 3.2], "a pull-up": [2, 6, 2],
};

describe("without a jump nothing is gone over", () => {
  test("a run, a slide and a jog stop at every block higher than a step", () => {
    for (const height of [0.5, 0.8, 1.1, 1.6]) {
      for (const depth of [0.45, 3]) {
        for (const keys of [RUN, { w: true }, { ...RUN, crouch: true }]) {
          const { rows, ...rest } = play(worldOf([box(-5, 5, -depth, 0, height)]), { start: at(0, 9), maxS: 3, drive: (_, t) => ({ ...keys, crouch: keys.crouch && t > 0.8 }) });
          assert.equal(findEvent({ rows, ...rest }, "overStarted"), undefined, `${height}, ${depth}`);
          assert.ok(last(rows).z > 0.3 && highest(rows) < 1e-6);
        }
      }
    }
  });

  test("steps are still walked up", () => {
    const { rows } = play(worldOf([box(-5, 5, -9, 0, 0.2)]), { start: at(0, 5), maxS: 1.2, drive: () => RUN });
    assert.ok(last(rows).z < -1 && last(rows).y === 0.2);
  });

  test("walking off one block onto the next takes a jump as well", () => {
    const world = worldOf([box(-5, 5, 2, 9, 1), box(-5, 5, -6, 0, 1.2)]);
    const { rows } = play(world, { start: at(0, 8, 1), maxS: 2, drive: () => RUN });
    assert.ok(last(rows).y === 0 && last(rows).z > 0.3, `${last(rows).y}`);
  });
});

describe("the boost", () => {
  for (const [name, block] of Object.entries(BLOCKS)) {
    test(`${name}: too early, good, perfect, good, too late, on every screen`, () => {
      for (const hz of RATES) {
        let said = "";
        for (let after = 0.11; after < 1; after += 0.01) {
          const result = run(block, after, hz);
          const jump = findEvent(result, "jumped", boosted);
          const grade = !jump ? "." : jump.quality === 1 ? "P" : "g";
          if (jump) {
            assert.ok(Math.abs(jump.speed - (jump.quality === 1 ? PERFECT : GOOD)) < 0.01, `${jump.speed}`);
            assert.ok(jump.late >= -MOVE.ledgeS - 0.01 && jump.late <= MOVE.ledgeLateS + 0.01);
          }
          if (said.at(-1) !== grade) said += grade;
        }
        assert.match(said, /^\.?gPg\.+$/, `${hz}: ${said}`);
      }
    });
  }

  test("good is clearly faster than a sprint, perfect clearly faster than good, and it is the top", () => {
    assert.ok(GOOD > MOVE.sprint * 1.4 && PERFECT > GOOD + 2.5 && PERFECT <= MOVE.ledgeTop);
    // Out of a fast slide it is still no more than the top.
    for (let after = 0.1; after < 0.6; after += 0.02) {
      const { rows } = run([0.8, 0.45, 1], after, 60, (since) => ({ crouch: since > -1 && since < 0 }));
      assert.ok(rows.every(({ v }) => v <= MOVE.ledgeTop + 1e-6));
    }
  });

  test("hammered jump gives none, and a missed one costs nothing", () => {
    for (const every of [0.03, 0.06, 0.08]) {
      for (const block of Object.values(BLOCKS)) {
        const result = run(block, null, 60, (since) => ({ jump: since >= 0 && since % every < every / 2 }));
        assert.equal(findEvent(result, "jumped", boosted), undefined, `every ${every} s`);
      }
    }
    const thick = BLOCKS["a pull-up"];
    const [missed, plain] = [run(thick, 0.15), run(thick, null)];
    assert.equal(findEvent(missed, "jumped", boosted), undefined);
    assert.ok(Math.abs(last(missed.rows).z - last(plain.rows).z) < 1e-9);
  });

  test("off a thin block it goes forward, not up", () => {
    for (const block of [BLOCKS["a thin one"], BLOCKS["a thin one, high"]]) {
      const plain = highest(play(worldOf(), { start: at(0, 12), maxS: 2, drive: (_, t) => ({ ...RUN, jump: t > 1 && t < 1.05 }) }).rows);
      for (let after = 0.1; after < 0.8; after += 0.02) {
        const result = run(block, after);
        if (findEvent(result, "jumped", boosted)) assert.ok(highest(result.rows) <= Math.max(plain, block[0] + MOVE.ledgeRise) + 0.06);
      }
    }
  });

  test("a kerb is no ledge", () => {
    for (let after = 0.1; after < 0.8; after += 0.02) assert.equal(findEvent(run([0.5, 6, 2], after), "jumped", boosted), undefined);
  });

  test("it chains: the speed goes on into a slide, and notches turn all of it", () => {
    const perfect = (more) => {
      for (let after = 0.11; after < 0.6; after += 0.01) {
        const result = run([0.8, 0.45, 1], after, 60, (since, state) => more(since - after, state));
        if (findEvent(result, "jumped", boosted)?.quality === 1) return result;
      }
      throw new Error("no perfect one");
    };
    const slid = perfect((since) => ({ crouch: since > 0.2 }));
    const start = findEvent(slid, "slideStarted", ({ t }) => t > findEvent(slid, "jumped", boosted).t);
    assert.ok(start.speed > MOVE.sprint + MOVE.ledgeBoost, `${start.speed}`);
    let notches = 0;
    const turned = perfect((since) => ({
      w: since < 0.05, yaw: since < 0.05 ? 0 : -Math.min(180, (since - 0.05) * 600),
      wheel: since > 0.08 && since < 0.45 && Math.floor(since * 25) !== notches && (notches = Math.floor(since * 25)) ? 1 : 0,
    }));
    const thrown = findEvent(turned, "jumped", boosted);
    const [before, end] = turned.rows.filter(({ t, mode }) => t > thrown.t && mode === "air").slice(-2);
    const way = Math.abs(Math.atan2(end.x - before.x, before.z - end.z) * 180 / Math.PI);
    assert.ok(way > 150, `${way}`);
    assert.ok(end.v > PERFECT * 0.9, `${end.v}`);
  });

  test("the view opens a little more for a perfect one", () => {
    assert.ok(VIEW_TUNING.perfectFovBump > VIEW_TUNING.boostFovBump && VIEW_TUNING.perfectFovBump < 9);
  });

  test("every rail and the block of the range give it", () => {
    for (const { kind, hall, minX, maxX, minZ, maxZ } of RUN_PIECES) {
      if (kind === "wall") continue;
      for (const way of [-1, 1]) {
        const x = way > 0 ? minX - 9 : maxX + 9;
        let best = 0;
        for (let after = 0.11; after < 0.6; after += 0.02) {
          const result = play(LIVE_WORLD, {
            start: { x, y: 0, z: (minZ + maxZ) / 2, yaw: -90 * way }, maxS: 2.6,
            drive: (state, t, memory) => {
              if ((way > 0 ? minX - state.x : state.x - maxX) < 1.6) memory.at ??= t;
              const since = memory.at === undefined ? -1 : t - memory.at;
              return { ...RUN, yaw: -90 * way, jump: (since >= 0 && since < 0.04) || (since >= after && since < after + 0.04) };
            },
          });
          best = Math.max(best, findEvent(result, "jumped", boosted)?.quality ?? 0);
        }
        assert.equal(best, 1, `${kind} in ${hall}, way ${way}`);
      }
    }
  });
});
