import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { askBeforeLoading, loadSaveFile, nameSaveFile, readSaveFile, writeSaveFile } = await loadModule("/src/game/menu/account/save-file.ts");
const { CareerStore } = await loadModule("/src/game/career/career-store.ts");
const { emptyCareer } = await loadModule("/src/game/career/career-data.ts");
const { parsePersistedSettings } = await loadModule("/src/game/settings/settings-storage.ts");

const TODAY = "2027-01-01";
const noon = () => new Date(`${TODAY}T12:00:00`);
const HIT = { hit: true, head: true, kills: 1, cleanKills: 1, cleanHits: 2, cleanBest: 1 };

function createStorage() {
  const kept = new Map();
  return {
    kept,
    full: false,
    getItem: (key) => kept.get(key) ?? null,
    setItem(key, value) {
      if (this.full) throw new Error("full");
      kept.set(key, value);
    },
    removeItem: (key) => kept.delete(key),
  };
}

/** A browser with so many seconds of play for each device; `null`: nothing. */
function createBrowser(seconds = {}) {
  const storages = {};
  const stores = {};
  for (const device of ["mouse", "pad", "touch"]) {
    storages[device] = createStorage();
    stores[device] = new CareerStore(storages[device], noon);
    if (!seconds[device]) continue;
    stores[device].addShot("forge", "standing", HIT);
    stores[device].addSeconds(seconds[device]);
    stores[device].save();
  }
  return { storages, storeOf: (device) => stores[device], secondsOf: (device) => stores[device].get().data.seconds };
}

const settingsText = (change = {}) => {
  const profile = parsePersistedSettings({});
  return JSON.stringify({ ...profile, settings: { ...profile.settings, ...change } });
};

describe("everything he has in one file", () => {
  test("what is saved comes back on another computer", () => {
    const home = createBrowser({ mouse: 7200, pad: 600 });
    const text = writeSaveFile(settingsText({ fov: 61 }), home.storeOf, noon());
    assert.equal(nameSaveFile(noon()), "greytrace-2027-01-01.json");
    assert.deepEqual(Object.keys(JSON.parse(text).careers), ["mouse", "pad"], "no numbers of a device he never used");

    const reading = readSaveFile(text, "renamed.txt", TODAY);
    assert.equal(reading.state, "ok");
    const away = createBrowser({ mouse: 60, touch: 120 });
    let taken = null;
    assert.equal(loadSaveFile(reading.loaded, away.storeOf, (settings) => { taken = settings; }), true);
    assert.equal(taken.settings.fov, 61);
    assert.deepEqual(["mouse", "pad", "touch"].map(away.secondsOf), [7200, 600, 120]);
    assert.deepEqual(away.storeOf("mouse").get().data.guns, home.storeOf("mouse").get().data.guns);
  });

  test("a foreign or a broken file is refused, whatever is in it", () => {
    const text = writeSaveFile(settingsText(), createBrowser({ mouse: 60 }).storeOf, noon());
    const change = (edit) => {
      const file = JSON.parse(text);
      edit(file);
      return readSaveFile(JSON.stringify(file), "x.json", TODAY).state;
    };
    for (const other of ["", "hello", "[]", "null", "7", "{}", '{"settings":{"fov":70}}', '{"version":1}', '{"game":"chess","version":1}']) {
      assert.equal(readSaveFile(other, "x.json", TODAY).state, "foreign", other);
    }
    assert.equal(readSaveFile(text.slice(0, -40), "x.json", TODAY).state, "foreign", "cut off");
    assert.equal(change((file) => { file.version = 2; }), "newer");
    assert.equal(change((file) => { file.version = "1"; }), "broken");
    assert.equal(change((file) => { delete file.settings; }), "broken");
    assert.equal(change((file) => { delete file.careers; }), "broken");
    assert.equal(change((file) => { file.careers.mouse = { version: 99 }; }), "newer");
    assert.equal(change((file) => { file.careers.mouse = "none"; }), "broken");
    assert.equal(change((file) => { file.savedOn = "yesterday"; }), "ok", "only the sentence goes without the day");
  });

  test("files from before still work: one career, or a copied profile", () => {
    const old = createBrowser({ pad: 900 }).storeOf("pad").exportText();
    const pad = readSaveFile(old, "greytrace-career-controller-2026-12-30.json", TODAY);
    assert.deepEqual([pad.state, Object.keys(pad.loaded.careers), pad.loaded.settings], ["ok", ["pad"], null]);
    assert.deepEqual(Object.keys(readSaveFile(old, "greytrace-career-2026-12-30.json", TODAY).loaded.careers), ["mouse"]);
    const profile = readSaveFile(settingsText({ fov: 62 }), "my settings.json", TODAY);
    assert.deepEqual([profile.state, profile.loaded.settings.settings.fov, profile.loaded.careers], ["ok", 62, {}]);
  });

  test("without room in the browser nothing changes at all", () => {
    const text = writeSaveFile(settingsText(), createBrowser({ mouse: 7200, pad: 600 }).storeOf, noon());
    const away = createBrowser({ mouse: 60, pad: 30 });
    away.storages.pad.full = true;
    const { loaded } = readSaveFile(text, "x.json", TODAY);
    assert.equal(loadSaveFile(loaded, away.storeOf, () => assert.fail("the settings stay, too")), false);
    assert.deepEqual(["mouse", "pad"].map(away.secondsOf), [60, 30]);
  });

  test("the question says what comes, what goes and what stays", () => {
    const text = writeSaveFile(settingsText(), createBrowser({ mouse: 7200 }).storeOf, new Date("2026-12-20T12:00:00"));
    const { loaded } = readSaveFile(text, "x.json", TODAY);
    const here = createBrowser({ mouse: 30, pad: 600, touch: 60 });
    assert.deepEqual(askBeforeLoading(loaded, here.storeOf, TODAY), {
      file: "The file from December 20, 2026 has your settings and skins and 2 h 0 min of play.",
      here: "It replaces what is saved here: your settings and skins and under a minute of play.",
      stays: "Your controller and touch career numbers stay.",
    });
    const nothing = createBrowser();
    assert.deepEqual(askBeforeLoading({ savedOn: null, settings: null, careers: { mouse: emptyCareer(TODAY) } }, nothing.storeOf, TODAY), {
      file: "The file has an empty career.",
      here: "It replaces what is saved here: an empty career.",
      stays: "Your settings and skins stay.",
    });
  });
});
