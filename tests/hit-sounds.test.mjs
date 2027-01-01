// What a hit sounds like: one sound for a body and one for a head, for every gun, and a kill has none of its own.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { HIT_SHEET, HitVoice, SKIN_HIT_SHEETS, SPRAY } = await loadModule("/src/game/audio/hit-sounds.ts");
const { TakeSheet } = await loadModule("/src/game/audio/take-sheet.ts");
const { DEFAULT_GAME_SETTINGS, parsePersistedSettings, readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");
const { COLLECTIONS } = await loadModule("/src/game/weapons/collections/index.ts");
const { WEAPON_CATALOG } = await loadModule("/src/game/weapons/catalog.ts");

/** A context that stands at `currentTime` and writes down what starts, what its level does and when it stops. */
function makeEar(sheetPlan = HIT_SHEET) {
  const heard = [];
  const context = {
    currentTime: 0,
    createGain: () => {
      const plan = [];
      return {
        plan,
        connect: (to) => to,
        gain: {
          cancelAndHoldAtTime(at) { plan.push(["hold", at]); },
          setValueAtTime(value, at) { plan.push([value, at]); },
          linearRampToValueAtTime(value, at) { plan.push([value, at]); },
        },
      };
    },
    createBufferSource: () => {
      const sound = {
        playbackRate: { value: 1 }, stops: Infinity,
        connect(gain) { this.plan = gain.plan; return gain; },
        start(at, from) { Object.assign(this, { at, slot: Math.round(from / sheetPlan.slotS) }); heard.push(this); },
        stop(at) { this.stops = at; },
      };
      return sound;
    },
  };
  const sheet = new TakeSheet(sheetPlan);
  sheet.buffer = {};
  const voice = new HitVoice();
  const hit = (ms, kind = "body") => {
    context.currentTime = ms / 1000;
    voice.play(context, {}, sheet, kind, ms);
  };
  return { heard, hit, voice };
}

describe("hits in a row", () => {
  test("a single hit is heard whole, a head has takes of its own", () => {
    const { heard, hit } = makeEar();
    hit(0);
    hit(1000, "head");
    assert.deepEqual(heard.map(({ plan, stops }) => [plan.filter(([value]) => value !== "hold").length, stops]).at(-1), [0, Infinity]);
    assert.ok(heard[0].slot < HIT_SHEET.takes.body && heard[1].slot >= HIT_SHEET.takes.body);
  });

  test("the pellets of one shell are one sound, and a head among them is heard", () => {
    const { heard, hit } = makeEar();
    for (let i = 0; i < 9; i += 1) hit(100);
    assert.equal(heard.length, 1);
    hit(104, "head");
    assert.equal(heard.length, 2);
    assert.ok(heard[1].slot >= HIT_SHEET.takes.body);
    for (const kind of ["head", "body", "head"]) hit(106, kind);
    assert.equal(heard.length, 2);
  });

  test("every bullet of the fastest gun is heard, one at a time, short, and never the same take twice in a row", () => {
    const fastest = Math.min(...Object.values(WEAPON_CATALOG).map(({ fireIntervalMs, burst }) => burst?.intervalMs ?? fireIntervalMs).filter(Number.isFinite));
    assert.ok(fastest > SPRAY.togetherMs + 1000 / 60, `${fastest} ms: two bullets in neighbouring frames would be one sound`);
    const { heard, hit } = makeEar();
    for (let i = 0; i < 200; i += 1) hit(i * fastest);
    assert.equal(heard.length, 200);
    for (const [i, { at, stops, slot }] of heard.entries()) {
      if (i === 0) continue;
      assert.notEqual(slot, heard[i - 1].slot);
      assert.ok(stops <= at + SPRAY.goneS + 0.01);
      // The one before is gone almost at once.
      assert.ok(heard[i - 1].stops <= at + SPRAY.takeoverS + 0.01, `${i}`);
    }
  });

  test("the way back to the menu starts over", () => {
    const { heard, hit, voice } = makeEar();
    hit(5000);
    voice.forget();
    hit(10);
    assert.equal(heard.length, 2);
    assert.equal(heard[1].stops, Infinity);
  });
});

describe("no choice and no sound of a kill", () => {
  test("old saves and pasted profiles with the old fields load, and the fields are gone", () => {
    for (const killSound of ["real", "mallet", "classic", "off", "trumpet", 3, null]) {
      const old = {
        killVersion: 1, audioVolumes: { master: 0.5, hit: 0.3, kill: 0.8 },
        settings: { fov: 61, killSound, skinKillSounds: false, killRise: true },
      };
      for (const { settings, audioVolumes } of [parsePersistedSettings(old), readSettingsProfile(JSON.stringify(old))]) {
        assert.equal(settings.fov, 61);
        assert.deepEqual(Object.keys(settings).filter((key) => /kill/i.test(key)), []);
        assert.deepEqual([audioVolumes.master, audioVolumes.hit, "kill" in audioVolumes], [0.5, 0.3, false]);
      }
    }
    assert.deepEqual(Object.keys(DEFAULT_GAME_SETTINGS).filter((key) => /kill/i.test(key)), []);
  });

  test("every gun in Strake has the hits of Strake, for body and head, and no file of a kill is left", () => {
    for (const look of Object.values(COLLECTIONS.strake)) assert.ok(SKIN_HIT_SHEETS[look.hitSound].takes.head > 1);
    for (const { url } of [HIT_SHEET, ...Object.values(SKIN_HIT_SHEETS)]) assert.ok(existsSync(`public${url}`), url);
    assert.ok(!readdirSync("public/assets/audio").includes("kills"));
  });
});
