// The left thumb (src/sim/input/touch/thumb-stick.ts) with the numbers of the game and the real movement.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass, MM } from "./made-glass.mjs";

const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const X = 150;
const Y = 270;
const speedOf = ({ sim }) => sim.view.speed;

/** The thumb at (x, y) mm from where it landed, up positive. */
const thumb = (made, x, y) => made.move(1, X + x * MM, Y - y * MM);

test("stick: it stands where the thumb lands, still in the middle, then the jog by the way", () => {
  const made = makeGlass();
  made.down(1, X, Y);
  made.pass(100);
  assert.equal(speedOf(made), 0);
  thumb(made, 1.2, 0);
  made.pass(200);
  assert.equal(speedOf(made), 0);
  thumb(made, 0, 3);
  made.pass(600);
  const slow = speedOf(made);
  thumb(made, 0, TOUCH.full);
  made.pass(600);
  assert.ok(slow > 1 && slow < 4, `${slow}`);
  assert.ok(Math.abs(speedOf(made) - MOVE.jog) < 0.01);
  thumb(made, -8, 0);
  made.pass(600);
  assert.ok(Math.abs(speedOf(made) - MOVE.jog * MOVE.sideShare) < 0.01);
  made.up(1);
  made.pass(300);
  assert.equal(speedOf(made), 0);
});

test("stick: up past the rim sprints within 50 degrees, stays until 60, ends below the rim after a moment", () => {
  const made = makeGlass();
  const at = (angle, out) => {
    thumb(made, Math.sin((angle * Math.PI) / 180) * out, Math.cos((angle * Math.PI) / 180) * out);
    made.pass(200);
    return made.hands.held("sprint");
  };
  made.down(1, X, Y);
  assert.equal(at(0, 11), false);
  assert.equal(at(54, 13), false);
  assert.equal(at(45, 13), true);
  assert.equal(at(57, 13), true);
  // Between the two the movement gets 50 degrees, or its sprint would come and go.
  made.pass(400);
  assert.ok(speedOf(made) > 8.4, `${speedOf(made)}`);
  assert.equal(at(65, 13), false);
  assert.equal(at(0, 13), true);
  assert.equal(at(0, 10.6), true);
  assert.equal(at(0, 9), false);
});

test("stick: lifted far up the sprint stays, and a thumb that moves, a tap or the sight ends it", () => {
  const locked = () => {
    const made = makeGlass();
    made.down(1, X, Y);
    thumb(made, 1, 16);
    made.pass(700);
    made.up(1);
    made.pass(700);
    assert.ok(made.glass.stick.locked && speedOf(made) > 8.55, `${speedOf(made)}`);
    return made;
  };
  const back = locked();
  back.down(1, X, Y);
  back.pass(200);
  assert.ok(speedOf(back) > 8.55, "a thumb that only comes back changes nothing");
  thumb(back, 0, -8);
  back.pass(600);
  assert.ok(!back.hands.held("sprint") && back.sim.view.vz > 0);

  const tapped = locked();
  tapped.down(1, X, Y);
  tapped.pass(60);
  tapped.up(1);
  tapped.pass(400);
  assert.equal(speedOf(tapped), 0);

  const aimed = locked();
  aimed.pass(200, (_, seen) => { seen.aims = true; });
  assert.ok(!aimed.glass.stick.locked && speedOf(aimed) < 0.1);
});

test("stick: lifted before that, or to the side, or with the sight up, nothing stays", () => {
  for (const [x, y, aims] of [[0, 13, false], [12, 15, false], [0, 16.5, true]]) {
    const made = makeGlass();
    made.down(1, X, Y);
    thumb(made, x, y);
    made.pass(200, (_, seen) => { seen.aims = aims; });
    made.up(1);
    made.pass(300);
    assert.ok(!made.glass.stick.locked && speedOf(made) === 0, `${x} ${y} ${aims}`);
  }
});

test("stick: it comes along with a thumb that goes further, so the way back is short", () => {
  const made = makeGlass();
  made.down(1, X, Y);
  thumb(made, 0, 30);
  thumb(made, 0, 24);
  made.pass(200);
  assert.ok(Math.abs(made.glass.stick.outUp / MM - 11) < 0.01, `${made.glass.stick.outUp / MM}`);
});

test("stick: a second finger on its side does nothing", () => {
  const made = makeGlass();
  made.down(1, X, Y);
  thumb(made, 0, 8);
  made.down(2, 250, 100);
  made.move(2, 250, 300);
  made.up(2);
  made.pass(400);
  assert.ok(Math.abs(speedOf(made) - MOVE.jog) < 0.01);
});

/** Runs, jumps and pushes the thumb over to the right within 60 ms, straight or round the rim; events every `every` ms. */
function turnInAir({ fps, every, round, late = 0 }) {
  const made = makeGlass({ fps });
  made.down(1, X, Y);
  thumb(made, 0, 8);
  made.pass(500);
  made.hands.press("touch", "jump", 50_000 + made.ms);
  made.hands.release("touch", "jump", 50_000 + made.ms);
  made.pass(50);
  for (let ms = 0; ms <= 60; ms += every) {
    const share = Math.min(1, ms / 60);
    const angle = (share * Math.PI) / 2;
    if (round) thumb(made, Math.sin(angle) * 8, Math.cos(angle) * 8);
    else thumb(made, 8 * share, 8 * (1 - share));
    made.pass(every);
  }
  // The finger trembles a little and rests.
  for (let i = 0; i < 6; i += 1) {
    thumb(made, 8, i % 2 === 0 ? 0.05 : -0.05);
    made.pass(every + (i === 1 ? late : 0));
  }
  made.pass(200);
  const turns = made.moves.filter(({ type }) => type === "airTurned");
  const { vx, vz } = made.sim.view;
  return { turns: turns.length, angle: (Math.atan2(vx, -vz) * 180) / Math.PI };
}

test("stick: a push to the side in the air turns him, once, the same at every frame rate and kind of glass", () => {
  for (const round of [false, true]) {
    for (const fps of [30, 60, 120, 144]) {
      for (const every of [4, 8, 16]) {
        const { turns, angle } = turnInAir({ fps, every, round, late: 8 });
        assert.equal(turns, 1, `${round ? "round" : "straight"} ${fps} ${every}`);
        assert.ok(angle > 45, `${fps} ${every}: ${angle}`);
      }
    }
  }
});

test("stick: what was held on the ground is no turn in the air", () => {
  const made = makeGlass();
  made.down(1, X, Y);
  thumb(made, 6, 6);
  made.pass(500);
  made.hands.press("touch", "jump", 50_000 + made.ms);
  made.pass(500);
  assert.ok(!made.kinds().includes("airTurned"));
});
