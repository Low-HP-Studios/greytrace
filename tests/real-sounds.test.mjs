// Hits, walls, cases and the player's own feet: the files are laid out as the game reads them, and what is heard when.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { HIT_SHEET, SKIN_HIT_SHEETS, WALL_HEARD, WALL_SHEET, WallSpacing } = await loadModule("/src/game/audio/hit-sounds.ts");
const { MOVE_SHEET, SurfaceStepPlayer } = await loadModule("/src/game/audio/surface-steps.ts");
const { MOVES_SHEET } = await loadModule("/src/game/audio/moves-sounds.ts");
const { CASE_SHEETS, CASE_SOUNDS, caseSheetsOf } = await loadModule("/src/game/audio/case-sounds.ts");
const { TakeSheet } = await loadModule("/src/game/audio/take-sheet.ts");
const { WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");

const SHEETS = [HIT_SHEET, ...Object.values(SKIN_HIT_SHEETS), WALL_SHEET, MOVE_SHEET, MOVES_SHEET, ...Object.values(CASE_SHEETS)];

/** Rate, channels and samples of a FLAC, out of its first block. */
function readFlac(url) {
  const file = readFileSync(`public${url}`);
  assert.equal(file.toString("latin1", 0, 4), "fLaC", url);
  return {
    rate: file.readUIntBE(18, 3) >> 4, channels: ((file[20] >> 1) & 7) + 1,
    samples: (file[21] & 15) * 2 ** 32 + file.readUInt32BE(22), bytes: file.length,
  };
}

/** Writes down what was started: the file, from where, how long, and through what. */
function fakeContext(rate) {
  const heard = [];
  const node = (extra = {}) => ({ ...extra, connect(next) { this.next = next; return next; } });
  return {
    heard,
    context: {
      currentTime: 5, sampleRate: rate,
      createGain: () => node({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} } }),
      createBiquadFilter: () => node({ filter: true, frequency: { value: 0 } }),
      createBufferSource: () => node({
        playbackRate: { value: 1 },
        start(at, from, lasts) { heard.push({ file: this.buffer.file, at, from, lasts, rate: this.playbackRate.value, next: this.next }); },
      }),
      decodeAudioData: async (bytes) => ({
        file: new TextDecoder().decode(bytes).split("/").at(-1), duration: 1, numberOfChannels: 1, getChannelData: () => new Float32Array([0.5]),
      }),
    },
  };
}

async function withFiles(run) {
  const known = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(String(url)).buffer });
  try { return await run(); } finally { globalThis.fetch = known; }
}

/** Samples of a 16-bit mono WAV. */
function readWav(path) {
  const wav = readFileSync(path);
  const from = wav.indexOf("data") + 8;
  return Float32Array.from({ length: (wav.length - from) >> 1 }, (_, i) => wav.readInt16LE(from + i * 2) / 32768);
}

test("every shot is heard at once, does not click at its ends, is not cut flat, and no take stands out", () => {
  for (const id of WEAPON_IDS) {
    const energies = [1, 2, 3].map((take) => {
      const shot = readWav(`public/assets/audio/weapons/${id}/shot_${take}.wav`);
      const peak = shot.reduce((most, v) => Math.max(most, Math.abs(v)), 0);
      const name = `${id} ${take}`;
      assert.ok(peak <= 0.8914, `${name}: peak ${peak}`);
      assert.ok(shot.filter((v) => Math.abs(v) > peak * 0.999).length < 6, `${name}: flat at the top`);
      assert.ok(shot.findIndex((v) => Math.abs(v) > peak / 2) < 48 * 5, `${name}: comes late`);
      assert.ok(Math.abs(shot[0]) < 0.002 && Math.abs(shot.at(-1)) < 0.002, `${name}: a click`);
      return 10 * Math.log10(shot.reduce((sum, v) => sum + v * v, 0));
    });
    assert.ok(Math.max(...energies) - Math.min(...energies) < 2.5, `${id}: ${energies}`);
  }
});

describe("files with several takes", () => {
  test("each is as long as its slots, mono, and small", () => {
    for (const plan of SHEETS) {
      const { rate, channels, samples, bytes } = readFlac(plan.url);
      const slots = Object.values(plan.takes).reduce((sum, count) => sum + count, 0);
      assert.deepEqual([rate, channels, samples], [48000, 1, Math.round(slots * plan.slotS * 48000)], plan.url);
      assert.ok(bytes < 220_000, `${plan.url}: ${bytes}`);
    }
  });

  test("a take starts at its slot and never comes twice in a row; a left foot gets a left one", async () => {
    const { context, heard } = fakeContext(48123);
    const sheet = new TakeSheet({ url: "/assets/audio/made-up.flac", slotS: 0.5, takes: { one: 3, two: 4 } });
    assert.equal(sheet.play(context, {}, "one"), null, "not there yet");
    await withFiles(() => sheet.load(context));
    for (const [kind, foot, slots] of [["one", undefined, [0, 1, 2]], ["two", undefined, [3, 4, 5, 6]], ["two", "left", [3, 5]], ["two", "right", [4, 6]]]) {
      heard.length = 0;
      for (let i = 0; i < 80; i += 1) sheet.play(context, {}, kind, { foot });
      const seen = heard.map(({ from }) => from / 0.5);
      assert.deepEqual([...new Set(seen)].sort(), slots);
      assert.ok(seen.every((slot, i) => slot !== seen[i - 1]));
      assert.ok(heard.every(({ lasts, at }) => lasts === 0.5 && at === 5));
    }
  });
});

describe("a bullet in a wall", () => {
  test("near ones only, the nearer the louder, and of a spray and of pellets only some", () => {
    const { fullM, goneM, apartMs } = WALL_HEARD;
    const at = (metres) => new WallSpacing().next(0, metres);
    assert.equal(at(1), 1);
    assert.equal(at(fullM), 1);
    assert.ok(at(8) > at(14) && at(14) > at(20));
    for (const metres of [goneM, 40, 70]) assert.equal(at(metres), 0);

    const spacing = new WallSpacing();
    assert.deepEqual([0, 0, 0, apartMs - 1, apartMs].map((ms) => spacing.next(ms, 2)), [1, 0, 0, 0, 1]);
    // One that is too far to be heard does not take the place of a near one.
    spacing.next(500, 60);
    assert.equal(spacing.next(501, 2), 1);
    spacing.reset();
    assert.equal(spacing.next(0, 2), 1, "the clock of the next run may stand lower");
  });
});

describe("cases", () => {
  test("every gun has a sound for its cases, four files do for all, and no gun keeps one of its own", () => {
    for (const id of WEAPON_IDS) {
      assert.ok(CASE_SOUNDS[id], id);
      assert.ok(Math.abs(CASE_SOUNDS[id].rate - 1) <= 0.061, `${id} is too far from the recording`);
      for (const kind of caseSheetsOf(id)) assert.ok(existsSync(`public${CASE_SHEETS[kind].url}`));
      assert.deepEqual(readdirSync(`public/assets/audio/weapons/${id}`).filter((name) => /^(casing|link)_/.test(name)), []);
    }
    assert.deepEqual(caseSheetsOf("grinder"), ["rifle", "link"]);
    assert.equal(readdirSync("public/assets/audio/weapons/cases").length, Object.keys(CASE_SHEETS).length);
  });
});

describe("the player's own feet", () => {
  test("left and right take turns with their takes, a sprint has steps of its own, soft ground is duller", async () => {
    const { context, heard } = fakeContext(48321);
    const feet = new SurfaceStepPlayer(context, {});
    await withFiles(() => feet.preload());
    const listen = (run) => { heard.length = 0; run(); return heard.map(({ file }) => file); };
    const walk = (surface, foot, sprints = false) => listen(() => { for (let i = 0; i < 12; i += 1) feet.play(surface, foot, 1.1, sprints); });
    assert.deepEqual(new Set(walk("concrete", "left")), new Set(["concrete_1.ogg", "concrete_3.ogg"]));
    assert.deepEqual(new Set(walk("rubber", "right")), new Set(["rubber_2.ogg", "rubber_4.ogg"]));
    for (const files of [walk("concrete", "left"), walk("rubber", "right"), walk("sand", "left"), walk("water", "right")]) {
      assert.ok(files.every((file, i) => file !== files[i - 1]), files.join());
    }
    assert.deepEqual(new Set(walk("concrete", "right", true)), new Set(["moves.flac"]));
    assert.ok(heard.every(({ from }) => from === MOVE_SHEET.slotS || from === 3 * MOVE_SHEET.slotS), "the right foot");
    assert.ok(walk("sand", "right", true).every((file) => file.startsWith("sand")));

    listen(() => feet.land("concrete"));
    assert.ok(!heard[0].next.filter);
    assert.deepEqual(listen(() => feet.land("sand")).map((file) => file.slice(0, 5)), ["moves", "sand_"]);
    assert.ok(heard[0].next.filter);
    assert.equal(listen(() => { feet.jump("concrete"); feet.slide("concrete", true); feet.slide("concrete", false); feet.crouch(); }).length, 4);
    assert.ok(heard[2].lasts < heard[1].lasts, "without the push it is shorter");

    // A kick off a wall and a throw off a ledge are neither a jump nor each other.
    listen(() => { feet.jump("concrete"); feet.kick(0.9); feet.kick(0.4); feet.throwOn(); });
    const slots = heard.map(({ from }) => Math.round(from / MOVE_SHEET.slotS));
    const first = (kind) => Object.keys(MOVE_SHEET.takes).slice(0, Object.keys(MOVE_SHEET.takes).indexOf(kind)).reduce((sum, name) => sum + MOVE_SHEET.takes[name], 0);
    assert.ok(slots[0] < first("land") && slots[1] >= first("kick") && slots[1] < first("throw") && slots[3] >= first("throw"), slots.join());
    assert.notEqual(slots[1], slots[2]);
    assert.ok(heard[2].next.gain.value < heard[1].next.gain.value, "a late kick is softer");
  });

  test("nothing without a known source is left: the old hit, steps, slides, crouch and buttons are gone", () => {
    const audio = (folder) => readdirSync(`public/assets/audio/${folder}`).sort();
    assert.deepEqual(audio("").filter((name) => /^[^.]+\./.test(name)), ["hits-squash.flac", "hits.flac", "walls.flac"]);
    assert.deepEqual(audio("footsteps"), ["beach", "hall", "moves.flac"]);
    assert.deepEqual(audio("ui"), ["hover.flac", "press.flac"]);
    const record = readFileSync("public/assets/ATTRIBUTION.md", "utf8");
    for (const number of [262516, 321477, 465299, 556648, 587443, 834236]) assert.ok(record.includes(`https://freesound.org/s/${number}/`), String(number));
  });
});
