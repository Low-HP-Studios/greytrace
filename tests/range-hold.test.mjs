import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { RangeHold } = await loadModule("/src/game/audio/range-hold.ts");
const { CEILING, makeCeilingCurve } = await loadModule("/src/game/audio/ceiling.ts");
const { MenuSounds } = await loadModule("/src/game/audio/menu-sounds.ts");

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

describe("the range's sounds in a pause", () => {
  let context, hold, hidden, hadDocument;

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    hidden = false;
    hadDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: { get hidden() { return hidden; } } });
    context = {
      state: "suspended",
      currentTime: 0,
      destination: {},
      createGain: () => ({
        connect: (next) => next,
        gain: {
          value: 1,
          cancelScheduledValues: () => undefined,
          setValueAtTime(value) { this.value = value; },
          linearRampToValueAtTime(value) { this.value = value; },
        },
      }),
      createWaveShaper: () => ({ connect: (next) => next }),
      resume: async () => { context.state = "running"; },
      suspend: async () => { context.state = "suspended"; },
    };
    hold = new RangeHold(context);
  });
  afterEach(() => {
    mock.timers.reset();
    if (hadDocument) Object.defineProperty(globalThis, "document", hadDocument);
    else delete globalThis.document;
  });

  test("they stop after a short fade, and go on at once", async () => {
    hold.start();
    await settle();
    assert.ok(hold.canPlay);
    hold.set(true);
    assert.deepEqual([hold.canPlay, context.state, hold.input.gain.value], [false, "running", 0]);
    mock.timers.tick(100);
    assert.equal(context.state, "suspended");
    hold.set(false);
    // The reload of the first frame back plays its click although the context is only waking up.
    assert.ok(hold.canPlay);
    await settle();
    assert.deepEqual([hold.canPlay, context.state, hold.input.gain.value], [true, "running", 1]);
  });

  test("a pause shorter than the fade does not stop them late", async () => {
    hold.start();
    await settle();
    hold.set(true);
    hold.set(false);
    mock.timers.tick(1000);
    await settle();
    assert.deepEqual([hold.canPlay, context.state], [true, "running"]);
  });

  test("a click in the pause menu does not start them, and nothing sounds before the first click", async () => {
    hold.set(true);
    mock.timers.tick(100);
    hold.start();
    await settle();
    assert.deepEqual([hold.canPlay, context.state], [false, "suspended"]);
    hold.set(false);
    await settle();
    assert.equal(context.state, "running");
    const silent = new RangeHold(context);
    context.state = "suspended";
    silent.set(true);
    silent.set(false);
    await settle();
    assert.deepEqual([silent.canPlay, context.state], [false, "suspended"]);
  });

  test("a page in the background stops them without the fade", () => {
    hidden = true;
    hold.start();
    hold.set(true);
    assert.equal(context.state, "suspended");
  });
});

describe("the ceiling over the sounds of the range", () => {
  /** Plays single values through the nodes as a browser works them out (all of them float32). */
  function made() {
    const destination = { got: 0 };
    const all = [];
    const node = (work, more = {}) => {
      const self = { ...more, to: [], connect(next) { this.to.push(next); return next; } };
      self.take = (value) => { for (const next of self.to) if (next === destination) destination.got = Math.fround(destination.got + work(self, value)); else next.take(work(self, value)); };
      all.push(self);
      return self;
    };
    const context = {
      destination,
      createGain: () => node(({ gain }, value) => Math.fround(value * gain.value), { gain: { value: 1 } }),
      createWaveShaper: () => node(({ curve }, value) => {
        const at = Math.min(curve.length - 1, Math.max(0, ((curve.length - 1) / 2) * (value + 1)));
        const from = Math.min(curve.length - 2, Math.floor(at));
        return Math.fround((1 - (at - from)) * curve[from] + (at - from) * curve[from + 1]);
      }, { oversample: "none" }),
    };
    const { input } = new RangeHold(context);
    return { all, hear: (value) => { destination.got = 0; input.take(Math.fround(value)); return destination.got; } };
  }
  const db = (value) => 20 * Math.log10(value);

  test("a sound under it is the same to the last digit", () => {
    const { hear, all } = made();
    for (let i = -8400; i <= 8400; i += 7) assert.equal(hear(i / 10_000), Math.fround(i / 10_000));
    assert.ok(db(CEILING.from) > -1.6 && db(CEILING.from) < -1);
    // Oversampling would come late and shift the two ways against each other.
    assert.ok(all.every(({ oversample = "none" }) => oversample === "none"));
  });

  test("nothing gets through above it, and louder never sounds softer", () => {
    const { hear } = made();
    let last = 0;
    for (let i = 0; i <= 16_000; i += 1) {
      const loud = hear(i / 1000);
      assert.ok(loud <= CEILING.top + 1e-4 && loud >= last - 1e-4, `${i / 1000}: ${loud}`);
      assert.ok(Math.abs(hear(-i / 1000) + loud) < 1e-6);
      last = loud;
    }
    assert.ok(db(CEILING.top + 1e-4) < -0.1);
    // No step where it begins.
    const { from } = CEILING;
    assert.ok(Math.abs(hear(from + 0.01) - from - 0.01) < 1e-3);
  });

  test("silence stays silence", () => {
    const curve = makeCeilingCurve();
    assert.equal(curve.length % 2, 1);
    assert.equal(curve[(curve.length - 1) / 2], 0);
  });
});

describe("the sounds of buttons", () => {
  let context, sounds, played;

  beforeEach(() => {
    mock.timers.enable({ apis: ["setTimeout"] });
    played = 0;
    const node = () => ({ connect: (next) => next, gain: { value: 1 }, playbackRate: { value: 1 }, start: () => { played += 1; } });
    context = {
      state: "suspended",
      destination: {},
      createGain: node,
      createBufferSource: node,
      resume: async () => { context.state = "running"; },
      // As in a browser, the state follows a little later.
      suspend: async () => { await settle(); context.state = "suspended"; },
    };
    sounds = new MenuSounds(() => context);
  });
  afterEach(() => mock.timers.reset());

  test("their context rests by itself after the last one, also when play starts from the main menu", async () => {
    sounds.play({}, 1, 1);
    await settle();
    mock.timers.tick(4000);
    sounds.play({}, 1, 1);
    mock.timers.tick(4000);
    await settle();
    await settle();
    assert.deepEqual([played, context.state], [2, "running"]);
    mock.timers.tick(1000);
    await settle();
    await settle();
    assert.equal(context.state, "suspended");
    sounds.play({}, 1, 1);
    await settle();
    assert.deepEqual([played, context.state], [3, "running"]);
  });

  test("one in the moment the context goes to rest waits for it to wake", async () => {
    sounds.play({}, 1, 1);
    await settle();
    let wake;
    context.resume = () => new Promise((resolve) => { wake = resolve; });
    mock.timers.tick(5000);
    sounds.play({}, 1, 1);
    assert.deepEqual([played, context.state], [1, "running"]);
    await settle();
    await settle();
    context.state = "running";
    wake();
    await settle();
    assert.equal(played, 2);
  });
});
