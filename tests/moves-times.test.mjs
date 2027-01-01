import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass, PHONE } from "./made-glass.mjs";

const { getMovementMap } = await loadModule("/src/sim/maps/moves/index.ts");
const { MOVES_RULES } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { bestMedal, emptyMoves, getMapRecord, legsOf, readMoves, timeOf, wasReset, withRun } = await loadModule("/src/game/moves/moves-data.ts");
const { MOVES_PLACES, MovesStore } = await loadModule("/src/game/moves/moves-store.ts");
const { clockTime, difference, medalTime, missing, runTime } = await loadModule("/src/game/moves/moves-words.ts");
const { splitRunPlates } = await loadModule("/src/game/input/touch/layouts.ts");
const { readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");

const INLET = getMovementMap("inlet");
const run = (splitsS, more = {}) => ({ map: "inlet", splitsS, falls: 0, at: 1000, path: null, ...more });
const SLOW = [6, 11, 16, 22, 27];
const FAST = [5, 9, 14, 19, 23];
const { key, brokenKey } = MOVES_PLACES.mouse;

function storage(entries = {}) {
  const all = new Map(Object.entries(entries));
  return { all, full: false, getItem: (name) => all.get(name) ?? null, setItem(name, text) { if (this.full) throw new Error("full"); all.set(name, text); }, removeItem: (name) => void all.delete(name) };
}

describe("best times on the movement maps", () => {
  test("the best run stays whole, and every leg keeps its own best", () => {
    let data = withRun(emptyMoves(), INLET, run(SLOW));
    data = withRun(data, INLET, run(FAST, { path: "x" }));
    data = withRun(data, INLET, run([4, 12, 17, 23, 28]));
    const record = getMapRecord(data, INLET);
    assert.equal(record.finished, 3);
    assert.deepEqual(record.best.splitsS, FAST);
    assert.equal(record.best.path, "x");
    assert.deepEqual(record.legsS, [4, 4, 5, 5, 4]);
    assert.deepEqual(legsOf(FAST), [5, 4, 5, 5, 4]);
    assert.equal(bestMedal(data, INLET), "silver");
  });

  test("another map or other rules start anew, and the old time is kept aside", () => {
    const old = withRun(emptyMoves(), INLET, run(FAST));
    const changed = { ...INLET, version: INLET.version + 1 };
    assert.equal(getMapRecord(old, changed), null);
    assert.ok(wasReset(old, changed));
    const next = withRun(old, changed, run(SLOW));
    assert.equal(timeOf(getMapRecord(next, changed).best), 27);
    assert.deepEqual(next.maps.inlet.before, [{ map: INLET.version, rules: MOVES_RULES, timeS: 23, at: 1000 }]);
    assert.ok(!wasReset(next, changed));
  });

  test("text: what it wrote it reads, maps it does not know stay, nonsense is broken", () => {
    const data = withRun(emptyMoves(), INLET, run(FAST));
    assert.deepEqual(readMoves(JSON.stringify(data)), { state: "ok", data });
    const later = { ...data, maps: { ...data.maps, weir: { any: 1 } } };
    assert.deepEqual(readMoves(JSON.stringify(later)).data.maps.weir, { any: 1 });
    assert.equal(readMoves('{"version":9}').state, "newer");
    for (const text of ["", "{", "[]", "{}", '{"version":1}', '{"version":1,"maps":{"inlet":{}}}']) assert.equal(readMoves(text).state, "broken", text);
    const short = structuredClone(data);
    short.maps.inlet.best.splitsS.pop();
    short.maps.inlet.legsS.pop();
    assert.equal(readMoves(JSON.stringify(short)).state, "broken");
    const backward = structuredClone(data);
    backward.maps.inlet.best.splitsS[3] = 1;
    assert.equal(readMoves(JSON.stringify(backward)).state, "broken");
  });
});

describe("where they are kept", () => {
  test("two tabs do not wipe each other, and another tab's time is taken in", () => {
    const shared = storage();
    const one = new MovesStore(shared);
    const two = new MovesStore(shared);
    assert.ok(one.add(run(SLOW)));
    assert.ok(two.add(run(FAST)));
    assert.equal(getMapRecord(two.get().data, INLET).finished, 2);
    one.readAgain();
    assert.equal(timeOf(getMapRecord(one.get().data, INLET).best), 23);
  });

  test("broken text is put aside, a later version is never written over", () => {
    const broken = storage({ [key]: "{oh" });
    const store = new MovesStore(broken);
    assert.equal(store.get().problem, "broken");
    assert.equal(broken.all.get(brokenKey), "{oh");
    assert.ok(store.add(run(FAST)));
    assert.equal(broken.all.get(brokenKey), "{oh");
    const text = '{"version":9,"maps":{}}';
    const newer = storage({ [key]: text });
    const other = new MovesStore(newer);
    assert.equal(other.add(run(FAST)), false);
    assert.equal(newer.all.get(key), text);
    assert.equal(other.get().problem, "newer");
  });

  test("a full browser: the time is seen all the same and saved with the next one", () => {
    const full = storage();
    full.full = true;
    const store = new MovesStore(full);
    assert.equal(store.add(run(FAST)), false);
    assert.equal(store.get().problem, "full");
    assert.equal(timeOf(getMapRecord(store.get().data, INLET).best), 23);
    full.full = false;
    assert.ok(store.add(run(SLOW)));
    assert.equal(getMapRecord(readMoves(full.all.get(key)).data, INLET).finished, 2);
  });

  test("each device has a place of its own", () => {
    const names = Object.values(MOVES_PLACES).flatMap((place) => [place.key, place.brokenKey]);
    assert.equal(new Set(names).size, 6);
  });
});

describe("how a time is written", () => {
  test("a time just over a medal never reads like one that has it", () => {
    assert.equal(runTime(17.001), "0:17.01");
    assert.equal(runTime(17), "0:17.00");
    assert.equal(runTime(83.456), "1:23.46");
    assert.equal(missing(17.001, 17), "0.01 s");
    assert.equal(medalTime(90), "1:30");
    assert.equal(clockTime(61.29), "1:01.2");
  });

  test("differences have a real minus", () => {
    assert.equal(difference(12.38, 12), "+0.38");
    assert.equal(difference(11.62, 12), "−0.38");
    assert.equal(difference(12, 12), "±0.00");
  });
});

describe("the glass and the settings on a movement map", () => {
  test("no button of a gun, and two plates in the place of the guns", () => {
    const { glass } = makeGlass();
    const plates = splitRunPlates({ place: "plates", x: 410, y: 345, halfW: 110, halfH: 23, round: false });
    const [back, again] = plates;
    assert.deepEqual(plates.map(({ place }) => place), ["reload", "reset"]);
    assert.ok(back.x + back.halfW < again.x - again.halfW);
    assert.ok(Math.abs(back.x - back.halfW - 300) < 1e-6 && Math.abs(again.x + again.halfW - 520) < 1e-6);
    glass.lay(PHONE, plates, true);
    const places = glass.placed.map(({ place }) => place);
    for (const gone of ["fire", "aim", "melee", "inspect", "guns", "longGun", "shortGun", "peekLeft"]) assert.ok(!places.includes(gone), gone);
    for (const there of ["stick", "jump", "crouch", "pause", "more", "reload", "reset"]) assert.ok(places.includes(there), there);
    glass.lay(PHONE, plates);
    assert.ok(glass.placed.some(({ place }) => place === "fire"));
  });

  test("the ghost of a save: his choice, or his best run", () => {
    const ghostOf = (settings) => readSettingsProfile(JSON.stringify({ settings: { missRing: true, ...settings } }))?.settings.movesGhost;
    assert.equal(ghostOf({}), "best");
    assert.equal(ghostOf({ movesGhost: "off" }), "off");
    assert.equal(ghostOf({ movesGhost: "maker" }), "maker");
    assert.equal(ghostOf({ movesGhost: "nobody" }), "best");
  });
});
