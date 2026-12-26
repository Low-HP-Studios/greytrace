// Each device has numbers and boards of its own, and the mouse's stay what they were.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { CAREER_KEY, countRuns, getRecord, readCareer, rulesFor } = await loadModule("/src/game/career/career-data.ts");
const { CAREER_PLACES, CareerStore } = await loadModule("/src/game/career/career-store.ts");
const { ShotLedger } = await loadModule("/src/game/career/shot-ledger.ts");
const { hands } = await loadModule("/src/game/input/hands.ts");
const { getChallenge } = await loadModule("/src/game/challenges/challenges.ts");

const TODAY = "2026-12-26";
const noon = () => new Date(`${TODAY}T12:00:00`);
const HIT = { hit: true, head: false, kills: 0, cleanKills: 0, cleanHits: 0, cleanBest: 0 };
const run = (score, more = {}) => ({
  challenge: "strafers", gun: "forge", score, kills: 20, shots: 40, hits: 30, heads: 10, seed: 3, ...more,
});

function createStorage() {
  const kept = new Map();
  return {
    kept,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, text) => void kept.set(key, text),
    removeItem: (key) => void kept.delete(key),
  };
}

test("careers: three stores in one browser do not touch each other", () => {
  const storage = createStorage();
  const stores = Object.values(CAREER_PLACES).map((place) => new CareerStore(storage, noon, place));
  stores.forEach((store, i) => {
    for (let shot = 0; shot <= i; shot += 1) store.addShot("forge", "moving", HIT);
    store.addRun(run(100 * (i + 1)));
  });
  assert.deepEqual([...storage.kept.keys()], [CAREER_KEY, "greytrace.career.controller.v1", "greytrace.career.touch.v1"]);
  stores[1].startOver();
  const again = Object.values(CAREER_PLACES).map((place) => new CareerStore(storage, noon, place).get().data);
  assert.deepEqual(again.map((data) => data.guns.forge?.moving[0]), [1, undefined, 3]);
  assert.equal(new Set(Object.values(CAREER_PLACES).flatMap(({ key, brokenKey, fileName }) => [key, brokenKey, fileName])).size, 9);
});

test("careers: a broken text of one is put aside beside its own place", () => {
  const storage = createStorage();
  storage.setItem(CAREER_KEY, JSON.stringify({ version: 1 }));
  storage.setItem(CAREER_PLACES.pad.key, "{oh");
  assert.equal(new CareerStore(storage, noon, CAREER_PLACES.pad).get().problem, "broken");
  assert.equal(storage.getItem(CAREER_PLACES.pad.brokenKey), "{oh");
  assert.equal(storage.getItem(CAREER_PLACES.mouse.brokenKey), null);
});

test("careers: the text of the mouse is byte for byte the one from before there were others", () => {
  const storage = createStorage();
  const store = new CareerStore(storage, noon);
  store.addShot("forge", "moving", HIT);
  store.addSeconds(5);
  store.addRun(run(1500));
  const at = noon().getTime();
  const rules = getChallenge("strafers").rules;
  assert.equal(storage.getItem("greytrace.career.v1"), `{"version":1,"since":"${TODAY}","seconds":5,` +
    `"guns":{"forge":{"standing":[0,0,0,0,0,0,0],"moving":[1,1,0,0,0,0,0],"air":[0,0,0,0,0,0,0]}},` +
    `"days":{"${TODAY}":{"seconds":5,"runs":1,"standing":[0,0],"moving":[1,1],"air":[0,0]}},` +
    `"runs":{"strafers":{"rules":${rules},"guns":{"forge":{"count":1,"best":{"score":1500,"kills":20,"shots":40,"hits":30,` +
    `"heads":10,"seed":3,"at":${at}},"last":[1500]}},"last":[{"gun":"forge","score":1500}]}}}`);
});

test("careers: a score with aim assist stands under rules of its own, with the strength beside it", () => {
  const storage = createStorage();
  const store = new CareerStore(storage, noon, CAREER_PLACES.pad);
  store.addRun(run(900, { help: "standard" }));
  store.addRun(run(700, { help: "off" }));
  const { data } = new CareerStore(storage, noon, CAREER_PLACES.pad).get();
  const record = getRecord(data, "strafers", "pad");
  assert.equal(record.rules, getChallenge("strafers").rules * 1000 + 1);
  assert.deepEqual([countRuns(record), record.guns.forge.best.help], [2, "standard"]);
  // Put into the wrong place, it is no score there.
  assert.equal(getRecord(data, "strafers"), null);
  assert.equal(rulesFor("strafers", "mouse"), getChallenge("strafers").rules);

  const text = storage.getItem(CAREER_PLACES.pad.key);
  const reading = (help) => readCareer(text.replace('"help":"standard"', help), TODAY).data.runs.strafers.guns.forge.best;
  assert.equal(reading('"help":"magnet"').help, undefined);
  assert.equal(reading('"other":1').score, 900);
});

test("shot ledger: a shot belongs to who pulled the trigger, also if somebody else does before it lands", () => {
  const ledger = new ShotLedger();
  const devices = [];
  ledger.listen(({ device }) => devices.push(device));
  const bullet = (shot) => ({ shot, weaponId: "forge", firedAtMs: shot, passAhead: 0, passUp: 0 });
  hands.triggerBy = "pad";
  ledger.fired(bullet(1));
  hands.triggerBy = "mouse";
  ledger.fired(bullet(2));
  ledger.stop(bullet(1), null);
  ledger.stop(bullet(2), null);
  assert.deepEqual(devices, ["pad", "mouse"]);
});
