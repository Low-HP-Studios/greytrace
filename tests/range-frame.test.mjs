import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { beginRangeFrame, endRangeFrame, holdStillSteps, rangeDelta, requestStillStep, settleStanding, stillStep } =
  await loadModule("/src/game/scene/runtime/range-frame.ts");
const { gameNow, setGameFrozen } = await loadModule("/src/game/game-clock.ts");

/** The clock is shared by all files: after others let time go by, its sums end in other last digits. */
const near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 1e-6, `${value} for ${wanted}`);

describe("range frames", () => {
  let real;
  /** One drawn frame, `ms` after the last thing that happened. */
  const frame = (ms = 16) => {
    real += ms;
    const kind = beginRangeFrame(0.016);
    const seen = { kind, at: gameNow(), delta: rangeDelta() };
    real += 3;
    assert.equal(gameNow(), seen.at, "one time for the whole frame");
    endRangeFrame();
    return seen;
  };

  beforeEach(() => {
    real = 100_000;
    mock.method(performance, "now", () => real);
    setGameFrozen(false);
    frame();
  });
  afterEach(() => {
    setGameFrozen(false);
    mock.restoreAll();
  });

  test("play goes by the renderer's own times", () => {
    const { kind, at, delta } = frame(16);
    assert.equal(kind, "live");
    near(at, 100_035);
    near(delta, 0.016);
  });

  test("after a pause the first frame is as long as the game time since the last live one", () => {
    const last = frame().at;
    setGameFrozen(true);
    for (let i = 0; i < 5; i += 1) assert.equal(frame(33).kind, "standing");
    real += 600_000;
    setGameFrozen(false);
    const first = frame(5);
    assert.equal(first.kind, "live");
    near(first.at, last + 5);
    assert.ok(Math.abs(first.delta - 0.005) < 1e-9);
    near(frame().delta, 0.016);
  });

  test("still steps wait while something is on its way, and play does not", () => {
    setGameFrozen(true);
    holdStillSteps(true);
    requestStillStep();
    settleStanding(false);
    for (let i = 0; i < 3; i += 1) assert.equal(frame(33).kind, "standing");
    assert.equal(stillStep.hands, 0);
    holdStillSteps(false);
    for (let i = 0; i < 24; i += 1) assert.equal(frame(33).kind, "still", "none of them is lost");
    assert.equal(frame(33).kind, "standing");
    holdStillSteps(true);
    setGameFrozen(false);
    assert.equal(frame(5).kind, "live");
    holdStillSteps(false);
  });

  test("several pauses, also without a live frame in between, add nothing", () => {
    const last = frame().at;
    for (let i = 0; i < 6; i += 1) {
      real += 7;
      setGameFrozen(true);
      frame(400);
      setGameFrozen(false);
    }
    const next = frame(10);
    assert.equal(next.at, last + 10);
    assert.ok(Math.abs(next.delta - 0.01) < 1e-9);
  });

  test("a still step takes no time and shows the time of the last live frame", () => {
    const last = frame().at;
    // A key press after it: its time is later than the frame's.
    real += 6;
    const pressed = gameNow();
    setGameFrozen(true);
    requestStillStep();
    assert.deepEqual(frame(), { kind: "still", at: last, delta: 0 });
    assert.equal(frame().kind, "standing");
    assert.equal(gameNow(), pressed);
  });

  test("what was asked for in play is not done in the pause, and settling ends with it", () => {
    requestStillStep();
    settleStanding(true);
    frame();
    setGameFrozen(true);
    assert.equal(frame().kind, "standing");
    settleStanding(false);
    assert.equal(frame().kind, "still");
    assert.ok(stillStep.hands > 0 && stillStep.player === 0);
    settleStanding(true);
    frame();
    assert.ok(stillStep.player > 0);
    setGameFrozen(false);
    assert.equal(frame().kind, "live");
    assert.deepEqual({ ...stillStep }, { hands: 0, player: 0 });
    setGameFrozen(true);
    assert.equal(frame().kind, "standing");
  });

  test("settling comes to an end by itself", () => {
    setGameFrozen(true);
    settleStanding(false);
    let steps = 0;
    while (frame().kind === "still") steps += 1;
    assert.ok(steps > 10 && steps < 60);
  });
});
