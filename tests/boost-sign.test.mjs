// The sign round the crosshair that says when to press jump again for the boost off a ledge.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { box, worldOf } from "./movement-lab-sweeps.mjs";

const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { BoostTiming, BOOST_SIGN } = await loadModule("/src/game/hud/boost-timing.ts");
const { LIVE_WORLD, SALTERN_WORLD } = await import("./live-maps-sweeps.mjs");
const { RUN_PIECES } = await loadModule("/src/game/scene/hall/halls.ts");

const RATES = [60, 144, 240];
const START = 20000;

/**
 * Runs at a block with its face at z 0 and jumps `from` metres before it. `press(timing, now)` says when to
 * press again (ms of the game) or null; the press arrives with the next frame, as in the browser.
 */
function run(block, from, hz, press = () => null, { world, place = [0, 0, 11, 0], far = (s) => s.z, each, hands = false, frames, may = () => true } = {}) {
  const [height, depth] = block ?? [];
  const sim = new MovementSim(world ?? worldOf([box(-5, 5, -depth, 0, height)]));
  const timing = new BoostTiming();
  const [x, y, z, yaw] = place;
  sim.settings.freeHands = hands;
  sim.reset(x, y, z, yaw);
  sim.advance(START, yaw);
  sim.button("forward", true, START, START);
  sim.button("sprint", true, START, START);
  const rows = [];
  const presses = [];
  let [now, next, jumped, thrown, kicked] = [START, null, false, null, false];
  for (let i = 0; now < START + 3200; i += 1) {
    now += frames ? frames(i) : 1000 / hz;
    if (!jumped && far(sim.state) - MOVE.radius < from) {
      jumped = true;
      sim.tap("jump", now, now);
    }
    if (next !== null && next <= now) {
      sim.tap("jump", next, now);
      presses.push(next);
      next = null;
    }
    sim.advance(now, yaw);
    for (let k = 0; k < sim.events.count; k += 1) {
      const event = sim.events.items[k];
      if (event.type === "jumped" && event.boosted) thrown ??= { ...event, upMs: event.atMs };
      if (event.type === "kicked") kicked = true;
    }
    timing.step(now, sim, may(now, sim));
    rows.push({ now, stage: timing.stage, near: timing.near, shown: timing.shown, grade: timing.grade, missed: timing.missed, struck: timing.struck, up: sim.state.over.upAt });
    each?.(sim, timing, now);
    if (presses.length === 0 && next === null) next = press(timing, now, rows);
  }
  return { rows, thrown, presses, kicked };
}
const BLOCKS = {
  "a rail": [[0.9, 0.45], [0.3, 0.8, 1.4]], "a thin one, high": [[1.1, 0.45], [0.5, 1.5, 3, 4]], "a thick one": [[1, 6], [0.4, 1.2, 3.2, 3.8]],
  "a block": [[1.2, 3.2], [0.4, 1.5, 2.5, 3.5]], "a pull-up": [[2, 6], [0.5, 1.2, 2, 3]], "a climb": [[2.6, 6], [0.5, 1, 2]],
};
const each = (check) => {
  for (const hz of RATES) for (const [name, [block, froms]] of Object.entries(BLOCKS)) for (const from of froms) check(block, from, hz, `${name} from ${from} m at ${hz}`);
};
/** In the frame in which the arcs have met, a little after it was drawn. */
const asItSays = (timing, now) => ((timing.stage === "coming" || timing.stage === "perfect") && timing.near <= 0 ? now + 2 : null);

describe("the sign for the boost", () => {
  test("pressed as the arcs meet it is perfect, at every rate and every block", () => {
    let count = 0;
    each((block, from, hz, text) => {
      for (const hands of [false, true]) {
        const { thrown, rows } = run(block, from, hz, asItSays, { hands });
        assert.equal(thrown?.quality, 1, `${text}: ${thrown?.late}`);
        assert.equal(rows.find(({ grade }) => grade)?.grade, "perfect", text);
        count += 1;
      }
    });
    assert.ok(count > 100);
  });

  test("what it says first is when he comes up, to within a tick, and there is time to react", () => {
    let least = Infinity;
    each((block, from, hz, text) => {
      const { rows } = run(block, from, hz);
      const first = rows.find(({ stage }) => stage === "coming");
      assert.ok(first, text);
      const said = first.now + first.near * BOOST_SIGN.leadMs;
      const open = rows.find(({ up }, i) => i > 0 && up > rows[0].up);
      const up = START + open.up * 1000;
      const meet = up - said;
      assert.ok(meet > 8 && meet < 26 || first.near === 1, `${text}: ${meet}`);
      // Steadily: every frame says the same.
      for (const { stage, now, near } of rows) {
        if (stage === "coming" && near < 1 && near > -0.27) assert.ok(Math.abs(now + near * BOOST_SIGN.leadMs - said) < 1e-3 || first.near === 1, text);
      }
      const ready = rows.find(({ stage }) => stage === "ready");
      least = Math.min(least, said - Math.min(first.now, ready && from > 0.45 ? ready.now : Infinity));
    });
    assert.ok(least > 220, `${least}`);
  });

  test("gold is the truth: a press in it is perfect, a press before it is not", () => {
    each((block, from, hz, text) => {
      const gold = run(block, from, hz, (timing, now) => (timing.stage === "perfect" ? now : null));
      assert.equal(gold.thrown?.quality, 1, text);
      const before = run(block, from, hz, (timing, now) => (timing.stage === "coming" && timing.near > 0 && timing.near * BOOST_SIGN.leadMs < 75 ? now : null));
      assert.equal(before.thrown?.quality, 0.5, text);
      assert.equal(before.rows.find(({ grade }) => grade)?.grade, "good", text);
    });
  });

  test("it comes once and goes once: no flicker, whatever the block", () => {
    each((block, from, hz, text) => {
      const { rows } = run(block, from, hz);
      const said = rows.map(({ stage }) => stage).filter((stage, i, all) => stage !== all[i - 1]).join(" ");
      assert.match(said, /^off (ready )?(off )?coming perfect coming off( ready)?( off)?$/, `${text}: ${said}`);
    });
  });

  test("too early and too late are said, and only then", () => {
    let tooEarly = 0;
    each((block, from, hz, text) => {
      const late = run(block, from, hz, (timing, now, rows) => {
        const done = rows.findLast(({ stage }) => stage === "coming" || stage === "perfect");
        return done && timing.stage !== "coming" && timing.stage !== "perfect" && now - done.now > 30 ? now : null;
      });
      assert.equal(late.rows.find(({ missed }) => missed)?.missed, "late", text);
      assert.equal(late.thrown, null, text);
      // A press alone (0.1 s after the jump) and more than 0.16 s too early; at a wall it is a kick.
      if (block[0] > 1.8) return;
      const early = run(block, from, hz, (timing, now, rows) => {
        const since = now - (rows.find(({ stage }) => stage === "coming")?.now ?? now);
        return timing.stage === "coming" && since > 105 && timing.near * BOOST_SIGN.leadMs > 165 ? now : null;
      });
      if (early.presses.length === 0) return;
      assert.equal(early.thrown, null, text);
      const said = early.rows.filter(({ missed }) => missed).map(({ missed }) => missed);
      // In the air before he is at the block it costs nothing: the sign goes on, and the next press still counts.
      if (said.length === 0) assert.ok(early.rows.some(({ stage }) => stage === "perfect"), text);
      else tooEarly += 1;
      assert.ok(said.length === 0 || said.join() === "early", `${text}: ${said}`);
    });
    assert.ok(tooEarly > 12, `${tooEarly}`);
    // Nobody presses: nothing is said.
    each((block, from, hz) => assert.ok(run(block, from, hz).rows.every(({ missed, grade }) => !missed && !grade)));
  });

  test("nothing shows where no boost is: a step, a jump over open ground, a walk, a press held back", () => {
    for (const hz of RATES) {
      for (const height of [0.25, 0.5, 0.65]) assert.ok(run([height, 6], 1.5, hz).rows.every(({ shown }) => shown === 0), `${height}`);
      assert.ok(run(null, 5, hz, undefined, { world: worldOf() }).rows.every(({ shown }) => shown === 0));
      assert.ok(run([1, 6], 1.2, hz, undefined, { may: () => false }).rows.every(({ shown }) => shown === 0));
    }
    // Hammered jump throws nobody, so there is nothing to show from the moment it begins.
    const { rows } = run([1, 6], 1.2, 144, undefined, { each: (sim, _, now) => { if (sim.state.mode !== "ground") sim.tap("jump", now, now); } });
    assert.ok(rows.every(({ stage }) => stage !== "perfect"));
  });

  test("slow and uneven frames do not move the moment", () => {
    for (const [block, from] of [[[0.9, 0.45], 0.8], [[1, 6], 3.2], [[2, 6], 1.2]]) {
      const { rows } = run(block, from, 0, undefined, { frames: (i) => [7, 31, 12, 48, 5][i % 5] });
      const open = rows.find(({ up }) => up > rows[0].up);
      for (const { stage, now, near } of rows) {
        if (stage === "coming" && near < 1 && near > -0.27) assert.ok(Math.abs(now + near * BOOST_SIGN.leadMs - (START + open.up * 1000)) < 26);
      }
    }
  });

  test("a turned view moves it softly, and a way off the block takes it away", () => {
    const { rows } = run([1, 6], 3.2, 144, undefined, { each: (sim, timing, now) => { if (timing.stage === "coming" && timing.near < 0.5) sim.button("forward", false, now, now); if (timing.near < 0.5) sim.button("back", true, now, now); } });
    for (let i = 1; i < rows.length; i += 1) {
      if (rows[i].stage === "coming" && rows[i - 1].stage === "coming") assert.ok(Math.abs(rows[i].near - rows[i - 1].near) < 0.06, `${rows[i - 1].near} ${rows[i].near}`);
    }
  });

  test("on the rails and the block of the range the driver gets a perfect one each time", () => {
    for (const { kind, hall, minX, maxX, minZ, maxZ } of RUN_PIECES) {
      if (kind === "wall") continue;
      for (const way of [-1, 1]) {
        for (const hz of RATES) {
          for (const from of [0.5, 0.9, 1.3]) {
            const { thrown } = run(null, from, hz, asItSays, {
              world: LIVE_WORLD, place: [way > 0 ? minX - 8 : maxX + 8, 0, (minZ + maxZ) / 2, (-way * Math.PI) / 2],
              far: ({ x }) => (way > 0 ? minX - x : x - maxX),
            });
            assert.equal(thrown?.quality, 1, `${kind} in ${hall}, way ${way}, ${from} m, ${hz}`);
          }
        }
      }
    }
  });

  test("looking ahead is cheap and leaves the player alone", () => {
    for (const world of [LIVE_WORLD, SALTERN_WORLD]) {
      const go = (looks) => {
        const sim = new MovementSim(world);
        const timing = new BoostTiming();
        let now = START;
        sim.reset(0, 0, 8, 0.3);
        sim.button("forward", true, now, now);
        sim.button("sprint", true, now, now);
        for (let i = 0; i < 600; i += 1) {
          now += 1000 / 144;
          if (i % 90 === 0) sim.tap("jump", now, now);
          sim.advance(now, 0.3 + i / 200);
          if (looks) timing.step(now, sim, true);
        }
        return JSON.stringify(sim.state);
      };
      assert.equal(go(true), go(false));
    }
  });
});
