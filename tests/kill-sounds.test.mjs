import assert from "node:assert/strict";
import { existsSync, readdirSync, statSync } from "node:fs";
import { beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const {
  DEFAULT_KILL_SOUND, KILL_SOUNDS, KILL_SPACING_MS, KillRun, KillSoundBank, KillVoice, RUN_GAP_MS, RUN_STEPS, killSoundUrls,
  readKillSound,
} = await loadModule("/src/game/audio/kill-sounds.ts");
const { parsePersistedSettings, readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");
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
        playbackRate: { value: 1 },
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
    assert.equal(read({ fov: 60 }).killRise, true);
    for (const odd of ["trumpet", "", 3, null, {}]) assert.equal(readKillSound(odd), DEFAULT_KILL_SOUND);
    for (const { id } of KILL_SOUNDS) assert.equal(read({ killSound: id }).killSound, id);
    assert.equal(read({ killRise: false }).killRise, false);
    assert.equal(readSettingsProfile(JSON.stringify({ settings: { killSound: "off" } })).settings.killSound, "off");
  });

  test("an old save keeps its volume for hits and kills on both", () => {
    const volumes = (audioVolumes) => parsePersistedSettings({ settings: {}, audioVolumes }).audioVolumes;
    assert.equal(volumes({ hit: 0.3 }).kill, 0.3);
    assert.deepEqual([volumes({ hit: 0.3, kill: 0.8 }).hit, volumes({ hit: 0.3, kill: 0.8 }).kill], [0.3, 0.8]);
    assert.equal(volumes({}).kill, 1);
  });

  test("every sound with files has all of them, small ones, and there is no file too many", () => {
    const wanted = KILL_SOUNDS.flatMap(({ id }) => [...killSoundUrls(id, false), ...killSoundUrls(id, true)]);
    for (const url of wanted) {
      assert.ok(existsSync(`public${url}`), url);
      assert.ok(statSync(`public${url}`).size < 20_000, `${url} is large`);
    }
    assert.equal(readdirSync("public/assets/audio/kills").length, wanted.length);
    assert.deepEqual([...killSoundUrls("classic", false), ...killSoundUrls("off", true)], []);
  });
});

describe("kills in a row", () => {
  let run;
  beforeEach(() => { run = new KillRun(); });

  test("each quick kill is a step higher, the top step stays, and a wait ends it", () => {
    const steps = [];
    for (let i = 0; i < 7; i += 1) {
      assert.equal(run.next(i * 900), 0, "never late");
      steps.push(run.step);
    }
    assert.deepEqual(steps, [0, 1, 2, 3, 3, 3, 3]);
    run.next(6 * 900 + RUN_GAP_MS);
    assert.equal(run.step, RUN_STEPS.length - 1, "just in time");
    run.next(6 * 900 + 2 * RUN_GAP_MS + 1);
    assert.equal(run.step, 0, "too late");
  });

  test("the steps lie on a scale without half tones next to each other, within a fifth", () => {
    assert.equal(RUN_STEPS[0], 0);
    for (let i = 1; i < RUN_STEPS.length; i += 1) assert.ok(RUN_STEPS[i] - RUN_STEPS[i - 1] >= 2);
    assert.ok(RUN_STEPS.at(-1) <= 7);
  });

  test("two of one shot are heard one after the other, and of a crowd only three", () => {
    assert.deepEqual([0, 0, 0, 0, 0].map((at) => run.next(at)), [0, KILL_SPACING_MS, 2 * KILL_SPACING_MS, null, null]);
    // Soon after that a kill is heard at once again.
    assert.equal(run.next(300), 0);
  });

  test("the way back to the menu ends the run", () => {
    run.next(1000);
    run.next(1100);
    run.reset();
    assert.equal(run.next(1120), 0);
    assert.equal(run.step, 0);
  });
});

describe("the voice", () => {
  test("the newest kill takes over, so a run is no louder than one", () => {
    const { context, sounds } = fakeContext();
    const voice = new KillVoice();
    for (let i = 0; i < 3; i += 1) voice.play(context, {}, {}, 10 + i * 0.1, i);
    assert.deepEqual(sounds.map(({ at }) => at), [10, 10.1, 10.2]);
    for (let i = 0; i < 2; i += 1) {
      assert.deepEqual(sounds[i].gain.gain.ramps[0], [1, sounds[i + 1].at]);
      assert.equal(sounds[i].gain.gain.ramps[1][0], 0);
      assert.ok(sounds[i].until < sounds[i + 1].at + 0.1);
    }
    assert.equal(sounds[2].until, undefined, "the last one rings out");
    assert.ok(Math.abs(sounds[2].playbackRate.value - 2 ** (RUN_STEPS[2] / 12)) < 1e-9);
  });

  test("a sound that has ended is let go, and the next one leaves it alone", () => {
    const { context, sounds } = fakeContext();
    const voice = new KillVoice();
    voice.play(context, {}, {}, 10, 0);
    sounds[0].onended();
    voice.play(context, {}, {}, 12, 0);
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
  const start = (ctx, output) => { outputs.push(output); new KillVoice().play(ctx, output, {}, ctx.currentTime, 0); };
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
