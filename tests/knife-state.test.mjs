// What the knife in the empty hand does, and what cuts what.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { HITS_STAY_MS, KnifeCount, KnifeState, RARE_LOOK } = await loadModule("/src/game/melee/knife-state.ts");
const TIMES = { comingMs: 400, goingMs: 170, lookMs: 2000, rareLookMs: 3000 };
const REST = { active: false, item: "rigger", serial: 0 };
const EMPTY = { model: "there", empty: true, busy: false, strike: REST };
const GUN = { ...EMPTY, empty: false };
const strike = (serial, item = "rigger") => ({ ...EMPTY, strike: { active: true, item, serial } });

/** Steps at 60 a second up to `until`; `at(ms)` says how things are, `ask` when the key is pressed. */
function run(state, at, until, { from = 0, ask = [], rate = 60 } = {}) {
  const seen = [];
  const keys = [...ask];
  for (let now = from; now <= until; now += 1000 / rate) {
    if (keys.length > 0 && keys[0] <= now) {
      keys.shift();
      state.ask();
    }
    state.step(at(now), now);
    if (state.began) seen.push(`${state.view.doing} ${Math.round(now)}`);
  }
  return seen.map((one) => one.split(" ")[0]);
}
const calm = () => 0.5;

describe("the knife in the empty hand", () => {
  test("nothing happens without one", () => {
    const state = new KnifeState(TIMES, calm);
    assert.deepEqual(run(state, () => ({ ...EMPTY, model: "none" }), 3000, { ask: [500] }), []);
    assert.equal(state.view.doing, "away");
  });
  test("it comes when the hands are empty and goes when a gun comes", () => {
    for (const rate of [30, 60, 144, 200]) {
      const state = new KnifeState(TIMES, calm);
      assert.deepEqual(run(state, (now) => (now < 100 ? GUN : now < 1500 ? EMPTY : GUN), 3000, { rate }), ["coming", "held", "going", "away"]);
    }
  });
  test("a strike cuts the draw at once, and every strike is a new motion", () => {
    const state = new KnifeState(TIMES, calm);
    state.step(EMPTY, 0);
    state.step(strike(1), 50);
    assert.equal(state.view.doing, "striking");
    assert.equal(state.view.cut, true);
    const { serial } = state.view;
    state.step(strike(1), 200);
    assert.equal(state.view.serial, serial);
    state.step(strike(2), 400);
    assert.equal(state.view.serial, serial + 1);
    state.step(EMPTY, 900);
    assert.equal(state.view.doing, "held");
  });
  test("the left fist beside a gun is none of its strikes", () => {
    const state = new KnifeState(TIMES, calm);
    state.step({ ...GUN, strike: { active: true, item: "fists", serial: 4 } }, 0);
    assert.equal(state.view.doing, "away");
  });
  test("a gun cuts whatever it does, and the hands empty again bring it back", () => {
    for (const before of [() => EMPTY, () => strike(1)]) {
      const state = new KnifeState(TIMES, calm);
      state.step(before(), 0);
      state.step(GUN, 60);
      assert.equal(state.view.doing, "going");
      state.step(EMPTY, 100);
      assert.equal(state.view.doing, "coming");
    }
  });
  test("a look at it waits for the draw, ends by itself, and by whatever goes before it", () => {
    assert.deepEqual(run(new KnifeState(TIMES, calm), () => EMPTY, 3000, { ask: [100] }), ["coming", "looking", "held"]);
    assert.deepEqual(run(new KnifeState(TIMES, calm), (now) => (now > 900 && now < 1000 ? { ...EMPTY, busy: true } : EMPTY), 1500, { ask: [600] }), ["coming", "held", "looking", "held"]);
    // Asked for in a sprint or with a gun it is forgotten.
    assert.deepEqual(run(new KnifeState(TIMES, calm), (now) => ({ ...EMPTY, busy: now > 500 && now < 900 }), 2000, { ask: [700] }), ["coming", "held"]);
    assert.deepEqual(run(new KnifeState(TIMES, calm), (now) => (now < 500 ? GUN : EMPTY), 2000, { ask: [200] }), ["coming", "held"]);
  });
  test("about one look in twelve is the other one", () => {
    let i = 0;
    const even = () => ((i += 1) % 1200) / 1200;
    const state = new KnifeState(TIMES, even);
    let now = 0;
    let rare = 0;
    state.step(EMPTY, now);
    state.step(EMPTY, (now += 500));
    for (let n = 0; n < 1200; n += 1) {
      state.ask();
      state.step(EMPTY, (now += 16));
      assert.equal(state.view.doing, "looking");
      if (state.view.rare) rare += 1;
      state.step(EMPTY, (now += 5000));
    }
    assert.ok(Math.abs(rare - 1200 / RARE_LOOK) < 30, `${rare}`);
  });
  test("while it cannot be drawn yet everything stands", () => {
    const state = new KnifeState(TIMES, calm);
    state.step(EMPTY, 0);
    state.step({ ...EMPTY, model: "loading" }, 100);
    assert.equal(state.view.doing, "coming");
    state.step({ ...EMPTY, model: "none" }, 200);
    assert.equal(state.view.doing, "away");
  });
});

describe("the hits on its bars", () => {
  test("each one lights another bar, a kill takes them all, and a rest forgets them", () => {
    const count = new KnifeCount();
    assert.equal(count.hits(0), 0);
    assert.equal(count.sinceKill(0), null);
    count.struck(false, 100);
    count.struck(false, 700);
    assert.equal(count.hits(701), 2);
    assert.equal(count.hits(700 + HITS_STAY_MS), 0);
    count.struck(false, 9000);
    count.struck(true, 9500);
    assert.equal(count.hits(9501), 0);
    assert.equal(count.sinceKill(9600), 100);
    count.struck(false, 9900);
    assert.equal(count.hits(9900), 1);
    count.reset();
    assert.equal(count.sinceKill(9900), null);
  });
});
