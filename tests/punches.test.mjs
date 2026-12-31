import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { WeaponSystem } = await loadModule("/src/game/Weapon.ts");
const { WEAPON_IDS, getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { isReallyInAir } = await loadModule("/src/game/scene/runtime/punches.ts");
const { MELEE_SOUNDS, MeleeSounds, PUNCHES, PUNCHES_URL } = await loadModule("/src/game/audio/melee-sounds.ts");
const { FightVoice, VOICE, VOICE_LEADS_S, VoiceRule, voiceOf, voiceUrl } = await loadModule("/src/game/audio/fight-voice.ts");
const { loadTakes } = await loadModule("/src/game/audio/takes.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");

const RATES = [30, 60, 144, 200];
const { fireMs, wholeMs } = MELEE.punch;

/** `id` up and full. `punch()` is what the game asks of the gun when the left hand goes. */
function hold(id, rate) {
  const weapon = new WeaponSystem(() => 0.5);
  const camera = new THREE.PerspectiveCamera();
  const frameMs = 1000 / rate;
  const range = {
    weapon, frameMs, now: 10_000, shots: [],
    frame() {
      range.now += frameMs;
      range.shots.push(...weapon.update(frameMs / 1000, range.now, camera).filter(({ pelletIndex }) => pelletIndex === 0));
    },
    run(ms) {
      for (const end = range.now + ms; range.now < end - 1e-6;) range.frame();
    },
    until(done) {
      for (const from = range.now; !done();) {
        assert.ok(range.now - from < 8000, "never happened");
        range.frame();
      }
    },
    ammo: () => weapon.getLoadoutState().slotA.magAmmo,
    reload: () => weapon.getReloadState(range.now),
    punch() {
      range.punchedAt = range.now;
      return weapon.lendLeftHand(range.now + fireMs, range.now + wholeMs, range.now);
    },
    since: () => range.now - range.punchedAt,
  };
  weapon.equipSlotWithWeapon("slotA", id, { infiniteReserveAmmo: true });
  weapon.equipSlotWithWeapon("slotB", "wren", { infiniteReserveAmmo: true });
  weapon.setActiveSlot("slotA", range.now);
  range.run(1500);
  return range;
}
const click = ({ weapon, now }) => {
  weapon.pressTrigger(now);
  weapon.releaseTrigger();
};
const about = (value, wanted, slack, text) => assert.ok(value >= wanted - 1e-6 && value <= wanted + slack + 1e-6, `${text}: ${value} instead of ${wanted}`);

describe("the gun while the left hand punches", () => {
  for (const rate of RATES) {
    test(`a held trigger rests until the hand is nearly back, at ${rate} frames a second`, () => {
      const range = hold("grinder", rate);
      range.weapon.pressTrigger(range.now);
      range.run(300);
      range.punch();
      const before = range.shots.length;
      range.until(() => range.shots.length > before);
      about(range.since(), fireMs, range.frameMs, "first shot");
      const next = range.shots.length;
      range.run(300);
      assert.ok(range.shots.length > next, "and goes on");
    });

    test(`a click during it waits as an early one does, at ${rate} frames a second`, () => {
      const range = hold("forge", rate);
      range.punch();
      range.run(100);
      click(range);
      range.run(500);
      assert.equal(range.shots.length, 0, "too early to wait");
      range.punch();
      range.run(fireMs - 100);
      click(range);
      range.until(() => range.shots.length > 0);
      about(range.since(), fireMs, range.frameMs, "waited");
    });

    test(`a reload is cut and starts again by itself, at ${rate} frames a second`, () => {
      const range = hold("arc", rate);
      const { magazine, reloadMs } = getWeapon("arc");
      for (let i = 0; i < 5; i += 1) {
        click(range);
        range.run(200);
      }
      const left = range.ammo();
      assert.ok(left < magazine);
      range.weapon.beginReload(range.now);
      range.run(300);
      assert.equal(range.punch(), true, "one was cut");
      assert.equal(range.reload().active, false);
      assert.equal(range.weapon.isReloadWaiting(), true);
      assert.equal(range.ammo(), left);
      range.until(() => range.reload().active);
      about(range.since(), wholeMs, range.frameMs, "starts again");
      assert.equal(range.weapon.isReloadWaiting(), false);
      range.until(() => !range.reload().active);
      about(range.since(), wholeMs + reloadMs, range.frameMs * 2, "over");
      assert.equal(range.ammo(), magazine);
    });
  }

  test("what was in stays in: after the magazine there is nothing left to start", () => {
    const range = hold("arc", 60);
    click(range);
    range.run(200);
    range.weapon.beginReload(range.now);
    range.until(() => range.ammo() === getWeapon("arc").magazine);
    range.punch();
    range.run(1500);
    assert.equal(range.ammo(), getWeapon("arc").magazine);
    assert.equal(range.reload().active, false);
    assert.equal(range.weapon.isReloadWaiting(), false);
  });

  test("an empty gun reloads by itself, but not before the hand is back; R meanwhile is not lost", () => {
    const range = hold("forge", 60);
    while (range.ammo() > 0) {
      const { length } = range.shots;
      click(range);
      range.until(() => range.shots.length > length);
      range.run(range.ammo() > 0 ? 200 : 0);
    }
    range.punch();
    range.until(() => range.reload().active);
    about(range.since(), wholeMs, range.frameMs, "by itself");

    const other = hold("arc", 60);
    click(other);
    other.run(100);
    other.punch();
    other.run(50);
    assert.equal(other.weapon.beginReload(other.now), false);
    other.until(() => other.reload().active);
    about(other.since(), wholeMs, other.frameMs, "R");
  });

  test("R with a full magazine is nothing that waits", () => {
    const range = hold("arc", 60);
    range.punch();
    range.run(50);
    assert.equal(range.weapon.beginReload(range.now), false);
    assert.equal(range.weapon.isReloadWaiting(), false);
  });

  test("another gun knows nothing of it", () => {
    const range = hold("arc", 60);
    click(range);
    range.run(200);
    range.weapon.beginReload(range.now);
    range.run(200);
    range.punch();
    range.weapon.setActiveSlot("slotB", range.now);
    range.run(2500);
    assert.equal(range.weapon.isReloadWaiting(), false);
    assert.equal(range.reload().active, false);
  });

  test("a burst stops, and the bolt goes on", () => {
    for (const id of WEAPON_IDS.filter((gun) => getWeapon(gun).fireMode === "burst")) {
      const range = hold(id, 60);
      click(range);
      range.until(() => range.shots.length > 0);
      range.punch();
      range.run(1000);
      assert.equal(range.shots.length, 1, id);
    }

    const bolt = hold("pike", 60);
    click(bolt);
    bolt.until(() => bolt.shots.length > 0);
    const firedAt = bolt.now;
    bolt.punch();
    bolt.weapon.pressTrigger(bolt.now);
    bolt.until(() => bolt.shots.length > 1);
    about(bolt.now - firedAt, getWeapon("pike").fireIntervalMs, bolt.frameMs * 2, "the bolt's time is the longer one");
  });

  test("empty hands have nothing to lend", () => {
    const range = hold("arc", 60);
    range.weapon.unarm(range.now);
    range.run(1000);
    assert.equal(range.punch(), false);
    assert.equal(range.weapon.isReloadWaiting(), false);
  });
});

describe("what counts as in the air", () => {
  const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });
  const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
  const block = (z, depth, height) => ({ center: [0, height / 2, z + depth / 2], size: [4, height, depth] });
  const stairs = Array.from({ length: 12 }, (_, i) => block(i * 0.35, 40 - i * 0.35, (i + 1) * 0.2));

  function walk(rate, blocks, { from, yaw, y = 0, sprint, jumpAt = null }) {
    const driver = new MovementDriver(createMoveWorld({
      walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], blockingVolumes: blocks, bounds: wide,
    }));
    let now = 50_000;
    driver.place(0, y, from, yaw, false);
    driver.advance(now, yaw);
    const key = (code, down) => driver.key(code, down, KEYS, {}, now, now);
    key("KeyW", true);
    if (sprint) key("ShiftLeft", true);
    let flying = 0;
    let jumpedAt = null;
    let first = null;
    for (const end = now + 3000; now < end;) {
      now += 1000 / rate;
      if (jumpAt !== null && jumpedAt === null && now > 50_000 + jumpAt) {
        jumpedAt = now;
        key("Space", true);
      }
      driver.advance(now, yaw);
      if (isReallyInAir(driver.view, driver.footing.away)) {
        flying += 1000 / rate;
        first ??= now;
      }
    }
    return { flying, after: first === null ? null : first - jumpedAt };
  }

  for (const rate of RATES) {
    test(`up and down stairs never, a jump at once, a drop off a deck too, at ${rate} frames a second`, () => {
      for (const sprint of [false, true]) {
        assert.equal(walk(rate, stairs, { from: -3, yaw: Math.PI, sprint }).flying, 0, "up");
        assert.equal(walk(rate, stairs, { from: 9, y: 2.4, yaw: 0, sprint }).flying, 0, "down");
      }
      const jump = walk(rate, [], { from: -3, yaw: Math.PI, sprint: true, jumpAt: 500 });
      assert.ok(jump.flying > 300 && jump.after <= 2000 / rate + 20, JSON.stringify(jump));
      assert.ok(walk(rate, [block(0, 10, 2.4)], { from: 4, y: 2.4, yaw: 0, sprint: false }).flying > 200, "a drop");
    });
  }
});

describe("the sounds of a punch", () => {
  /** An audio context that writes down what it plays. */
  function fakeContext() {
    const sounds = [];
    const context = {
      currentTime: 10,
      createGain: () => ({
        gain: { value: 1, ramps: [], setValueAtTime(v, at) { this.ramps.push([v, at]); }, linearRampToValueAtTime(v, at) { this.ramps.push([v, at]); } },
        connect(next) { return next; },
      }),
      createBufferSource: () => ({
        playbackRate: { value: 1 },
        connect(gain) { this.gain = gain; return gain; },
        start(at, offset) { Object.assign(this, { at, offset }); sounds.push(this); },
        stop(at) { this.until = at; },
      }),
      decodeAudioData: async () => ({}),
    };
    return { context, sounds };
  }
  const filled = (without = []) => {
    const bank = new MeleeSounds();
    for (const sound of MELEE_SOUNDS) if (!without.includes(sound)) bank.takes.set(sound, { buffers: [`${sound}1`, `${sound}2`, `${sound}3`], last: 0 });
    return bank;
  };

  /** Seconds in a FLAC file, from its first block. */
  const secondsOf = (url) => {
    const bytes = readFileSync(`public${url}`);
    const rate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
    return ((bytes[21] & 15) * 2 ** 32 + bytes.readUInt32BE(22)) / rate;
  };
  const slotsOf = ({ takes }) => Object.values(takes).reduce((sum, n) => sum + n, 0);

  test("all punches are one file and a voice another, each as long as its list of takes", () => {
    assert.deepEqual(readdirSync("public/assets/audio/melee").filter((name) => name.endsWith(".flac")), ["punches.flac"]);
    assert.deepEqual(readdirSync("public/assets/audio/melee/voice").sort(), ["female.flac", "male.flac"]);
    assert.deepEqual(Object.keys(PUNCHES.takes), [...MELEE_SOUNDS]);
    for (const [url, list] of [[PUNCHES_URL, PUNCHES], [voiceUrl("male"), VOICE], [voiceUrl("female"), VOICE]]) {
      assert.ok(Math.abs(secondsOf(url) - slotsOf(list) * list.slotS) < 1e-6, url);
      assert.ok(statSync(`public${url}`).size < 130_000, url);
    }
  });

  test("the takes come out of the file at their own places, also at another rate", async () => {
    for (const sampleRate of [48_000, 44_100]) {
      const make = (length) => ({ sampleRate, data: new Float32Array(length), getChannelData() { return this.data; } });
      const file = make(Math.round(3 * 0.22 * sampleRate));
      [0, 1, 2].forEach((slot) => { file.data[Math.round(slot * 0.22 * sampleRate)] = slot + 1; });
      const context = { sampleRate, createBuffer: (_, length) => make(length), decodeAudioData: async () => file };
      const { fetch } = globalThis;
      globalThis.fetch = async () => new Response(new Uint8Array(8));
      try {
        const cut = await loadTakes(context, "/assets/audio/made-up.flac", { slotS: 0.22, takes: { a: 2, b: 1 } });
        assert.deepEqual([...cut].map(([name, buffers]) => [name, buffers.map(({ data }) => data[0])]), [["a", [1, 2]], ["b", [3]]]);
        for (const { data } of [...cut.values()].flat()) assert.ok(data.subarray(1).every((v) => v === 0));
      } finally {
        globalThis.fetch = fetch;
      }
    }
  });

  test("a heavy one has an arm and a hit of its own, and is lower and louder on a wall", () => {
    const { context, sounds } = fakeContext();
    const bank = filled();
    bank.swing(context, {}, 0, "heavy");
    for (const on of ["body", "head", "wall"]) bank.land(context, {}, on, "heavy");
    bank.land(context, {}, "wall");
    assert.deepEqual(sounds.map(({ buffer }) => buffer.slice(0, -1)), ["heavySwing", "heavy", "heavy", "wall", "wall"]);
    assert.ok(sounds[3].playbackRate.value < sounds[4].playbackRate.value && sounds[3].gain.gain.value > sounds[4].gain.gain.value);
  });

  test("the sounds of his fingers and of the Fantail are there under the names of their cues", () => {
    const takes = {
      fists: { crack: 3, squeeze: 2, knock: 2, neck: 2 },
      fantail: { slash: 3, stab: 2, cut: 3, pierce: 2, wall: 3, tick: 4, catch: 3, clap: 2, away: 1 },
    };
    for (const [folder, cues] of Object.entries(takes)) {
      const names = Object.entries(cues).flatMap(([cue, n]) => (n === 1 ? [`${cue}.flac`] : Array.from({ length: n }, (_, i) => `${cue}-${i + 1}.flac`)));
      assert.deepEqual(readdirSync(`public/assets/audio/melee/${folder}`).sort(), names.sort());
    }
  });

  describe("his voice", () => {
    /** A man with all his takes. */
    const speaking = async (rule) => {
      const voice = new FightVoice(rule);
      voice.choose("male");
      const { context, sounds } = fakeContext();
      for (const sound of ["light", "heavy", "breath"]) voice.buffers.set(sound, [1, 2, 3].slice(0, sound === "breath" ? 2 : 3).map((n) => `${sound}${n}`));
      return { voice, context, sounds };
    };
    const every = { speaks: () => true };

    test("each body has its own", () => {
      assert.deepEqual([voiceOf("m-noedge"), voiceOf("f-swat")], ["male", "female"]);
    });

    test("with every heavy punch, and with about every third light one, never with all or none of four", () => {
      const rule = new VoiceRule(createRandom(7));
      for (let i = 0; i < 20; i += 1) assert.ok(rule.speaks("heavy"));
      const heard = Array.from({ length: 3000 }, () => rule.speaks("light"));
      const share = heard.filter(Boolean).length / heard.length;
      assert.ok(share > 0.3 && share < 0.37, `${share}`);
      for (let i = 1; i < heard.length - 3; i += 1) {
        assert.ok(!(heard[i] && heard[i - 1]));
        assert.ok(heard.slice(i, i + 4).some(Boolean));
      }
    });

    test("never the same take twice in a row", async () => {
      const { voice, context, sounds } = await speaking(every);
      for (let i = 0; i < 60; i += 1) voice.effort(context, {}, i % 7 === 0 ? "heavy" : "light", i, 0);
      for (let i = 0; i < 20; i += 1) voice.breath(context, {});
      for (const kind of ["light", "heavy", "breath"]) {
        const played = sounds.map(({ buffer }) => buffer).filter((name) => name.startsWith(kind));
        assert.ok(new Set(played).size === (kind === "breath" ? 2 : 3));
        for (let i = 1; i < played.length; i += 1) assert.notEqual(played[i], played[i - 1]);
      }
    });

    test("he begins just before the fist lands, waits with a fist that waits, and says it once", async () => {
      const { voice, context, sounds } = await speaking(every);
      voice.effort(context, {}, "heavy", 1, 0.32);
      assert.ok(Math.abs(sounds[0].at - (10 + 0.32 - VOICE_LEADS_S.heavy)) < 1e-9);
      context.currentTime = 10.1;
      voice.stop(context);
      assert.ok("until" in sounds[0]);
      context.currentTime = 10.2;
      voice.effort(context, {}, "heavy", 1, 0.16);
      assert.deepEqual([sounds.length, sounds[1].buffer], [2, sounds[0].buffer]);
      // It is out: neither a cut nor another wait changes it, not even when it is over.
      context.currentTime = 10.35;
      voice.stop(context);
      voice.effort(context, {}, "heavy", 1, 0.1);
      sounds[1].onended();
      voice.effort(context, {}, "heavy", 1, 0.1);
      assert.deepEqual([sounds.length, "until" in sounds[1]], [2, false]);
    });

    test("a punch that has none says none after a wait either, and without a voice all is silent", async () => {
      const { voice, context, sounds } = await speaking({ speaks: () => false });
      voice.effort(context, {}, "light", 1, 0.1);
      voice.effort(context, {}, "light", 1, 0.1);
      assert.equal(sounds.length, 0);
      const none = await speaking(every);
      none.voice.choose(null);
      none.voice.effort(none.context, {}, "heavy", 1, 0.1);
      none.voice.breath(none.context, {});
      assert.equal(none.sounds.length, 0);
    });

    test("no fist waits after he has begun", () => {
      // The earliest place at which one waits, and the quickest light and heavy punch.
      assert.ok(MELEE.punch.landMs / 1000 * (1 - 0.38) > VOICE_LEADS_S.light);
      assert.ok(0.32 * 0.5 > VOICE_LEADS_S.heavy);
    });
  });

  test("never the same take twice in a row, and a head sounds a little brighter", () => {
    const { context, sounds } = fakeContext();
    const bank = filled();
    for (let i = 0; i < 30; i += 1) bank.land(context, {}, "body");
    for (let i = 1; i < sounds.length; i += 1) assert.notEqual(sounds[i].buffer, sounds[i - 1].buffer);
    bank.land(context, {}, "head");
    assert.ok(sounds.at(-1).buffer.startsWith("body") && sounds.at(-1).gain.gain.value > 1);
  });

  test("the swing starts later or further in, and fades when the punch is cut", () => {
    const { context, sounds } = fakeContext();
    const bank = filled();
    bank.swing(context, {}, 0.03);
    bank.swing(context, {}, -0.05);
    assert.deepEqual(sounds.map(({ at, offset }) => [+at.toFixed(3), offset]), [[10, 0.03], [10.05, 0]]);
    assert.ok(sounds[0].until <= 10.03, "the one before is gone");
    bank.stopSwing(context);
    assert.deepEqual(sounds[1].gain.gain.ramps.at(-1), [0, 10.02]);
    bank.stopSwing(context);
  });

  test("a missing file is silence", () => {
    const { context, sounds } = fakeContext();
    const bank = filled(["swing", "wall"]);
    bank.swing(context, {}, 0);
    bank.stopSwing(context);
    bank.land(context, {}, "wall");
    assert.equal(sounds.length, 0);
    bank.land(context, {}, "body");
    assert.equal(sounds.length, 1);
  });
});
