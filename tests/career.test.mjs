import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { CAREER_BROKEN_KEY, CAREER_KEY, bestOf, countRuns, dayOf, emptyCareer, getRecord, readCareer, shiftDay, wasReset } =
  await loadModule("/src/game/career/career-data.ts");
const { CareerStore } = await loadModule("/src/game/career/career-store.ts");
const { askToReplace, dayChart, favouriteKind, gunRows, kindNumbers, playTime, usualScore, weekTrend } =
  await loadModule("/src/game/career/career-numbers.ts");
const { getChallenge } = await loadModule("/src/game/challenges/challenges.ts");

const TODAY = "2026-12-25";
const noon = () => new Date(`${TODAY}T12:00:00`);
const HIT = { hit: true, head: true, kills: 1, cleanKills: 1, cleanHits: 2, cleanBest: 1 };
const MISS = { hit: false, head: false, kills: 0, cleanKills: 0, cleanHits: 0, cleanBest: 0 };
const run = (score, more = {}) => ({
  challenge: "first-shot", gun: "forge", score, kills: 20, shots: 40, hits: 30, heads: 10, seed: 3, ...more,
});

function createStorage(start = {}) {
  const kept = new Map(Object.entries(start));
  return {
    kept,
    room: true,
    getItem: (key) => kept.get(key) ?? null,
    setItem(key, text) {
      if (!this.room) throw new Error("QuotaExceededError");
      kept.set(key, text);
    },
    removeItem: (key) => void kept.delete(key),
    read: () => JSON.parse(kept.get(CAREER_KEY)),
  };
}

describe("career numbers in the browser", () => {
  test("shots, seconds and runs are there again after a save", () => {
    const storage = createStorage();
    const store = new CareerStore(storage, noon);
    store.addShot("forge", "standing", HIT);
    store.addShot("forge", "standing", MISS);
    store.addShot("viper", "air", MISS);
    store.addSeconds(10);
    assert.equal(storage.kept.size, 0, "nothing is written while playing");
    store.addRun(run(1500));
    const again = new CareerStore(storage, noon).get();
    assert.equal(again.problem, null);
    assert.deepEqual(again.data.guns.forge.standing, [2, 1, 1, 1, 1, 2, 1]);
    assert.deepEqual(again.data.guns.viper.air, [1, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(again.data.days[TODAY], { seconds: 10, runs: 1, standing: [2, 1], moving: [0, 0], air: [1, 0] });
    assert.equal(again.data.runs["first-shot"].guns.forge.best.score, 1500);
    assert.deepEqual(again.data, store.get().data);
  });

  test("two tabs do not wipe each other's shots", () => {
    const storage = createStorage();
    const one = new CareerStore(storage, noon);
    const two = new CareerStore(storage, noon);
    for (let i = 0; i < 5; i += 1) {
      one.addShot("forge", "moving", HIT);
      two.addShot("forge", "moving", MISS);
      two.addShot("pike", "moving", HIT);
      one.save();
      two.save();
    }
    assert.deepEqual(storage.read().guns.forge.moving.slice(0, 2), [10, 5]);
    assert.deepEqual(storage.read().guns.pike.moving.slice(0, 2), [5, 5]);
  });

  test("what the other tab wrote or deleted is on the page and in a file, with the shots not saved yet", () => {
    const storage = createStorage();
    const one = new CareerStore(storage, noon);
    const two = new CareerStore(storage, noon);
    let told = 0;
    two.subscribe(() => (told += 1));
    one.addShot("forge", "moving", HIT);
    one.save();
    two.addShot("forge", "moving", MISS);
    two.readAgain();
    assert.equal(told, 1);
    assert.equal(two.get().problem, null);
    assert.deepEqual(two.get().data.guns.forge.moving.slice(0, 2), [2, 1]);
    assert.deepEqual(JSON.parse(two.exportText()).guns.forge.moving.slice(0, 2), [2, 1]);
    assert.equal(storage.read().guns.forge.moving[0], 1, "reading writes nothing");
    two.save();
    two.readAgain();
    assert.equal(storage.read().guns.forge.moving[0], 2, "no shot twice");
    one.startOver();
    two.readAgain();
    assert.deepEqual(two.get().data.guns, {});
  });

  test("no room: the numbers wait and come with a later save", () => {
    const storage = createStorage();
    storage.room = false;
    const store = new CareerStore(storage, noon);
    store.addShot("forge", "standing", HIT);
    assert.equal(store.save(), false);
    assert.equal(store.get().problem, "full");
    assert.equal(store.get().data.guns.forge.standing[0], 1, "the page shows them");
    assert.equal(JSON.parse(store.exportText()).guns.forge.standing[0], 1, "the file has them");
    store.addShot("forge", "standing", HIT);
    storage.room = true;
    assert.equal(store.save(), true);
    assert.equal(store.get().problem, null);
    assert.equal(storage.read().guns.forge.standing[0], 2, "each once");
  });

  test("no storage at all: it counts until the page is closed", () => {
    const store = new CareerStore(null, noon);
    store.addShot("forge", "standing", HIT);
    store.save();
    store.addShot("forge", "standing", HIT);
    store.save();
    assert.equal(store.get().data.guns.forge.standing[0], 2);
    assert.equal(store.get().problem, "full");
  });

  test("a text that cannot be read is kept aside, once, and counting goes on", () => {
    for (const text of ["{not json", "[]", "null", "7", '{"guns":{}}', '{"version":"1"}']) {
      const storage = createStorage({ [CAREER_KEY]: text });
      const store = new CareerStore(storage, noon);
      assert.equal(store.get().problem, "broken", text);
      assert.equal(storage.kept.get(CAREER_BROKEN_KEY), text);
      store.addShot("forge", "standing", HIT);
      assert.equal(store.save(), true);
      assert.equal(storage.read().guns.forge.standing[0], 1);
      assert.equal(storage.kept.get(CAREER_BROKEN_KEY), text);
      assert.equal(store.get().problem, "broken", "the page still says it");
      assert.equal(new CareerStore(storage, noon).get().problem, null);
    }
  });

  test("numbers of a newer version are not written over", () => {
    const text = '{"version":2,"guns":{}}';
    const storage = createStorage({ [CAREER_KEY]: text });
    const store = new CareerStore(storage, noon);
    assert.equal(store.get().problem, "newer");
    store.addShot("forge", "standing", HIT);
    store.addRun(run(100));
    assert.equal(storage.kept.get(CAREER_KEY), text);
    assert.equal(store.get().problem, "newer");
  });

  test("one bad number costs only its own gun, day or challenge", () => {
    const good = [10, 5, 2, 2, 2, 5, 2];
    const gun = (standing) => ({ standing, moving: good, air: [0, 0, 0, 0, 0, 0, 0] });
    const score = { score: 900, kills: 9, shots: 20, hits: 20, heads: 3, at: 1, seed: 1 };
    const { state, data } = readCareer(JSON.stringify({
      version: 1,
      since: "2026-13-40",
      seconds: -5,
      guns: { forge: gun([5, 10, 0, 0, 0, 0, 0]), viper: gun(good), sword: gun(good), tally: "x", hush: gun([1.5, 1, 0, 0, 0, 0, 0]) },
      days: {
        "2026-12-24": { seconds: 60, runs: 1, standing: [10, 5], moving: [0, 0], air: [0, 0] },
        "2026-12-23": { seconds: 60, runs: 1, standing: [10, 50], moving: [0, 0], air: [0, 0] },
        "2026-02-30": { seconds: 60, runs: 1, standing: [10, 5], moving: [0, 0], air: [0, 0] },
        __proto__: null,
      },
      runs: {
        "first-shot": {
          rules: 1,
          guns: { forge: { count: 3, best: score, last: [900, "x", 800] }, viper: { count: 3, best: { ...score, hits: 21 } } },
          last: [{ gun: "forge", score: 900 }, { gun: "sword", score: 9 }, null],
        },
        strafers: { rules: 1, guns: {} },
        juggling: {},
      },
    }), TODAY);
    assert.equal(state, "ok");
    assert.equal(data.since, TODAY);
    assert.equal(data.seconds, 0);
    assert.deepEqual(Object.keys(data.guns).sort(), ["forge", "hush", "viper"]);
    assert.deepEqual(data.guns.forge.standing, [0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(data.guns.forge.moving, good);
    assert.deepEqual(Object.keys(data.days), ["2026-12-24"]);
    assert.deepEqual(Object.keys(data.runs), ["first-shot"]);
    assert.deepEqual(data.runs["first-shot"].guns, { forge: { count: 3, best: score, last: [900, 800] } });
    assert.deepEqual(data.runs["first-shot"].last, [{ gun: "forge", score: 900 }]);
  });

  test("400 days are kept, the oldest go", () => {
    const storage = createStorage();
    let day = 0;
    const store = new CareerStore(storage, () => new Date(`${shiftDay("2025-01-01", day)}T23:59:00`));
    for (day = 0; day < 430; day += 1) {
      store.addSeconds(10);
      if (day % 43 === 0) store.save();
    }
    day = 429;
    store.save();
    const days = Object.keys(storage.read().days).sort();
    assert.equal(days.length, 400);
    assert.equal(days[399], shiftDay("2025-01-01", 429));
    assert.equal(storage.read().seconds, 4300);
    assert.ok(storage.kept.get(CAREER_KEY).length < 60_000);
  });

  test("the clock change moves no day", () => {
    for (let back = 0; back < 400; back += 1) assert.equal(shiftDay(shiftDay(TODAY, -back), back), TODAY);
    assert.equal(dayOf(new Date(2026, 0, 5, 0, 1)), "2026-01-05");
  });

  test("a file takes the place of everything, starting over deletes everything", () => {
    const storage = createStorage();
    const store = new CareerStore(storage, noon);
    store.addShot("forge", "standing", HIT);
    const file = store.exportText();
    assert.equal(store.exportName(), "greytrace-career-2026-12-25.json");
    store.addShot("forge", "standing", HIT);
    store.save();
    for (const text of ["", "{}", '{"crosshair":{}}', '{"version":9}']) assert.equal(store.readFile(text), null);
    store.addShot("forge", "standing", HIT);
    assert.equal(store.replaceWith(store.readFile(file)), true);
    assert.equal(storage.read().guns.forge.standing[0], 1);
    store.startOver();
    assert.deepEqual(store.get().data, emptyCareer(TODAY));
    assert.equal(storage.kept.size, 0);
    assert.equal(store.save(), true);
    assert.equal(storage.kept.size, 0);
  });

  test("a run counts for its gun and challenge; older rules are not shown but not lost before the next run", () => {
    const storage = createStorage();
    const store = new CareerStore(storage, noon);
    for (let i = 1; i <= 25; i += 1) store.addRun(run(i * 10, { gun: i % 5 === 0 ? "viper" : "forge" }));
    store.addRun(run(5));
    const record = getRecord(store.get().data, "first-shot");
    assert.equal(countRuns(record), 26);
    assert.deepEqual([record.guns.forge.count, record.guns.forge.last.length, record.last.length], [21, 20, 10]);
    assert.deepEqual(record.last.at(-1), { gun: "forge", score: 5 });
    assert.equal(record.guns.forge.best.score, 240);
    assert.equal(bestOf(record).gun, "viper");

    const old = storage.read();
    old.runs["first-shot"].rules = getChallenge("first-shot").rules + 1;
    storage.setItem(CAREER_KEY, JSON.stringify(old));
    const later = new CareerStore(storage, noon);
    assert.equal(getRecord(later.get().data, "first-shot"), null);
    // The page says that they are gone, not that there never were any.
    assert.deepEqual([wasReset(store.get().data, "first-shot"), wasReset(later.get().data, "first-shot"), wasReset(later.get().data, "strafers")], [false, true, false]);
    assert.ok(later.get().data.runs["first-shot"]);
    later.addRun(run(70));
    assert.equal(countRuns(getRecord(later.get().data, "first-shot")), 1);
    assert.equal(wasReset(later.get().data, "first-shot"), false);
  });
});

describe("what the page may say", () => {
  const withGun = (tally, kind = "standing", gun = "forge") => {
    const data = emptyCareer("2026-01-01");
    const none = [0, 0, 0, 0, 0, 0, 0];
    data.guns[gun] = { standing: none, moving: none, air: none, [kind]: tally };
    return data;
  };
  const withDays = (kind, days) => {
    const data = emptyCareer("2026-01-01");
    for (const [back, tally] of Object.entries(days)) {
      data.days[shiftDay(TODAY, -Number(back))] = {
        seconds: 0, runs: 0, standing: [0, 0], moving: [0, 0], air: [0, 0], [kind]: tally,
      };
    }
    return data;
  };

  test("no share out of a handful of shots", () => {
    assert.equal(kindNumbers(withGun([49, 30, 0, 0, 0, 0, 0]), "standing").accuracy, null);
    assert.equal(kindNumbers(withGun([50, 25, 0, 0, 0, 0, 0]), "standing").accuracy, 0.5);
    const row = (tally, kind) => gunRows(withGun(tally, kind), kind ?? "standing")[0];
    assert.equal(row([19, 9, 0, 0, 0, 0, 0]).accuracy, null);
    assert.deepEqual([row([20, 10, 5, 0, 0, 0, 0]).accuracy, row([20, 10, 5, 0, 0, 0, 0]).few], [0.5, true]);
    assert.equal(row([50, 19, 5, 0, 0, 0, 0]).heads, null);
    assert.equal(row([50, 20, 5, 0, 0, 0, 0]).heads, 0.25);
    assert.equal(row([90, 50, 5, 9, 4, 12, 5]).hitsToKill, null);
    assert.deepEqual([row([90, 50, 5, 9, 5, 13, 6]).hitsToKill, row([90, 50, 5, 9, 5, 13, 6]).bestPossible], [2.6, 1.2]);
    assert.equal(gunRows(emptyCareer(TODAY), "moving").length, 0);
  });

  test("no head hits or hits to kill where they mean nothing", () => {
    // Drones from before they had a health and a head: kills, none of them clean.
    const [old] = gunRows(withGun([90, 50, 0, 40, 0, 0, 0], "air"), "air");
    assert.deepEqual([old.heads, old.hitsToKill, old.kills], [null, null, 40]);
    const [drone] = gunRows(withGun([90, 50, 9, 12, 10, 35, 20], "air"), "air");
    assert.deepEqual([drone.heads, drone.hitsToKill, drone.bestPossible], [null, 3.5, 2]);
    const data = withGun([100, 60, 30, 20, 20, 60, 20]);
    data.guns.breach = withGun([100, 80, 80, 30, 30, 40, 30], "standing", "breach").guns.breach;
    assert.equal(gunRows(data, "standing").find((row) => row.gun === "breach").heads, null);
    assert.equal(kindNumbers(data, "standing").heads, 0.5, "the Breach is left out");
  });

  test("the week is compared only when there is enough of it", () => {
    const trend = (days, since = "2026-01-01") =>
      weekTrend({ ...withDays("moving", days), since }, "moving", TODAY);
    assert.equal(trend({ 0: [900, 400] }, shiftDay(TODAY, -6)).trend, null);
    assert.equal(trend({ 0: [900, 400], 8: [199, 80] }).trend, "few");
    assert.equal(trend({ 0: [200, 80], 8: [200, 70] }).trend, "same", "5 points of 200 shots are luck");
    assert.deepEqual(trend({ 0: [1000, 460], 6: [1000, 460], 7: [2000, 800] }), { trend: "up", points: 6 });
    assert.deepEqual(trend({ 3: [4000, 1600], 13: [4000, 1840], 14: [9000, 9000] }), { trend: "down", points: 6 });
    assert.equal(trend({ 0: [90000, 36900], 8: [90000, 36000] }).trend, "same", "one point is nothing to shout about");
  });

  test("the chart holds every dot", () => {
    const chart = (days) => dayChart(withDays("standing", days), "standing", TODAY);
    assert.equal(chart({ 0: [100, 40] }), null);
    assert.equal(chart({ 0: [100, 40], 1: [9, 9] }), null);
    const two = chart({ 0: [100, 40], 13: [49, 20], 14: [100, 90] });
    assert.deepEqual(two.dots.map(({ place, few }) => [place, few]), [[0, true], [13, false]]);
    for (let least = 0; least <= 100; least += 5) {
      for (let most = least; most <= 100; most += 5) {
        const { low, high } = chart({ 0: [100, least], 3: [100, most] });
        assert.ok(low <= least && high >= most, `${least} to ${most}: ${low} to ${high}`);
        if (Math.floor(least / 20) * 20 + 40 >= most) assert.equal(high - low, 40);
      }
    }
  });

  test("the usual score is the middle of the last five", () => {
    assert.equal(usualScore(null), null);
    assert.equal(usualScore({ last: [9, 9] }), null);
    assert.equal(usualScore({ last: [1, 100, 3] }), 3);
    assert.equal(usualScore({ last: [900, 10, 20, 30, 40] }), 30);
    assert.equal(usualScore({ last: [900, 900, 900, 10, 20, 31, 40] }), 31);
    assert.equal(usualScore({ last: [10, 20, 31, 40] }), 26);
  });

  test("the question before a file is loaded is a sentence for any time played", () => {
    const asked = (seconds) => askToReplace({ ...emptyCareer(TODAY), seconds });
    assert.equal(asked(0), "Replace your numbers here with those in the file?");
    assert.equal(asked(30), "Replace your numbers here with those in the file, from under a minute of play?");
    assert.equal(asked(7500), "Replace your numbers here with those in the file, from 2 h 5 min of play?");
  });

  test("small words", () => {
    assert.deepEqual([0, 59, 60, 3599, 22800, 4_000_000].map(playTime), [
      "0 min", "Under a minute", "1 min", "59 min", "6 h 20 min", "1,111 h 6 min",
    ]);
    assert.equal(favouriteKind(emptyCareer(TODAY)), "standing");
    assert.equal(favouriteKind(withGun([5, 1, 0, 0, 0, 0, 0], "air")), "air");
  });
});
