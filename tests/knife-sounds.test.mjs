// The sounds of the knife: the files are laid out as the game reads them, a swing meets its landing whatever the time, and a spin never buzzes.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { getKnifeSounds, KNIFE_FILES, KNIFE_LANDS_S, KnifeSounds, knifeSoundUrls, SPIN_HEARD, SpinTicks } = await loadModule("/src/game/audio/knife-sounds.ts");

const { strikes, hand } = KNIFE_FILES.fantail;
const countOf = ({ takes }) => Object.values(takes).reduce((sum, count) => sum + count, 0);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

/** A context whose files say at each sample which slot it is in, and which writes down what was started and what was faded. */
function fakeContext(rate = 1000) {
  const heard = [];
  const node = (extra) => ({ ...extra, connect(next) { this.next = next; return next; } });
  const buffer = (samples) => ({ sampleRate: rate, getChannelData: () => samples });
  const context = {
    currentTime: 5,
    createBuffer: (_, length) => buffer(new Float32Array(length)),
    createGain: () => node({ gain: {
      value: 1, ramps: [], cancelScheduledValues() {}, setValueAtTime(value) { this.from = value; },
      linearRampToValueAtTime(value, at) { this.ramps.push([value, at - context.currentTime]); },
    } }),
    createBufferSource: () => node({
      playbackRate: { value: 1 },
      start(at, from) { heard.push({ slot: this.buffer.getChannelData()[0], late: at - context.currentTime, from, rate: this.playbackRate.value, gain: this.next.gain }); },
      stop() {},
    }),
    decodeAudioData: async (bytes) => {
      const file = new TextDecoder().decode(bytes).includes("strikes") ? strikes : hand;
      const slot = Math.round(file.slotS * rate);
      return buffer(Float32Array.from({ length: slot * countOf(file) }, (_, i) => Math.floor(i / slot)));
    },
  };
  return { heard, context };
}

const made = fakeContext();
const bank = new KnifeSounds();
const known = globalThis.fetch;
globalThis.fetch = async (url) => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(String(url)).buffer });
try {
  await bank.load(made.context, "fantail");
} finally {
  globalThis.fetch = known;
}
const listen = (run) => {
  made.heard.length = 0;
  run();
  return [...made.heard];
};
/** The sound a slot belongs to. */
const soundOf = ({ takes }, slot) => Object.entries(takes).flatMap(([sound, count]) => Array(count).fill(sound))[slot];

describe("the sounds of the knife", () => {
  test("two files, as long as their slots, and small", () => {
    const urls = knifeSoundUrls("fantail");
    assert.deepEqual(urls.map((url) => url.split("/").at(-1)).sort(), readdirSync("public/assets/audio/melee/fantail").sort());
    let bytes = 0;
    [strikes, hand].forEach((file, i) => {
      const flac = readFileSync(`public${urls[i]}`);
      bytes += flac.length;
      assert.equal(flac.readUIntBE(18, 3) >> 4, 48000);
      assert.equal(((flac[20] >> 1) & 7) + 1, 1, "mono");
      assert.equal((flac[21] & 15) * 2 ** 32 + flac.readUInt32BE(22), countOf(file) * Math.round(file.slotS * 48000), urls[i]);
    });
    assert.ok(bytes < 360_000, String(bytes));
  });

  test("every sound plays its own takes, never one twice in a row, and with four or more none of the last two", () => {
    const play = { slash: "strike", heavy: "strike", stab: "strike", cut: "land", rip: "land", pierce: "land", wall: "land", wallMetal: "land" };
    for (const sound of getKnifeSounds("fantail")) {
      if (sound === "tick") continue;
      const file = sound in strikes.takes ? strikes : hand;
      const slots = listen(() => {
        for (let i = 0; i < 90; i += 1) {
          if (play[sound]) bank[play[sound]](made.context, {}, sound, 0.1);
          else bank.hand(made.context, {}, sound, 1);
        }
      }).map(({ slot }) => slot);
      assert.ok(slots.every((slot) => soundOf(file, slot) === sound), sound);
      assert.equal(new Set(slots).size, file.takes[sound], `${sound}: all of them come`);
      assert.ok(slots.every((slot, i) => slot !== slots[i - 1] && (file.takes[sound] < 4 || slot !== slots[i - 2])), sound);
    }
  });

  test("a swing is there when the blade lands: it waits, or is joined on its way without a click", () => {
    for (const [sound, lands] of Object.entries(KNIFE_LANDS_S)) {
      for (const landsIn of [0.08, 0.11, 0.15, 0.2, 0.26, 0.32]) {
        const [{ late, from, gain }] = listen(() => bank.strike(made.context, {}, sound, landsIn));
        near(late - from + lands, landsIn);
        assert.ok(late === 0 || from === 0);
        assert.equal(gain.ramps.length > 0 && gain.from === 0, from > 0);
      }
    }
  });

  test("on what it meets the air ends, softly, and a hit is never cut short", () => {
    const [swing, cut] = listen(() => {
      bank.strike(made.context, {}, "slash", 0.18);
      bank.land(made.context, {}, "cut");
      bank.stop(made.context, "strike");
    });
    assert.deepEqual(swing.gain.ramps.map(([level]) => level), [0]);
    assert.ok(swing.gain.ramps[0][1] > 0.03);
    assert.equal(cut.gain.ramps.length, 0);
  });

  test("a spin: one by one it ticks, fast turns are smaller, quieter the faster, as loud in all, and never higher", () => {
    let last = Infinity;
    for (const turns of [2.5, 4, 5.5, 7, 10, 14]) {
      const ticks = new SpinTicks();
      ticks.next(0);
      assert.deepEqual([ticks.sound, ticks.level], ["tick", 1], "the first one");
      for (let i = 1; i < 5; i += 1) ticks.next(i / turns);
      assert.equal(ticks.sound, 1 / turns < SPIN_HEARD.apartS ? "turn" : "tick");
      assert.ok(ticks.level <= last && ticks.level >= SPIN_HEARD.least);
      if (ticks.sound === "turn" && ticks.level > SPIN_HEARD.least) near(ticks.level ** 2 * turns, 1 / SPIN_HEARD.apartS);
      last = ticks.level;
      ticks.next(100);
      assert.equal(ticks.sound, "tick");
    }
    const spun = listen(() => {
      for (let i = 0; i < 60; i += 1) {
        made.context.currentTime += 1 / 7;
        bank.hand(made.context, {}, "tick", 1);
      }
    }).slice(1);
    assert.ok(spun.every(({ slot }) => soundOf(hand, slot) === "turn"));
    assert.ok(spun.every(({ slot }, i) => slot !== spun[i - 1]?.slot && slot !== spun[i - 2]?.slot));
    assert.ok(spun.every(({ rate }) => Math.abs(rate - 1) <= 0.0201));
  });

  test("a missing file is silence", () => {
    const empty = new KnifeSounds();
    const context = { currentTime: 1 };
    empty.strike(context, {}, "slash", 0.2);
    empty.land(context, {}, "cut");
    empty.hand(context, {}, "tick", 1);
    empty.stop(context, "hand");
  });

  test("every recording that the script cuts from is on the list of sources", () => {
    const script = readFileSync("scripts/audio/make_melee_sounds.py", "utf8");
    const record = readFileSync("public/assets/ATTRIBUTION.md", "utf8");
    const used = new Set([...script.matchAll(/"(\d{6}|s\d{4})"/g)].map(([, name]) => name));
    assert.ok(used.size > 20);
    for (const name of used) assert.ok(record.includes(/^s/.test(name) ? name : `https://freesound.org/s/${name}/`), name);
  });
});
