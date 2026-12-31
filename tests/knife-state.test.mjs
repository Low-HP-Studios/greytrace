// What the knife in the empty hand does, and what cuts what.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { HITS_STAY_MS, KnifeCount, KnifeState } = await loadModule("/src/game/melee/knife-state.ts");
const REST = { active: false, item: "fantail", serial: 0 };
const EMPTY = { model: "there", empty: true, busy: false, strike: REST };
const GUN = { ...EMPTY, empty: false };
const strike = (serial, item = "fantail") => ({ ...EMPTY, strike: { active: true, item, serial } });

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
    const state = new KnifeState(calm);
    assert.deepEqual(run(state, () => ({ ...EMPTY, model: "none" }), 3000, { ask: [500] }), []);
    assert.equal(state.view.doing, "away");
  });
  test("it comes when the hands are empty and goes when a gun comes", () => {
    for (const rate of [30, 60, 144, 200]) {
      const state = new KnifeState(calm);
      assert.deepEqual(run(state, (now) => (now < 100 ? GUN : now < 1500 ? EMPTY : GUN), 3000, { rate }), ["coming", "held", "going", "away"]);
    }
  });
  test("a strike cuts the draw at once, and every strike is a new motion", () => {
    const state = new KnifeState(calm);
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
    const state = new KnifeState(calm);
    state.step({ ...GUN, strike: { active: true, item: "fists", serial: 4 } }, 0);
    assert.equal(state.view.doing, "away");
  });
  test("a gun cuts whatever it does, and the hands empty again bring it back", () => {
    for (const before of [() => EMPTY, () => strike(1)]) {
      const state = new KnifeState(calm);
      state.step(before(), 0);
      state.step(GUN, 60);
      assert.equal(state.view.doing, "going");
      state.step(EMPTY, 100);
      assert.equal(state.view.doing, "coming");
    }
  });
  test("a trick waits for the draw, ends by itself, and by whatever goes before it", () => {
    assert.deepEqual(run(new KnifeState(calm), () => EMPTY, 3000, { ask: [100] }), ["coming", "looking", "held"]);
    assert.deepEqual(run(new KnifeState(calm), (now) => (now > 1100 && now < 1200 ? { ...EMPTY, busy: true } : EMPTY), 1700, { ask: [900] }), ["coming", "held", "looking", "held"]);
    // Asked for early in a climb, or with a gun, it is forgotten.
    assert.deepEqual(run(new KnifeState(calm), (now) => ({ ...EMPTY, busy: now > 500 && now < 1700 }), 2500, { ask: [700] }), ["coming", "held"]);
    assert.deepEqual(run(new KnifeState(calm), (now) => (now < 500 ? GUN : EMPTY), 2000, { ask: [200] }), ["coming", "held"]);
  });
  test("pressed in the draw it is a short trick, from rest a long look by turns, and pressed in that a short one at once", () => {
    const state = new KnifeState(calm);
    const seen = [];
    let now = 0;
    const go = (ms) => {
      for (const until = now + ms; now < until; now += 1000 / 60) {
        state.step(EMPTY, now);
        if (state.began && state.view.doing === "looking") seen.push(state.view.trick);
      }
    };
    go(100);
    state.ask();
    go(5000);
    for (let i = 0; i < 4; i += 1) {
      state.ask();
      go(13000);
    }
    assert.deepEqual(seen, ["wheel", "turnOver", "chain", "bothHands", "turnOver"]);
    state.ask();
    go(700);
    state.ask();
    go(500);
    state.ask();
    go(3000);
    assert.deepEqual(seen.slice(5), ["chain", "snap", "toss"]);
    // Quick ones send it round the finger, and a look that had only begun is still the next one.
    state.ask();
    go(140);
    state.ask();
    go(3000);
    state.ask();
    go(400);
    assert.deepEqual(seen.slice(8), ["bothHands", "spin", "bothHands"]);
  });
  test("looks, tricks and the spin go on whatever his feet do, and begin there too; a climb ends them all", () => {
    const he = { sprinting: false, inAir: false, sliding: false, crouched: false, speed: 0 };
    for (const stance of [{ speed: 8.5, sprinting: true }, { speed: 4, inAir: true }, { speed: 8, sliding: true }, { speed: 4 }, { speed: 1, crouched: true }]) {
      for (const ask of [[1500], [1500, 2100], [1500, 1700, 1900, 2100]]) {
        const goes = (state) => run(state, (now) => ({ ...EMPTY, stance: now < 1600 ? he : { ...he, ...stance } }), 2250, { ask });
        const stands = (state) => run(state, () => ({ ...EMPTY, stance: he }), 2250, { ask });
        const [moving, still] = [new KnifeState(calm), new KnifeState(calm)];
        assert.deepEqual(goes(moving), stands(still), JSON.stringify(stance));
        assert.equal(moving.view.doing, "looking");
        assert.equal(moving.view.trick, still.view.trick);
        assert.equal(moving.view.ms, still.view.ms);
        moving.step({ ...EMPTY, busy: true, stance: { ...he, ...stance } }, 2260);
        assert.equal(moving.view.doing, "held", "a climb");
      }
      const state = new KnifeState(calm);
      assert.deepEqual(run(state, () => ({ ...EMPTY, stance: { ...he, ...stance } }), 2000, { ask: [1500] }), ["coming", "held", "looking"]);
    }
  });
  test("while he only stands the hand plays by itself: at uneven times, never the same twice, and it ends with the first step", () => {
    let n = 0.3;
    const state = new KnifeState(() => (n = (n * 9301 + 0.4929) % 1));
    const still = { sprinting: false, inAir: false, sliding: false, crouched: true, speed: 0 };
    const got = [];
    for (let now = 0; now < 200000; now += 1000 / 60) {
      state.step({ ...EMPTY, stance: still }, now);
      if (state.began && state.view.doing === "looking") got.push([state.view.trick, now]);
    }
    assert.ok(got.length > 12 && got.length < 30, `${got.length}`);
    const waits = got.slice(1).map(([, at], i) => at - got[i][1]);
    assert.ok(Math.min(...waits) > 6000 && Math.max(...waits) < 16000 && Math.max(...waits) - Math.min(...waits) > 3000);
    got.slice(1).forEach(([play], i) => assert.notEqual(play, got[i][0]));
    assert.equal(new Set(got.map(([play]) => play)).size, 3);
    // A step ends it in the same frame, and while he goes there is none.
    const from = 200000;
    let now = from;
    while (state.view.doing !== "looking") state.step({ ...EMPTY, stance: still }, now += 1000 / 60);
    state.step({ ...EMPTY, stance: { ...still, speed: 2 } }, now += 1000 / 60);
    assert.equal(state.view.doing, "held");
    for (const until = now + 40000; now < until;) {
      state.step({ ...EMPTY, stance: { ...still, speed: 2 } }, now += 1000 / 60);
      assert.equal(state.view.doing, "held");
    }
  });
  test("two long draws by turns, the first one always the same, and the short one keeps its place", () => {
    const state = new KnifeState(calm);
    const ways = [];
    run(state, (now) => {
      if (state.began && state.view.doing === "coming") ways.push(state.view.short ? "short" : state.view.other ? "other" : "first");
      const t = now % 15000;
      return t < 4000 || (t > 4500 && t < 5000 && now > 20000) ? EMPTY : GUN;
    }, 62000);
    assert.deepEqual(ways, ["first", "other", "first", "short", "other", "short", "first"]);
  });
  test("while it cannot be drawn yet everything stands", () => {
    const state = new KnifeState(calm);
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
