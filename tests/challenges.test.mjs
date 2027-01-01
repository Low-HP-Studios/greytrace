import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { CHALLENGES, getChallenge, scoreRun, seedForRun } = await loadModule("/src/game/challenges/challenges.ts");
const { FIRST_SHOT_POOL, FirstShotOrder } = await loadModule("/src/game/challenges/first-shot.ts");
const {
  NO_RUN, addToTally, clearRunTally, dispatchRun, getRun, isTriggerClosed, reduceRun, runTally, subscribeRun,
} = await loadModule("/src/game/challenges/run-store.ts");
const { gameNow } = await loadModule("/src/game/game-clock.ts");
const { pressEndRun, pressHelp } = await loadModule("/src/game/scene/playground/play-actions.ts");
const { getAdvice } = await loadModule("/src/game/challenges/advice.ts");
const { PLAYGROUND_BOTS, PLAYGROUND_DRONES, RANGE_DUMMIES } = await loadModule("/src/game/scene/playground/layout.ts");
const { WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { createRandom, hashSeed } = await loadModule("/src/sim/random.ts");
const { RANGE_BOTS } = await loadModule("/src/game/scene/playground/bot-arena.ts");

const RESULT = { score: 1, kills: 1, shots: 1, hits: 1, heads: 1, bestBefore: null, usualBefore: null, last: [1], advice: "", notSaved: null };
const START = { type: "start", challenge: "strafers", gun: "forge", seed: 4 };
const play = (...events) => events.reduce(reduceRun, NO_RUN);
const UP = { type: "gunUp", nowMs: 1000 };
const GO = { type: "go", nowMs: 3400 };

describe("the state of a challenge", () => {
  test("from the count to the card", () => {
    const counting = play(START);
    assert.deepEqual([counting.phase, counting.countAt], ["countdown", null]);
    assert.equal(reduceRun(counting, GO), counting, "not before the gun is up");
    const running = play(START, UP, GO);
    assert.deepEqual([running.phase, running.startedAt], ["running", 3400]);
    assert.equal(reduceRun(running, { type: "finish", nowMs: 1, result: RESULT }), running);
    const card = play(START, UP, GO, { type: "timeUp" }, { type: "finish", nowMs: 50_000, result: RESULT });
    assert.deepEqual([card.phase, card.result, card.cardAt], ["result", RESULT, 50_000]);
  });

  test("a pause or the rack cuts the run; back comes a new count with nothing of the old one", () => {
    for (const before of [play(START), play(START, UP), play(START, UP, GO), play(START, UP, GO, { type: "timeUp" })]) {
      const cut = reduceRun(before, { type: "covered" });
      assert.deepEqual([cut.phase, cut.covered, cut.startedAt, cut.countAt], ["countdown", true, null, null]);
      assert.equal(reduceRun(cut, UP), cut);
      assert.equal(reduceRun(cut, { type: "covered" }), cut, "once");
      const back = reduceRun(cut, { type: "uncovered", gun: "viper", seed: 4, byRack: true });
      assert.deepEqual([back.phase, back.covered, back.gun], ["countdown", false, "viper"]);
      assert.ok(back.count > before.count);
    }
  });

  test("the card stays through a pause, and the rack goes on from it", () => {
    const card = play(START, UP, GO, { type: "timeUp" }, { type: "finish", nowMs: 5, result: RESULT }, { type: "covered" });
    assert.equal(card.phase, "result");
    const after = (byRack) => reduceRun(card, { type: "uncovered", gun: "pike", seed: 5, byRack });
    assert.deepEqual([after(false).phase, after(false).result], ["result", RESULT]);
    assert.deepEqual([after(true).phase, after(true).gun, after(true).seed, after(true).result], ["countdown", "pike", 5, null]);
  });

  test("random events never leave a half run behind", () => {
    const random = createRandom(11);
    const pick = (list) => list[Math.floor(random() * list.length)];
    const make = [
      () => ({ ...START, challenge: pick(CHALLENGES).id, seed: Math.floor(random() * 9) }),
      () => ({ type: "covered" }),
      () => ({ type: "uncovered", gun: pick(WEAPON_IDS), seed: 2, byRack: random() < 0.5 }),
      () => ({ type: "gunUp", nowMs: random() * 1e5 }),
      () => ({ type: "gunUp", nowMs: random() * 1e5 }),
      () => ({ type: "go", nowMs: random() * 1e5 }),
      () => ({ type: "go", nowMs: random() * 1e5 }),
      () => ({ type: "timeUp" }),
      () => ({ type: "finish", nowMs: 1, result: RESULT }),
      () => ({ type: "leftLine", nowMs: 1 }),
      () => ({ type: "end" }),
    ];
    let state = NO_RUN;
    const seen = new Set();
    for (let i = 0; i < 20_000; i += 1) {
      const event = pick(make)();
      const next = reduceRun(state, event);
      seen.add(next.phase);
      assert.equal(next.phase === "idle", next.challenge === null && next.gun === null);
      assert.equal(next.startedAt !== null, ["running", "settling", "result"].includes(next.phase), next.phase);
      assert.equal(next.result !== null, next.phase === "result");
      if (next.covered) assert.ok(["countdown", "result", "stopped"].includes(next.phase), next.phase);
      if (next.phase === "running" && state.phase !== "running") assert.equal(event.type, "go");
      if (next.phase === "result" && state.phase !== "result") assert.equal(state.phase, "settling");
      if (event.type === "end") assert.equal(next.phase, "idle");
      if (next.phase === "countdown" && state.phase !== "countdown") assert.ok(next.count > state.count);
      state = next;
    }
    assert.equal(seen.size, 6);
  });

  test("a covered run never times out into a score", () => {
    let state = play(START, UP, GO, { type: "covered" });
    for (const event of [{ type: "timeUp" }, { type: "finish", nowMs: 1, result: RESULT }, GO, { type: "leftLine", nowMs: 2 }]) {
      state = reduceRun(state, event);
    }
    assert.notEqual(state.phase, "result");
  });
});

describe("trigger and store", () => {
  afterEach(() => dispatchRun({ type: "end" }));

  test("the trigger is closed before Go, after the end and for a moment under the card", () => {
    assert.equal(isTriggerClosed(0), false);
    dispatchRun(START);
    assert.equal(isTriggerClosed(0), true);
    dispatchRun(UP);
    dispatchRun(GO);
    assert.equal(isTriggerClosed(3400), false);
    dispatchRun({ type: "timeUp" });
    assert.equal(isTriggerClosed(48_400), true);
    dispatchRun({ type: "finish", nowMs: 48_500, result: RESULT });
    assert.deepEqual([isTriggerClosed(49_000), isTriggerClosed(49_101)], [true, false]);
  });

  test("nobody is told when nothing changed", () => {
    let told = 0;
    const leave = subscribeRun(() => { told += 1; });
    dispatchRun({ type: "end" });
    dispatchRun({ type: "covered" });
    assert.equal(told, 0);
    dispatchRun(START);
    assert.deepEqual([told, getRun().phase], [1, "countdown"]);
    leave();
  });
});

describe("out of a challenge with the key or the button", () => {
  afterEach(() => dispatchRun({ type: "end" }));
  const finish = (agoMs) => {
    dispatchRun({ type: "timeUp" });
    dispatchRun({ type: "finish", nowMs: gameNow() - agoMs, result: RESULT });
  };

  test("the count and the run end at once, and without one it does nothing", () => {
    assert.equal(pressEndRun(), false);
    for (const events of [[START], [START, UP], [START, UP, GO]]) {
      events.forEach(dispatchRun);
      assert.equal(pressEndRun(), true);
      assert.deepEqual({ ...getRun(), count: 0 }, NO_RUN);
      assert.equal(isTriggerClosed(gameNow()), false);
    }
  });

  test("pressed just as the time runs out, he still sees his score", () => {
    [START, UP, GO, { type: "timeUp" }].forEach(dispatchRun);
    pressEndRun();
    assert.equal(getRun().phase, "settling");
    finish(0);
    pressEndRun();
    assert.equal(getRun().phase, "result");
    [START, UP, GO].forEach(dispatchRun);
    finish(1000);
    pressEndRun();
    assert.equal(getRun().phase, "idle");
  });

  test("the help does not open over a run, and its key leads from the card, too", () => {
    [START, UP, GO].forEach(dispatchRun);
    pressHelp();
    assert.equal(getRun().phase, "running");
    finish(1000);
    pressHelp();
    assert.equal(getRun().phase, "idle");
  });
});

describe("targets of the challenges", () => {
  test("everybody named exists, and First shot goes by the rows of the range", () => {
    const names = new Set([...PLAYGROUND_BOTS, ...PLAYGROUND_DRONES].map(({ id }) => id));
    for (const { cast, seeds, id } of CHALLENGES) {
      assert.ok(cast.every((target) => names.has(target)), id);
      assert.equal(new Set(seeds).size, 12, id);
    }
    assert.deepEqual(FIRST_SHOT_POOL.map(({ id }) => id), ["t2", "t4", "t5", "t6", "t8", "t9", "t10", "t11", "t14", "t15", "t16"]);
    for (const { id, metres } of FIRST_SHOT_POOL) {
      assert.equal(-RANGE_DUMMIES[Number(id.slice(1)) - 1].position[2], metres);
    }
  });

  test("First shot: the same order with the same seed, never one of the last two, a real turn, all rows in turn", () => {
    for (const seed of getChallenge("first-shot").seeds) {
      const list = (order) => Array.from({ length: 60 }, () => order.next());
      const order = list(new FirstShotOrder(seed));
      assert.deepEqual(order, list(new FirstShotOrder(seed)));
      let small = 0;
      for (let i = 2; i < order.length; i += 1) {
        assert.ok(order[i] !== order[i - 1] && order[i] !== order[i - 2]);
        const turn = Math.abs(order[i].degrees - order[i - 1].degrees);
        if (turn < 8 || turn > 42) small += 1;
      }
      assert.ok(small <= 6, `${small} of 58 turns outside 8 to 42 degrees`);
      for (let i = 0; i < 60; i += 5) {
        const metres = order.slice(i, i + 5).map((target) => target.metres);
        assert.equal(metres.filter((metre) => metre === 30).length, 2);
        assert.equal(metres.filter((metre) => metre === 50).length, 1);
      }
    }
  });

  test("the chosen seeds are about equally hard", async () => {
    const { rankSeeds } = await import("../scripts/challenges/pick-seeds.mjs");
    for (const challenge of CHALLENGES) {
      const off = new Map(rankSeeds(challenge).map((entry) => [entry.seed, entry.off]));
      for (const seed of challenge.seeds) assert.ok(off.get(seed) < 0.02, `${challenge.id} ${seed}: ${off.get(seed)}`);
    }
  });

  test("the same seed is the same run, whatever the bots did before it", () => {
    const eye = { x: 0, y: 1.6, z: 0 };
    for (const { id, cast, pattern, seeds } of CHALLENGES.filter(({ area }) => area === "bots")) {
      const run = (dir) => {
        const play = { seed: seeds[0], pattern };
        const targets = PLAYGROUND_BOTS.filter((bot) => cast.includes(bot.id));
        RANGE_BOTS.crowd = targets.map((bot) => Object.assign(RANGE_BOTS.make({ id: bot.id, position: [dir, 0, 0], facingYaw: 0 }), { dir }));
        const lives = targets.map((bot, i) => ({ id: bot.id, number: 0, random: createRandom(hashSeed(play.seed, i, 0)), play }));
        RANGE_BOTS.crowd.forEach((bot, i) => RANGE_BOTS.respawn(bot, eye, lives[i]));
        for (let frame = 0; frame < 600; frame += 1) RANGE_BOTS.crowd.forEach((bot, i) => RANGE_BOTS.step(bot, 1 / 60, eye, lives[i]));
        return RANGE_BOTS.crowd.map(({ x, z }) => [x, z]);
      };
      assert.deepEqual(run(1), run(-1), id);
    }
    RANGE_BOTS.crowd = [];
  });

  test("the seeds come in turn", () => {
    const challenge = getChallenge("peekers");
    assert.deepEqual([0, 1, 12, 25].map((runs) => challenge.seeds.indexOf(seedForRun(challenge, runs))), [0, 1, 0, 1]);
  });
});

describe("score and advice", () => {
  beforeEach(clearRunTally);

  test("kills times accuracy; a miss costs", () => {
    assert.equal(scoreRun(0, 0, 0), 0);
    assert.equal(scoreRun(23, 40, 43), 2140);
    assert.equal(scoreRun(10.5, 1, 2), 525);
    assert.ok(scoreRun(20, 40, 41) < scoreRun(20, 40, 40));
  });

  test("near misses are told apart by where they went", () => {
    const miss = { hit: false, head: false, kills: 0, kind: "moving", ahead: 0, up: 0 };
    addToTally({ ...miss, ahead: -0.3 });
    addToTally({ ...miss, ahead: 0.3, up: 0.2 });
    addToTally({ ...miss, up: -0.2 });
    addToTally({ ...miss, kind: null, ahead: -5 });
    addToTally({ ...miss, hit: true, head: true, kills: 1, ahead: -5 });
    assert.deepEqual({ ...runTally }, {
      shots: 5, hits: 1, heads: 1, kills: 1, near: 3, behind: 1, inFront: 1, over: 1, under: 1,
    });
  });

  test("one sentence, the first that fits", () => {
    const say = (challenge, gun, tally) =>
      getAdvice(getChallenge(challenge), gun, {
        shots: 0, hits: 0, heads: 0, kills: 0, near: 0, behind: 0, inFront: 0, over: 0, under: 0, ...tally,
      });
    assert.match(say("first-shot", "forge", { shots: 11, hits: 11 }), /^Shoot sooner\. You fired 11 shots in 45 seconds\.$/);
    assert.doesNotMatch(say("first-shot", "pike", { shots: 11, hits: 11, heads: 11, kills: 11 }), /sooner/);
    assert.equal(say("first-shot", "kestrel", { shots: 1 }), "Shoot sooner. You fired 1 shot in 45 seconds.");
    assert.equal(say("first-shot", "kestrel", { shots: 6, hits: 2 }), "Take a moment longer. 4 of 6 shots missed.");
    assert.equal(
      say("strafers", "forge", { shots: 90, hits: 40, near: 44, behind: 29 }),
      "29 of your 44 near misses went behind the bot. Aim a little further ahead of it.",
    );
    assert.match(say("drone-hunt", "forge", { shots: 90, near: 20, inFront: 12 }), /in front of the drone\. Aim a little closer/);
    assert.match(say("first-shot", "forge", { shots: 90, near: 40, behind: 40, over: 31 }), /^31 of your 40 near misses went over the target\. Pull down/);
    assert.match(say("first-shot", "forge", { shots: 90, near: 40, under: 31 }), /Aim higher/);
    assert.equal(say("first-shot", "forge", { shots: 20, hits: 10 }), "Take a moment longer. 10 of 20 shots missed.");
    assert.match(say("first-shot", "forge", { shots: 50, hits: 45, heads: 9, kills: 12 }), /^Go for the head more often\. The Forge needs \w+ hits? there and \w+ on the body\.$/);
    assert.equal(
      say("first-shot", "forge", { shots: 25, hits: 24, heads: 20, kills: 23 }),
      "Your aim is steady. Now go faster: 1.96 seconds per kill.",
    );
    for (const { id } of CHALLENGES) {
      for (const gun of WEAPON_IDS) {
        for (const tally of [{}, { shots: 1 }, { shots: 60, hits: 60 }, { shots: 60, hits: 60, kills: 20 }]) {
          assert.doesNotMatch(say(id, gun, tally), /undefined|NaN|Infinity/);
        }
      }
    }
  });
});

test("the start plates can be turned off; that is kept, beside the speed and level of the bots", async () => {
  const { cycleBotSpeed, getPlaygroundHud, setChallengePlates } = await loadModule("/src/game/scene/playground/playground-store.ts");
  const kept = new Map();
  const before = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true, writable: true, value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, text) => kept.set(key, text) },
  });
  try {
    assert.equal(getPlaygroundHud().challengePlates, true);
    setChallengePlates(false);
    const speed = cycleBotSpeed();
    assert.equal(getPlaygroundHud().challengePlates, false);
    assert.deepEqual(JSON.parse(kept.get("greytrace.playground.v1")), { challengePlates: false, botSpeed: speed });
    setChallengePlates(true);
    assert.equal(JSON.parse(kept.get("greytrace.playground.v1")).challengePlates, true);
    while (cycleBotSpeed() !== "normal");
  } finally {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: before });
  }
});
