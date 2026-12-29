// How many pictures a phone draws a second: made-up screens and phones, with their refreshes, script and graphics.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { PhonePace } = await loadModule("/src/game/scene/runtime/phone-pace.ts");
const { DynamicResolutionController, DYNAMIC_RESOLUTION_MIN_SCALE } = await loadModule("/src/game/scene/runtime/dynamic-resolution.ts");

/** The same small unevenness every time. */
function noise(seed) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647 - 0.5;
  };
}

/**
 * A phone: `hz(s)` is its screen, `script` and `graphics(scale)` the ms for a picture. `jitter` ms are in the times the
 * page hears of. `known` is the screen's rate as the menu has read it. Gives every drawn picture as { at, long, fps } in seconds and ms.
 */
function makePhone({ hz, script = () => 2, graphics = () => 2, jitter = 0.3, dynamic = false, pace = new PhonePace(), known = 0 }) {
  const random = noise(7);
  let ms = 1000;
  let graphicsFree = 0;
  let drawnAt = -1;
  let target = 0;
  const sharp = new DynamicResolutionController(true);
  if (dynamic) pace.sharpness = sharp;
  pace.restart(known);
  const pictures = [];
  const run = (seconds) => {
    const from = pictures.length;
    const end = ms + seconds * 1000;
    while (ms < end) {
      const at = ms / 1000 - 1;
      let busyUntil = ms;
      if (pace.frame(ms + random() * jitter)) {
        if (drawnAt >= 0) {
          pictures.push({ at, long: ms - drawnAt, fps: pace.fps, scale: sharp.scale });
          if (dynamic) {
            if (Math.abs(pace.targetFps - target) > target * 0.03) {
              target = pace.targetFps;
              sharp.setTarget(target, target);
              sharp.leastScale = target > 77 ? 0.8 : DYNAMIC_RESOLUTION_MIN_SCALE;
            }
            if (!pace.isResting) sharp.update((ms - drawnAt) / 1000);
          }
        }
        drawnAt = ms;
        const work = script(at) * (1 + random() * 0.2);
        pace.drawn(work);
        graphicsFree = Math.max(graphicsFree, ms + work) + graphics(sharp.scale, at);
        // One picture may wait for the graphics, not two.
        busyUntil = Math.max(ms + work, graphicsFree - 1000 / hz(at));
      }
      do ms += 1000 / hz(ms / 1000 - 1); while (ms < busyUntil);
    }
    return pictures.slice(from);
  };
  return { pace, sharp, run };
}

const rate = (pictures) => 1000 / (pictures.reduce((sum, { long }) => sum + long, 0) / pictures.length);
const isAll = (pictures, fps, share = 0.995) =>
  pictures.filter(({ long }) => Math.abs(long - 1000 / fps) < 0.2).length >= pictures.length * share;
/** How often the pace went to another number of pictures. */
const changes = (pictures) => pictures.filter(({ fps }, i) => i > 0 && Math.abs(fps - pictures[i - 1].fps) > 5).length;

describe("the pace of a phone", () => {
  test("every picture stands equally long, whatever the screen and the pick", () => {
    const expected = { 60: [60, 60, 60, 60], 90: [90, 45, 90, 90], 120: [120, 60, 60, 120], 144: [144, 72, 72, 144] };
    for (const [hz, rates] of Object.entries(expected)) {
      [0, 60, 90, 120].forEach((goal, i) => {
        const pace = new PhonePace();
        pace.setGoal(goal);
        const { run } = makePhone({ hz: () => Number(hz), pace });
        run(12);
        assert.ok(isAll(run(20), rates[i]), `${goal} on ${hz}: ${rate(run(2))}`);
        assert.equal(Math.round(PhonePace.drawnOn(Number(hz), goal)), rates[i]);
      });
    }
  });

  test("it starts near 60 and goes up after some seconds", () => {
    const { run } = makePhone({ hz: () => 120 });
    const first = run(2);
    assert.ok(isAll(first.slice(20), 60), `${rate(first)}`);
    run(4);
    assert.ok(isAll(run(5), 120));
  });

  test("times in whole milliseconds, as Safari gives them, are read right", () => {
    for (const hz of [60, 120]) {
      const phone = makePhone({ hz: () => hz, jitter: 1 });
      phone.run(10);
      assert.ok(isAll(phone.run(20), hz), `${hz}`);
      assert.ok(Math.abs(phone.pace.hz - hz) < 2, `${phone.pace.hz}`);
    }
  });

  test("a weak phone stays even at 60 and never tries more", () => {
    const { run } = makePhone({ hz: () => 120, script: () => 9 });
    const all = run(300);
    assert.equal(changes(all.slice(30)), 0);
    assert.ok(isAll(all.slice(30), 60), `${rate(all)}`);
  });

  test("a screen of 60 is never given less because the phone is slow", () => {
    const { pace, run } = makePhone({ hz: () => 60, script: () => 19 });
    run(60);
    assert.equal(Math.round(pace.fps), 60);
  });

  test("graphics too slow for 120: a try now and then, and 60 in between", () => {
    const { run } = makePhone({ hz: () => 120, graphics: () => 11 });
    const all = run(600);
    const fast = all.filter(({ fps }) => fps > 100).reduce((sum, { long }) => sum + long, 0) / 1000;
    assert.ok(changes(all.slice(30)) <= 12, `${changes(all.slice(30))} changes in 10 minutes`);
    assert.ok(fast < 12, `${fast} s of tries`);
    assert.ok(isAll(all.filter(({ fps }) => fps < 70), 60, 0.97));
  });

  test("a screen that goes up while a finger moves and down again: all even, and no fall", () => {
    for (const [high, low, drawnHigh] of [[144, 60, 144], [120, 60, 120], [120, 90, 120], [144, 72, 144]]) {
      // A finger for 1.7 s, none for 1.3 s.
      const phone = makePhone({ hz: (s) => (s % 3 < 1.7 ? high : low) });
      phone.run(30);
      const all = phone.run(120);
      const whole = all.filter(({ long }) => [high, low].some((hz) => Math.abs(long - 1000 / hz) < 0.3));
      assert.ok(whole.length > all.length * 0.98, `${high} and ${low}: ${whole.length} of ${all.length}`);
      const up = all.filter(({ at }) => at % 3 > 0.3 && at % 3 < 1.6);
      assert.ok(isAll(up, drawnHigh, 0.95), `${high}/${low}: ${rate(up)}`);
    }
  });

  test("the same screen under a phone that manages 72, not 144", () => {
    const phone = makePhone({ hz: (s) => (s % 3 < 1.7 ? 144 : 60), script: () => 7 });
    phone.run(20);
    const all = phone.run(60);
    const good = all.filter(({ long }) => Math.abs(long - 1000 / 72) < 0.3 || Math.abs(long - 1000 / 60) < 0.3);
    // One picture at each change of the screen may be another length.
    assert.ok(good.length > all.length * 0.97, `${good.length} of ${all.length}`);
  });

  test("a phone that gets warm falls to the next even rate, and comes back when it is cool", () => {
    // Warm from 60 s to 240 s.
    const phone = makePhone({ hz: () => 120, script: (s) => (s > 60 && s < 240 ? 10 : 4) });
    phone.run(20);
    assert.ok(isAll(phone.run(35), 120, 0.98));
    phone.run(8);
    const warm = phone.run(170);
    assert.ok(isAll(warm, 60, 0.98), `${rate(warm)}`);
    phone.run(90);
    assert.ok(isAll(phone.run(30), 120, 0.98));
  });

  // 121 and not 120: a third of 120 is just the least there may be, so that there the noise decides about the fall.
  test("after some slow seconds the rate from before comes back", () => {
    for (const [hz, usual, before, least] of [[121, 13, 60.5, 121 / 3], [121, 14, 60.5, 121 / 3], [90, 9, 90, 45], [90, 9.2, 90, 45], [144, 12, 72, 48]]) {
      // `slowFrom`: also so early that no rate has been held yet.
      for (const slowFrom of [1, 20]) {
        const phone = makePhone({ hz: () => hz, known: hz, script: (s) => (s > slowFrom && s < slowFrom + 6 ? 18.5 : usual) });
        const says = `${usual} ms on ${hz}, slow from ${slowFrom} s`;
        if (slowFrom > 10) assert.ok(isAll(phone.run(slowFrom).slice(-600), before, 0.97), says);
        else phone.run(slowFrom);
        const slow = phone.run(6);
        assert.equal(Math.round(slow.at(-1).fps), Math.round(least), says);
        phone.run(30);
        const after = phone.run(120);
        assert.ok(isAll(after, before, 0.97), `${says}: ${rate(after)} after it`);
        assert.equal(changes(after), 0, says);
      }
    }
  });

  test("a fast rate it had comes back too, with the script it had then", () => {
    // Cold it gets 120; then the script takes a little more than a first try would allow.
    const phone = makePhone({ hz: () => 120, known: 120, script: (s) => (s < 15 ? 5 : s > 30 && s < 36 ? 10 : 6.6) });
    phone.run(29);
    assert.ok(isAll(phone.run(1), 120, 0.97));
    assert.equal(Math.round(phone.run(6).at(-1).fps), 60);
    phone.run(30);
    assert.ok(isAll(phone.run(60), 120, 0.97));
  });

  test("graphics that were slow for a while do not keep it at 40 either", () => {
    // 60 needs about 0.6 of the size, 40 about 0.8.
    const phone = makePhone({ hz: () => 121, known: 121, dynamic: true, script: () => 4, graphics: (scale, s) => (5 + 30 * scale * scale) * (s > 60 && s < 80 ? 1.5 : 1) });
    phone.run(40);
    assert.ok(rate(phone.run(20)) > 57);
    phone.run(10);
    assert.ok(rate(phone.run(10)) < 45);
    phone.run(60);
    const after = phone.run(120);
    assert.ok(rate(after) > 57, `${rate(after)}`);
  });

  test("after a fall another pick brings the rate back at once, without the wait", () => {
    const phone = makePhone({ hz: () => 121, known: 121, script: (s) => (s > 20 && s < 26 ? 18.5 : 13) });
    phone.run(27);
    assert.ok(phone.pace.fps < 45);
    phone.pace.setGoal(60);
    phone.run(5);
    assert.ok(isAll(phone.run(10), 60.5, 0.97));
  });

  test("a phone that only just misses 60 does not swing between 40 and 60", () => {
    for (const make of [{ script: () => 15 , graphics: () => 24 }, { script: () => 17 }, { dynamic: true, graphics: (scale) => 14 + 12 * scale * scale }]) {
      const phone = makePhone({ hz: () => 121, known: 121, ...make });
      phone.run(60);
      const all = phone.run(600);
      assert.ok(changes(all) <= 10, `${changes(all)} changes in 10 minutes`);
    }
  });

  test("dynamic resolution goes first, then the pace, and neither swings", () => {
    // Needs 0.8 of the size for 120.
    const helped = makePhone({ hz: () => 120, dynamic: true, graphics: (scale) => 1.5 + 9 * scale * scale });
    helped.run(60);
    const steady = helped.run(120);
    assert.ok(changes(steady) <= 2, `${changes(steady)}`);
    // Not even 0.8 is enough: 60, and sharp again.
    const slow = makePhone({ hz: () => 120, dynamic: true, graphics: (scale) => 3 + 11 * scale * scale });
    slow.run(60);
    const all = slow.run(600);
    const sharp = all.filter(({ scale, fps }) => scale === 1 && fps < 70).reduce((sum, { long }) => sum + long, 0) / 1000;
    assert.ok(sharp > 560, `${sharp} s of 600 sharp at 60`);
    assert.ok(changes(all) <= 10, `${changes(all)}`);
  });

  test("the finger's screen does not make the sharpness go up and down", () => {
    const phone = makePhone({ hz: (s) => (s % 3 < 1.7 ? 144 : 60), dynamic: true, script: () => 6.5, graphics: (scale) => 2 + 13 * scale * scale });
    phone.run(30);
    const all = phone.run(120);
    const steps = all.filter(({ scale }, i) => i > 0 && scale !== all[i - 1].scale).length;
    assert.ok(steps <= 14, `${steps} steps in two minutes`);
  });

  test("a browser that gives 30 in low battery mode is taken as it is", () => {
    const phone = makePhone({ hz: () => 30, dynamic: true });
    phone.run(60);
    assert.ok(isAll(phone.run(20), 30));
    assert.equal(phone.sharp.scale, 1);
    assert.equal(Math.round(phone.pace.targetFps), 60);
  });

  test("a hitch or a pause changes nothing", () => {
    const phone = makePhone({ hz: () => 120 });
    phone.run(20);
    const { pace } = phone;
    let now = 1e6;
    pace.restart();
    for (let i = 0; i < 100; i += 1) {
      now += i % 20 === 19 ? 400 : 1000 / 120;
      pace.frame(now);
      pace.drawn(3);
    }
    assert.equal(Math.round(pace.fps), 120);
  });

  test("another pick counts at once", () => {
    const phone = makePhone({ hz: () => 120 });
    phone.run(20);
    phone.pace.setGoal(60);
    assert.ok(isAll(phone.run(5).slice(1), 60));
    phone.pace.setGoal(120);
    phone.run(5);
    assert.ok(isAll(phone.run(5), 120));
  });
});
