import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const {
  DEFAULT_KILL_SOUND, KILL_SOUNDS, KILL_SPACING_MS, KillSoundBank, KillSpacing, KillVoice, chooseKillSound, killSoundUrls,
  readKillSound,
} = await loadModule("/src/game/audio/kill-sounds.ts");
const { parsePersistedSettings, readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");
const { COLLECTIONS } = await loadModule("/src/game/weapons/collections/index.ts");
const { MenuSounds } = await loadModule("/src/game/audio/menu-sounds.ts");

/** An audio context that writes down when each sound starts, stops and fades. */
function fakeContext() {
  const sounds = [];
  const context = {
    state: "running",
    currentTime: 10,
    destination: {},
    resume: async () => undefined,
    suspend: async () => undefined,
    close: async () => undefined,
    createGain: () => ({
      gain: {
        value: 1,
        ramps: [],
        setValueAtTime(value, at) { this.ramps.push([value, at]); },
        linearRampToValueAtTime(value, at) { this.ramps.push([value, at]); },
      },
      connect(next) { this.next = next; return next; },
    }),
    createBufferSource() {
      const sound = {
        connect(gain) { this.gain = gain; return gain; },
        start(at) { this.at = at; sounds.push(this); },
        stop(at) { this.until = at; },
      };
      return sound;
    },
  };
  return { context, sounds };
}

describe("which kill sound", () => {
  test("old saves, unknown names and odd values get the default, a known name stays", () => {
    const read = (settings) => parsePersistedSettings({ settings }).settings;
    assert.equal(read({ fov: 60 }).killSound, DEFAULT_KILL_SOUND);
    assert.equal(read({ fov: 60 }).skinKillSounds, true);
    for (const odd of ["trumpet", "", 3, null, {}]) assert.equal(readKillSound(odd), DEFAULT_KILL_SOUND);
    for (const { id } of KILL_SOUNDS) assert.equal(parsePersistedSettings({ killVersion: 1, settings: { killSound: id } }).settings.killSound, id);
    assert.equal(read({ skinKillSounds: false }).skinKillSounds, false);
    assert.equal(readSettingsProfile(JSON.stringify({ settings: { killSound: "off" } })).settings.killSound, "off");
  });

  test("Real comes first and is the default; an old save that never picked anything goes to it, any other choice stays", () => {
    assert.equal(KILL_SOUNDS[0].id, "real");
    assert.equal(DEFAULT_KILL_SOUND, "real");
    const old = (killSound) => parsePersistedSettings({ settings: { killSound } }).settings.killSound;
    assert.equal(old("mallet"), "real", "it was the default, and every save has it");
    for (const { id } of KILL_SOUNDS) if (id !== "mallet") assert.equal(old(id), id);
  });

  test("a save with the setting for rising kills loads as if it had none", () => {
    for (const killRise of [true, false]) {
      const { settings } = parsePersistedSettings({ settings: { killSound: "steel", killRise } });
      assert.deepEqual([settings.killSound, settings.skinKillSounds, "killRise" in settings], ["steel", true, false]);
    }
  });

  test("a skin with a sound of its own is heard over the chosen one, unless that is off or the skins may not", () => {
    for (const { id } of KILL_SOUNDS) {
      assert.equal(chooseKillSound(id, "squash", true), id === "off" ? "off" : "squash");
      assert.equal(chooseKillSound(id, "squash", false), id);
      assert.equal(chooseKillSound(id, null, true), id);
    }
    assert.equal(readKillSound("squash"), DEFAULT_KILL_SOUND, "not a choice of its own");
    assert.ok(Object.values(COLLECTIONS.strake).every((look) => look.killSound === "squash"));
  });

  test("an old save keeps its volume for hits and kills on both", () => {
    const volumes = (audioVolumes) => parsePersistedSettings({ settings: {}, audioVolumes }).audioVolumes;
    assert.equal(volumes({ hit: 0.3 }).kill, 0.3);
    assert.deepEqual([volumes({ hit: 0.3, kill: 0.8 }).hit, volumes({ hit: 0.3, kill: 0.8 }).kill], [0.3, 0.8]);
    assert.equal(volumes({}).kill, 1);
  });

  test("every sound with files has all of them, small ones, and there is no file too many", () => {
    const skins = new Set(Object.values(COLLECTIONS).flatMap((looks) => Object.values(looks).map((look) => look.killSound ?? "off")));
    const wanted = [...KILL_SOUNDS.map(({ id }) => id).filter((id) => id !== "off"), ...skins].flatMap((id) => [...killSoundUrls(id, false), ...killSoundUrls(id, true)]);
    for (const url of wanted) {
      assert.ok(existsSync(`public${url}`), url);
      assert.ok(statSync(`public${url}`).size < 20_000, `${url} is large`);
    }
    assert.equal(readdirSync("public/assets/audio/kills").length, wanted.length);
    assert.deepEqual([...killSoundUrls("classic", false), ...killSoundUrls("off", true)], []);
  });
});

describe("kills in a row", () => {
  let spacing;
  beforeEach(() => { spacing = new KillSpacing(); });

  test("kills with a little time between them are heard at once", () => {
    for (let i = 0; i < 7; i += 1) assert.equal(spacing.next(i * 100), 0);
  });

  test("two of one shot are heard one after the other, and of a crowd only three", () => {
    assert.deepEqual([0, 0, 0, 0, 0].map((at) => spacing.next(at)), [0, KILL_SPACING_MS, 2 * KILL_SPACING_MS, null, null]);
    // Soon after that a kill is heard at once again.
    assert.equal(spacing.next(300), 0);
  });

  test("the way back to the menu starts over", () => {
    spacing.next(1000);
    spacing.next(1100);
    spacing.reset();
    assert.equal(spacing.next(1120), 0);
  });
});

describe("the voice", () => {
  test("the newest kill takes over, so a run is no louder than one", () => {
    const { context, sounds } = fakeContext();
    const voice = new KillVoice();
    for (let i = 0; i < 3; i += 1) voice.play(context, {}, {}, 10 + i * 0.1);
    assert.deepEqual(sounds.map(({ at }) => at), [10, 10.1, 10.2]);
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(sounds[i].gain.gain.ramps[0], [1, sounds[i + 1].at]);
      assert.equal(sounds[i].gain.gain.ramps[1][0], 0);
      assert.ok(sounds[i].until < sounds[i + 1].at + 0.1);
    }
    assert.equal(sounds[2].until, undefined, "the last one rings out");
    assert.ok(sounds.every((sound) => sound.playbackRate === undefined), "all at the same pitch");
  });

  test("a sound that has ended is let go, and the next one leaves it alone", () => {
    const { context, sounds } = fakeContext();
    const voice = new KillVoice();
    voice.play(context, {}, {}, 10);
    sounds[0].onended();
    voice.play(context, {}, {}, 12);
    assert.equal(sounds[0].until, undefined);
  });

  test("the same take never comes twice in a row; without head takes the plain ones are used", async () => {
    const bank = new KillSoundBank();
    const known = globalThis.fetch;
    globalThis.fetch = async (url) => ({ ok: !url.includes("glass_head"), arrayBuffer: async () => new TextEncoder().encode(url).buffer });
    try {
      const context = { sampleRate: 48000, decodeAudioData: async (bytes) => new TextDecoder().decode(bytes) };
      assert.equal(bank.pick("mallet", false), null, "nothing before it is loaded");
      assert.equal(await bank.load(context, "mallet"), true);
      for (const head of [false, true]) {
        let last = null;
        const seen = new Set();
        for (let i = 0; i < 60; i += 1) {
          const take = bank.pick("mallet", head);
          assert.notEqual(take, last);
          assert.equal(take.includes("_head_"), head);
          seen.add(last = take);
        }
        assert.equal(seen.size, killSoundUrls("mallet", head).length);
      }
      assert.equal(await bank.load(context, "glass"), false);
      assert.match(bank.pick("glass", true), /glass_\d/);
      // Without its own head files a skin's head kill is the chosen sound's, never the skin's plain kill.
      assert.match(bank.pick("glass", true, "mallet"), /mallet_head_\d/);
      assert.match(bank.pick("glass", false, "mallet"), /glass_\d/);
      assert.match(bank.pick("squash", true, "mallet"), /mallet_head_\d/);
      assert.equal(bank.pick("squash", true, "classic"), null, "Classic is made in the browser");
    } finally {
      globalThis.fetch = known;
    }
  });
});

test("a sound tried out in the settings goes past the volume of the buttons and ends the one before", () => {
  const { context, sounds } = fakeContext();
  const menu = new MenuSounds(() => context);
  menu.setVolumes(0.5, 0);
  const outputs = [];
  const start = (ctx, output) => { outputs.push(output); new KillVoice().play(ctx, output, {}, ctx.currentTime); };
  menu.preview(0.8, start);
  menu.preview(0.8, start);
  assert.equal(sounds.length, 2);
  assert.equal(outputs[1].gain.value, 0.8);
  assert.equal(outputs[1].next.gain.value, 0.5, "straight into the master volume");
  assert.equal(outputs[0].gain.ramps.at(-1)[0], 0);
  menu.endPreview();
  assert.equal(outputs[1].gain.ramps.at(-1)[0], 0, "ends when he plays on or picks Off");
  menu.dispose();
});
