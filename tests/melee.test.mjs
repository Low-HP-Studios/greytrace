// The rules of a hit with the hand: the same at every frame rate, nothing lost and nothing twice.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { BLOWS_START_AGAIN_MS, getMeleeRow, KNIFE_EARLY_PRESS_MS, MELEE, EARLY_PRESS_MS, LET_GO_MS } = await loadModule("/src/game/melee/melee-data.ts");
const { PunchMotion } = await loadModule("/src/game/anim/punch.ts");
const RATES = [30, 60, 144, 200];
const EMPTY = { armed: false, free: true, inAir: false };
const GUN = { ...EMPTY, armed: true };
const AIR = { ...EMPTY, inAir: true };

/**
 * Plays `keys` ([ms, what to do]) at a frame rate, each at its own time before the frame that finds it, and
 * notes what comes of it. `at(ms)` says what the player has and does; `meets(ms)` whether the fist meets somebody.
 */
function play(rate, keys, { until = 3000, at = () => EMPTY, meets = () => false } = {}) {
  const melee = new Melee();
  const out = { melee, punches: [], phases: [] };
  const waiting = [...keys];
  const step = 1000 / rate;
  // Not on a round number, so that no key lies on a frame.
  for (let now = 3.7; now < until; now += step) {
    while (waiting.length > 0 && waiting[0][0] <= now) {
      const [ms, act] = waiting.shift();
      act(melee, ms);
    }
    let landedAt = null;
    melee.step(at(now), now, (ms, last) => {
      const met = meets(ms);
      if (met || last) landedAt = ms;
      return met;
    });
    const { view } = melee;
    if (melee.started) {
      out.punches.push({ at: melee.startedAt, seen: now, hand: view.hand, kind: view.kind, lands: null, hits: false });
    }
    const punch = out.punches.at(-1);
    if (melee.landed) {
      assert.equal(punch.lands, null, "a punch lands once");
      punch.lands = landedAt - melee.startedAt;
      punch.hits = meets(landedAt);
      assert.ok(now - landedAt < step + 10, "told in the frame it happens in");
    }
    out.phases.push({ now, active: view.active, phase: view.phase, share: view.share });
  }
  return out;
}
const press = (melee, ms) => melee.press(ms);
const down = (melee, ms) => { melee.press(ms); melee.hold(true); };
const up = (melee) => melee.hold(false);
const near = (value, wanted, within = 0.01) => assert.ok(Math.abs(value - wanted) <= within, `${value}, not ${wanted}`);

describe("a hit with the hand", () => {
  test("after a cut with the knife the next run starts as the first one did, in the picture too", () => {
    const first = structuredClone(new Melee().view);
    for (const weight of ["light", "heavy"]) {
      for (const situation of [EMPTY, AIR]) {
        const { melee } = play(60, [[100, (it, ms) => { it.inEmptyHand = "fantail"; it.press(ms, weight); }]], { until: 400, at: () => situation });
        assert.equal(melee.view.item, "fantail");
        melee.reset();
        for (const key of ["active", "item", "row", "hand", "blow"]) assert.equal(melee.view[key], first[key], key);
        const body = new PunchMotion();
        const frame = { far: 0, low: 0, inAir: false, empty: true, carried: true, knife: true, dash: 0, sliding: false };
        body.step(melee.view, getMeleeRow(melee.view.row), frame, 1 / 60);
        assert.ok(Number.isFinite(body.cue.chestYaw));
      }
    }
  });

  for (const rate of RATES) {
    test(`one press: out, there, and back at its times, ${rate} frames a second`, () => {
      const { punches, phases } = play(rate, [[500, press]], { meets: () => true });
      assert.equal(punches.length, 1);
      near(punches[0].at, 500);
      near(punches[0].lands, MELEE.punch.landMs);
      const shown = phases.filter(({ active }) => active);
      assert.ok(shown.every(({ share }) => share === 1));
      assert.ok(shown.every(({ phase }, i) => i === 0 || phase > shown[i - 1].phase));
      near(shown.at(-1).now, 500 + MELEE.punch.wholeMs, 1000 / rate);
    });

    test(`held with empty hands: left, right, left, at the even pace, ${rate} frames a second`, () => {
      const { punches } = play(rate, [[500, down], [500 + MELEE.punch.nextMs * 3 + 40, up]]);
      assert.deepEqual(punches.map(({ hand }) => hand), ["left", "right", "left", "right"]);
      punches.forEach(({ at }, i) => near(at, 500 + i * MELEE.punch.nextMs));
    });

    test(`with a gun it is always the left hand, and a held trigger is the gun's, ${rate} frames a second`, () => {
      const { punches } = play(rate, [[500, down], [1200, press], [1800, press]], { at: () => GUN });
      assert.deepEqual(punches.map(({ hand }) => hand), ["left", "left", "left"]);
      assert.deepEqual(punches.map(({ at }) => at), [500, 1200, 1800]);
    });

    test(`an early press waits, one that is too early does not, ${rate} frames a second`, () => {
      const frame = 1000 / rate;
      const next = 500 + MELEE.punch.nextMs;
      const waits = play(rate, [[500, press], [next - EARLY_PRESS_MS + 5, press]]);
      assert.equal(waits.punches.length, 2);
      near(waits.punches[1].at, next);
      const gone = play(rate, [[500, press], [next - EARLY_PRESS_MS - frame - 5, press]]);
      assert.equal(gone.punches.length, 1);
    });

    test(`a flying hit: the right fist, its own times, one in each jump, ${rate} frames a second`, () => {
      const jumps = (ms) => ({ ...EMPTY, inAir: (ms > 400 && ms < 1500) || (ms > 1700 && ms < 2600) });
      const { punches } = play(rate, [[500, press], [900, press], [1240, press], [1320, press], [1900, press]], { at: jumps, meets: () => true });
      assert.deepEqual(punches.map(({ kind, hand }) => [kind, hand]), [["flying", "right"], ["flying", "right"]]);
      near(punches[1].at, 1900);
      for (const { lands } of punches) near(lands, MELEE.flying.landMs);
    });

    test(`a flying hit still lands just after his feet are down, and not later, ${rate} frames a second`, () => {
      const lands = (downMs) => play(rate, [[500, press]], { at: (ms) => (ms < downMs ? AIR : EMPTY), meets: () => true }).punches[0].lands;
      near(lands(500 + MELEE.flying.landMs - 60), MELEE.flying.landMs);
      assert.equal(lands(500 + MELEE.flying.landMs - 101 - 1000 / rate), null);
    });

    test(`the fist meets somebody who comes into it while it is out, and nobody after that, ${rate} frames a second`, () => {
      const { landMs, openMs } = MELEE.punch;
      const hits = (from) => play(rate, [[500, press]], { meets: (ms) => ms >= 500 + from }).punches[0];
      const late = hits(landMs + 15);
      assert.ok(late.hits);
      near(late.lands, landMs + 20);
      const never = hits(landMs + openMs + 1);
      assert.ok(!never.hits);
      near(never.lands, landMs + openMs);
    });
  }

  describe("a knife in the empty hand", () => {
    const knife = (melee) => { melee.inEmptyHand = "fantail"; };
    for (const rate of RATES) {
      test(`the right hand, its own times, and its strikes in turn, ${rate} frames a second`, () => {
        const told = [];
        const { punches } = play(rate, [[0, knife], [500, down], [500 + MELEE.knife.nextMs * 3 + 40, up]], {
          meets: () => true, at: () => EMPTY, until: 4000,
        });
        assert.deepEqual(punches.map(({ hand }) => hand), ["right", "right", "right", "right"]);
        punches.forEach(({ at, lands }, i) => {
          near(at, 500 + i * MELEE.knife.nextMs);
          near(lands, MELEE.knife.landMs);
        });
        const melee = new Melee();
        knife(melee);
        const step = 1000 / rate;
        const strike = (ms, situation = EMPTY) => {
          melee.press(ms);
          melee.step(situation, ms, () => true);
          assert.ok(melee.started);
          told.push(melee.view.blow);
          let now = ms;
          for (; now < ms + Math.max(MELEE.flying.nextMs, MELEE.knife.nextMs); now += step) melee.step(EMPTY, now, () => true);
          return now;
        };
        let now = 1000;
        for (let i = 0; i < 4; i += 1) now = strike(now);
        now = strike(now + BLOWS_START_AGAIN_MS + 50);
        now = strike(now, AIR);
        strike(now);
        assert.deepEqual(told, ["slash", "back", "stab", "slash", "slash", "flying", "slash"]);
      });
    }

    test("only the times of those on the ground are its own: all else is the fist's row, also once that is tuned", () => {
      const row = getMeleeRow("knife");
      assert.equal(getMeleeRow("knife"), row, "the same object every time");
      const { head, landMs, openMs, wholeMs, nextMs } = MELEE.punch;
      assert.deepEqual([landMs, openMs, wholeMs, nextMs], [110, 30, 390, 400], "the fist keeps its times");
      for (const key of ["head", "body", "leg", "reach", "fireMs"]) assert.equal(row[key], MELEE.punch[key]);
      for (const key of ["landMs", "openMs", "wholeMs", "nextMs"]) assert.equal(row[key], MELEE.knife[key]);
      assert.ok(row.landMs >= 260 && row.landMs <= 300 && row.nextMs >= 760 && row.nextMs <= 850, "slow enough to be seen");
      const big = getMeleeRow("knifeHeavy");
      for (const key of ["head", "body", "leg", "reach", "fireMs"]) assert.equal(big[key], MELEE.heavy[key]);
      for (const key of ["landMs", "openMs", "wholeMs", "nextMs"]) assert.equal(big[key], MELEE.knifeHeavy[key]);
      assert.deepEqual([MELEE.heavy.landMs, MELEE.heavy.nextMs], [320, 900], "the fist's heavy one keeps its times");
      assert.ok(big.landMs >= 380 && big.landMs <= 450 && big.nextMs >= 1100 && big.nextMs <= 1200);
      MELEE.punch.head = 77;
      try {
        assert.equal(row.head, 77);
      } finally {
        MELEE.punch.head = head;
      }
      const rows = (item, weight, situation) => {
        const melee = new Melee();
        melee.inEmptyHand = item;
        melee.press(1000, weight);
        melee.step(situation, 1000, () => true);
        assert.equal(melee.row, getMeleeRow(melee.view.row));
        return melee.view.row;
      };
      assert.deepEqual([EMPTY, AIR].flatMap((situation) => ["light", "heavy"].map((weight) => rows("fantail", weight, situation))), ["knife", "knifeHeavy", "flying", "flyingHeavy"]);
      assert.deepEqual([EMPTY, AIR].flatMap((situation) => ["light", "heavy"].map((weight) => rows("fists", weight, situation))), ["punch", "heavy", "flying", "flyingHeavy"]);
      assert.equal(rows("fantail", "light", GUN), "punch", "beside a gun it is the fist");
    });

    test("every heavy one on the ground is the big slash, whatever came before it, and in the air it is the claw from above", () => {
      const melee = new Melee();
      knife(melee);
      const strike = (ms, situation, weight = "heavy") => {
        melee.press(ms, weight);
        melee.step(situation, ms, () => true);
        assert.ok(melee.started);
        assert.equal(melee.view.hand, "right");
        const { blow, row } = melee.view;
        // Decided at the press: what he does after it changes nothing.
        for (let now = ms; now < ms + MELEE.knifeHeavy.nextMs; now += 10) {
          melee.step(EMPTY, now, () => true);
          if (melee.view.active) assert.equal(melee.view.blow, blow);
        }
        return `${blow} ${row}`;
      };
      const next = MELEE.knifeHeavy.nextMs + 20;
      const told = [];
      let now = 1000;
      for (const situation of [EMPTY, EMPTY, EMPTY, AIR, EMPTY]) {
        told.push(strike(now, situation));
        now += next;
      }
      assert.deepEqual(told, ["hook knifeHeavy", "hook knifeHeavy", "hook knifeHeavy", "talon flyingHeavy", "hook knifeHeavy"]);
      assert.equal(strike(now, EMPTY, "light"), "slash knife");
      assert.equal(strike(now + BLOWS_START_AGAIN_MS + next * 2, EMPTY), "hook knifeHeavy", "after a rest too");
    });

    for (const rate of RATES) {
      test(`clicked again while it is on its way home, the next one comes without a gap, ${rate} frames a second`, () => {
        const { nextMs } = MELEE.knife;
        const early = nextMs - KNIFE_EARLY_PRESS_MS + 5;
        assert.ok(KNIFE_EARLY_PRESS_MS > EARLY_PRESS_MS);
        const { punches } = play(rate, [[0, knife], [500, press], [500 + early, press], [500 + nextMs + early, press]]);
        assert.equal(punches.length, 3);
        punches.forEach(({ at }, i) => near(at, 500 + i * nextMs));
        // One in the middle of the strike is no order for the next.
        assert.equal(play(rate, [[0, knife], [500, press], [500 + nextMs - KNIFE_EARLY_PRESS_MS - 60, press]]).punches.length, 1);
        // A fist forgets as early as ever.
        assert.equal(play(rate, [[500, press], [500 + MELEE.punch.nextMs - EARLY_PRESS_MS - 50, press]]).punches.length, 1);
      });
    }

    test("whoever draws it hears that the next one is asked for, by a click that waits or by a held button, and only then", () => {
      const melee = new Melee();
      knife(melee);
      const { nextMs } = MELEE.knife;
      const step = (from, to) => {
        const told = new Set();
        for (let now = from; now < to; now += 5) {
          melee.step(EMPTY, now, () => false);
          told.add(melee.view.follows);
        }
        return [...told];
      };
      melee.press(1000);
      const again = 1000 + nextMs - 170;
      assert.deepEqual(step(1000, again), [false]);
      melee.press(again);
      assert.deepEqual(step(again, 1000 + nextMs), [true]);
      assert.deepEqual(step(1000 + nextMs, 1000 + nextMs + 300), [false]);
      melee.hold(true);
      assert.deepEqual(step(1000 + nextMs + 300, 1000 + nextMs * 3), [true]);
      melee.hold(false);
      assert.deepEqual(step(1000 + nextMs * 3, 1000 + nextMs * 5), [false]);
    });

    test("beside a gun it is the left fist, and the fists start with the left one after it", () => {
      const melee = new Melee();
      knife(melee);
      const at = (ms, situation) => {
        melee.step(situation, ms - 1, () => true);
        melee.press(ms);
        melee.step(situation, ms, () => true);
        return [melee.view.item, melee.view.hand];
      };
      assert.deepEqual(at(5000, EMPTY), ["fantail", "right"]);
      assert.deepEqual(at(6000, GUN), ["fists", "left"]);
      assert.deepEqual(at(7000, EMPTY), ["fantail", "right"]);
      melee.inEmptyHand = "fists";
      assert.deepEqual(at(7900, EMPTY), ["fists", "left"]);
      melee.reset();
      assert.equal(melee.view.item, "fists");
    });
  });

  test("a hand that is not free: the press waits a moment, and a punch under way ends", () => {
    const busyUntil = (end) => (ms) => ({ ...EMPTY, free: ms > end });
    assert.equal(play(60, [[500, press]], { at: busyUntil(600) }).punches.length, 1);
    assert.ok(play(60, [[500, press]], { at: busyUntil(600) }).punches[0].at > 600, "it starts when the hand is free");
    assert.equal(play(60, [[500, press]], { at: busyUntil(700) }).punches.length, 0);
    const cut = play(60, [[500, press]], { at: (ms) => ({ ...EMPTY, free: ms < 560 }), meets: () => true });
    assert.equal(cut.punches[0].lands, null);
    assert.ok(!cut.phases.some(({ now, active }) => active && now > 560 + LET_GO_MS + 34));
  });

  test("dropped: it never lands, nothing waits, and a held button starts nothing", () => {
    const { punches } = play(60, [[500, down], [600, (melee, ms) => melee.drop(ms)]], { meets: () => true });
    assert.equal(punches.length, 1);
    assert.equal(punches[0].lands, null);
  });

  test("a held button does not go on in the same jump, and does on the ground", () => {
    const { punches } = play(60, [[500, down]], { at: (ms) => ({ ...EMPTY, inAir: ms > 400 && ms < 2000 }), until: 2300 });
    assert.deepEqual(punches.map(({ kind }) => kind), ["flying", "punch"]);
    assert.ok(punches[1].at >= 2000);
  });

  test("the gun waits for the hand only while a punch has it", () => {
    const melee = new Melee();
    const look = () => true;
    melee.press(1000);
    melee.step(GUN, 1000, look);
    assert.ok(melee.holdsGunFire(1000 + MELEE.punch.fireMs - 1));
    assert.ok(!melee.holdsGunFire(1000 + MELEE.punch.fireMs));
    melee.drop(1010);
    assert.ok(!melee.holdsGunFire(1020));
  });

  test("after a rest the left hand begins again, and after a flying hit too", () => {
    const { punches } = play(60, [[500, press], [2000, press]]);
    assert.deepEqual(punches.map(({ hand }) => hand), ["left", "left"]);
    const flown = play(60, [[500, press], [1300, press]], { at: (ms) => (ms < 900 ? AIR : EMPTY) });
    assert.deepEqual(flown.punches.map(({ hand }) => hand), ["right", "left"]);
  });

  test("the numbers are read at each use", () => {
    const { landMs } = MELEE.punch;
    MELEE.punch.landMs = 200;
    try {
      near(play(60, [[500, press]], { meets: () => true }).punches[0].lands, 200);
    } finally {
      MELEE.punch.landMs = landMs;
    }
  });
});
