// What the hands feel: the guns' strengths, the mixer, the trigger's states and the ways out.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { CUE_TOUCH, FEEL, gunTrigger, LOOSE, moveFeel, shotFeel } = await loadModule("/src/game/feel/feel-data.ts");
const { FeelPlayer } = await loadModule("/src/game/feel/feel-player.ts");
const { Mixer } = await loadModule("/src/game/feel/mixer.ts");
const { connectPs5, isPs5Pad, PadOutlet, ps5Code } = await loadModule("/src/game/feel/outlets.ts");
const { TriggerState } = await loadModule("/src/game/feel/trigger-state.ts");
const { GUN_RULES } = await loadModule("/src/game/weapons/gun-rules.ts");
const { RELOAD_CUES } = await loadModule("/src/game/weapons/reloads/plan.ts");

const ALL_ON = { vibration: 1, felt: { shots: true, kills: true, reload: true, movement: true, hits: true }, triggers: "full" };
const near = (value, want, off, text) => assert.ok(Math.abs(value - want) <= off, `${text}: ${value}, not ${want}`);

/** An outlet that writes down what it is told, as a real one: only changes. */
function made() {
  const list = [];
  let last = "";
  return {
    list,
    motors: true,
    stops: 0,
    step(level, right, nowMs) {
      const text = [level.strong, level.weak, level.trigger, right.kind, right.strength, right.hz].join();
      if (text === last) return true;
      last = text;
      list.push({ at: nowMs, strong: level.strong, weak: level.weak, trigger: level.trigger, right });
      return true;
    },
    stop() {
      last = "";
      this.stops += 1;
    },
  };
}

test("the 13 guns feel as their rules say", () => {
  // strong, weak, ms, one steady run
  const TABLE = {
    wren: [0.52, 0.51, 59, false], hornet: [0.24, 0.63, 60, true], anvil: [0.75, 0.41, 83, false],
    lancer: [0.34, 0.59, 60, true], viper: [0.41, 0.56, 60, true], hush: [0.36, 0.58, 42, false],
    breach: [1, 0.3, 110, false], arc: [0.41, 0.56, 60, true], forge: [0.5, 0.52, 57, false],
    tally: [0.75, 0.41, 84, false], pike: [0.75, 0.41, 83, false], kestrel: [0.81, 0.38, 89, false],
    grinder: [0.41, 0.56, 60, true],
  };
  assert.deepEqual(Object.keys(TABLE).sort(), Object.keys(GUN_RULES).sort());
  for (const [id, [strong, weak, ms, run]] of Object.entries(TABLE)) {
    const feel = shotFeel(GUN_RULES[id]);
    near(feel.strong, strong, 0.006, `${id} strong`);
    near(feel.weak, weak, 0.006, `${id} weak`);
    near(feel.ms, ms, 0.6, `${id} ms`);
    assert.equal(feel.run, run, id);
    // The kill comes through every spray.
    assert.ok(FEEL.kill.weak > feel.weak);
  }
});

test("a burst feels the same tapped as held: its run goes on without the finger", () => {
  for (const id of ["lancer", "arc"]) {
    const gun = GUN_RULES[id];
    const { count, intervalMs } = gun.burst;
    const play = (letGoMs) => {
      const out = made();
      const player = new FeelPlayer(ALL_ON);
      player.pad = out;
      player.hold(gun);
      for (let now = 0; now < 600; now += 5) {
        if (now % intervalMs === 0 && now < count * intervalMs) player.shot(gun, now);
        if (now === letGoMs) player.letGo();
        player.step(now, false);
      }
      return out.list;
    };
    const held = play(-1);
    assert.deepEqual(play(5), held, id);
    // Full, then the share of a run, then still: never still between two shots.
    assert.deepEqual(held.map(({ strong }) => strong > 0), [true, true, false], id);
  }
});

test("whatever the tuning menu makes of a gun, its feel stays in range", () => {
  for (const [id, rules] of Object.entries(GUN_RULES)) {
    for (const damage of [0, 1, 400]) {
      for (const kick of [-3, 0, 60]) {
        for (const fireIntervalMs of [20, 3000]) {
          const gun = {
            ...rules, damage, fireIntervalMs, recoil: [[0, 0, 0], [1, kick, 0]],
            burst: rules.burst && { count: rules.burst.count, intervalMs: fireIntervalMs },
          };
          const { strong, weak, ms } = shotFeel(gun);
          for (const value of [strong, weak]) assert.ok(value >= 0 && value <= 1, `${id} ${value}`);
          assert.ok(ms > 0 && ms <= 110, `${id} ${ms}`);
          const { wall, kick: beat, kickMs } = gunTrigger(gun);
          assert.ok(wall.strength >= 1 && wall.strength <= 8 && beat.strength >= 1 && beat.strength <= 8, id);
          assert.ok(beat.hz >= 0 && beat.hz <= 255 && kickMs > 0, id);
        }
      }
    }
  }
});

test("the mixer: the strongest wins, nothing adds up, the slider scales it and a hum is left out", () => {
  const mixer = new Mixer();
  const at = (nowMs) => {
    mixer.look(nowMs);
    mixer.sent(nowMs);
    return [mixer.strong, mixer.weak];
  };
  mixer.add(0, 50, 0.5, 0.2);
  mixer.add(0, 30, 0.3, 0.9);
  assert.deepEqual(at(1), [0.5, 0.9]);
  assert.deepEqual(at(40), [0.5, 0.2]);
  assert.deepEqual(at(60), [0, 0]);
  mixer.strength = 0.5;
  mixer.add(100, 50, 1, 0.08);
  assert.deepEqual(at(101), [0.5, 0]);
});

test("a pulse shorter than a frame is still felt, one ahead waits, and clear forgets both", () => {
  const mixer = new Mixer();
  const at = (nowMs) => {
    mixer.look(nowMs);
    mixer.sent(nowMs);
    return mixer.strong;
  };
  mixer.add(0, 20, 1, 1);
  assert.equal(at(90), 1);
  assert.equal(at(91), 0);
  mixer.add(170, 20, 1, 1);
  assert.equal(at(160), 0);
  assert.equal(at(171), 1);
  mixer.add(200, 99, 1, 1);
  mixer.add(400, 99, 1, 1);
  mixer.clear();
  assert.equal(at(210), 0);
  assert.equal(at(410), 0);
});

test("many pulses at once: one that still runs is not lost to one ahead", () => {
  const mixer = new Mixer();
  mixer.add(0, 200, 0.9, 0);
  mixer.look(1);
  mixer.sent(1);
  for (let i = 0; i < 7; i += 1) mixer.add(300, 10, 0.1, 0.1);
  mixer.look(100);
  assert.equal(mixer.strong, 0.9);
  // Full: the one that is over first makes room.
  mixer.add(100, 10, 1, 1);
  mixer.look(101);
  assert.equal(mixer.strong, 1);
});

/** Fires a whole magazine; the shots come with the next frame, as in the game. */
function fireMagazine(id, fps, { hitch = 0 } = {}) {
  const gun = GUN_RULES[id];
  const { gapMs } = shotFeel(gun);
  const player = new FeelPlayer(ALL_ON);
  const out = player.ps5 = made();
  player.hold(gun);
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let shots = 0;
  const lastAt = (gun.magazine - 1) * gapMs;
  for (let now = random() * (1000 / fps); now < lastAt + 600; now += 1000 / fps + (random() < hitch ? 80 : 0)) {
    for (; shots < gun.magazine && shots * gapMs <= now; shots += 1) player.shot(gun, now, shots === gun.magazine - 1);
    player.step(now, shots < gun.magazine);
  }
  const still = out.list.filter(({ strong, at }) => strong === 0 && at < lastAt);
  const over = out.list.find(({ strong, at }) => strong === 0 && at >= lastAt);
  return { list: out.list, still: still.length, tailMs: over.at - lastAt, shots, seconds: lastAt / 1000 };
}

test("quick guns run without a hole and end soon after the last shot, slow ones beat once per shot", () => {
  for (const fps of [30, 60, 144, 240]) {
    for (const id of ["viper", "hornet", "grinder"]) {
      const { still, tailMs, list, seconds } = fireMagazine(id, fps);
      assert.equal(still, 0, `${id} at ${fps}: ${still} holes`);
      assert.ok(tailMs <= 40 + 2 * (1000 / fps), `${id} at ${fps}: ends ${tailMs} ms after the last shot`);
      assert.ok(list.length / seconds < 15, `${id} at ${fps}: ${list.length} messages in ${seconds} s`);
      assert.ok(fireMagazine(id, fps, { hitch: 0.05 }).still <= 1, id);
    }
    const { still, shots } = fireMagazine("forge", fps);
    assert.equal(still, shots - 1, `forge at ${fps}`);
  }
});

test("the same shots give the same messages", () => {
  assert.deepEqual(fireMagazine("viper", 60).list, fireMagazine("viper", 60).list);
});

test("letting go cuts the run 40 ms after the last shot", () => {
  const player = new FeelPlayer(ALL_ON);
  const out = player.ps5 = made();
  const gun = GUN_RULES.hornet;
  player.hold(gun);
  let last = 0;
  for (let now = 0; now < 400; now += 1) {
    if (now < 200 && now % gun.fireIntervalMs === 0) player.shot(gun, last = now);
    if (now === 200) player.letGo();
    player.step(now, true);
  }
  assert.equal(out.list.at(-1).strong, 0);
  assert.equal(out.list.at(-1).at, Math.max(last + 40, 200));
});

test("the fire trigger: wall, kick, loose", () => {
  const trigger = new TriggerState();
  assert.equal(trigger.look(0, true), LOOSE);

  trigger.hold(GUN_RULES.kestrel);
  assert.equal(trigger.look(0, true).kind, "wall");
  trigger.shot(100);
  assert.equal(trigger.look(101, false).kind, "beat");
  assert.equal(trigger.look(188, false).kind, "beat");
  // The bolt is being worked: loose until the gun is ready again.
  assert.equal(trigger.look(190, false), LOOSE);
  assert.equal(trigger.look(1600, true).kind, "wall");

  trigger.hold(GUN_RULES.forge);
  trigger.shot(2000);
  const kick = trigger.look(2001, true);
  assert.deepEqual([kick.kind, kick.hz], ["beat", 9]);
  trigger.shot(2109);
  // The same object: nothing to send.
  assert.equal(trigger.look(2200, true), kick);
  trigger.letGo();
  assert.equal(trigger.look(2201, true).kind, "wall");

  trigger.hold(GUN_RULES.lancer);
  for (const shotAt of [3000, 3060, 3120]) trigger.shot(shotAt);
  trigger.letGo();
  assert.equal(trigger.look(3179, true).kind, "beat");
  assert.equal(trigger.look(3180, true).kind, "wall");

  trigger.shot(4000);
  trigger.stop();
  assert.equal(trigger.look(4001, true).kind, "wall");
  trigger.pushBack = "light";
  assert.equal(trigger.look(4001, true), LOOSE);
  trigger.shot(4002);
  assert.equal(trigger.look(4003, true).kind, "beat");
  trigger.pushBack = "off";
  assert.equal(trigger.look(4003, true), LOOSE);
});

test("the wall is where the game fires until a real controller says otherwise", () => {
  for (const rules of Object.values(GUN_RULES)) {
    const { wall } = gunTrigger(rules);
    assert.deepEqual([wall.from, wall.to], [2, 3]);
  }
});

test("the moment for the boost is a tick, far under the throw it leads to, and goes with the movement", () => {
  const { ledgeMoment, ledgeThrow } = FEEL;
  assert.ok(ledgeMoment.strong === 0 && ledgeMoment.weak < ledgeThrow.weak && ledgeMoment.ms < ledgeThrow.ms);
  for (const movement of [true, false]) {
    const player = new FeelPlayer({ ...ALL_ON, felt: { ...ALL_ON.felt, movement } });
    const out = player.pad = made();
    player.ledgeMoment(0);
    for (let now = 0; now < 100; now += 5) player.step(now, false);
    assert.equal(Math.max(...out.list.map(({ weak }) => weak)), movement ? ledgeMoment.weak : 0);
    assert.equal(out.list.at(-1).weak, 0);
  }
});

test("a number changed on the way counts at once", () => {
  const { trigger } = FEEL;
  const player = new FeelPlayer(ALL_ON);
  const out = player.ps5 = made();
  player.hold(GUN_RULES.anvil);
  player.step(0, true);
  const before = trigger.wallTo;
  try {
    trigger.wallTo = 5;
    player.stop();
    player.step(1, true);
    assert.equal(out.list.at(-1).right.to, 5);
  } finally {
    trigger.wallTo = before;
  }
});

test("what is switched off is not felt", () => {
  const off = { ...ALL_ON, felt: { shots: false, kills: false, reload: false, movement: false, hits: false }, triggers: "off" };
  const player = new FeelPlayer(off);
  const out = player.ps5 = made();
  player.hold(GUN_RULES.viper);
  const all = (now) => {
    player.shot(GUN_RULES.viper, now);
    player.dryFire(now);
    player.hit(now);
    player.kill(true, now);
    player.cue("magIn", 1, now);
    player.moved({ type: "padLaunched" }, now);
    player.step(now, true);
  };
  all(0);
  assert.deepEqual(out.list.map(({ strong, weak, right }) => [strong, weak, right.kind]), [[0, 0, "off"]]);
  player.settings = { ...ALL_ON, vibration: 0, triggers: "off" };
  all(10);
  assert.equal(out.list.length, 1);
  player.settings = ALL_ON;
  all(20);
  assert.equal(out.list.length, 2);
});

test("kills of one shot follow each other, three at most", () => {
  const player = new FeelPlayer({ ...ALL_ON, triggers: "off" });
  const out = player.ps5 = made();
  for (let i = 0; i < 5; i += 1) player.kill(false, 0);
  for (let now = 0; now < 500; now += 5) player.step(now, false);
  assert.deepEqual(out.list.map(({ weak, at }) => [weak, at]), [[1, 0], [0, 45], [1, 70], [0, 115], [1, 140], [0, 185]]);
  // One of another bullet a moment later waits for the first, as it does in the sound; a later one does not.
  out.list.length = 0;
  player.kill(false, 1000);
  for (let now = 1000; now < 1300; now += 5) {
    if (now === 1050 || now === 1200) player.kill(true, now);
    player.step(now, false);
  }
  assert.deepEqual(out.list.filter(({ weak }) => weak > 0).map(({ at }) => at), [1000, 1070, 1200]);
});

test("a touch that lies ahead comes at its time, and not at all once the gun is put away", () => {
  const player = new FeelPlayer({ ...ALL_ON, triggers: "off" });
  const out = player.ps5 = made();
  player.cue("magIn", 1, 230);
  for (let now = 0; now < 400; now += 10) player.step(now, false);
  assert.deepEqual(out.list.map(({ at }) => at), [0, 230, 260]);
  out.list.length = 0;
  player.shot(GUN_RULES.breach, 1000);
  player.cue("magIn", 1, 1300);
  player.step(1010, false);
  player.dropAhead(1015);
  for (let now = 1020; now < 1500; now += 10) player.step(now, false);
  assert.deepEqual(out.list.map(({ at }) => at), [1010, 1110]);
});

test("the reload's sounds that start before their touch say by how much, the others by nothing", async () => {
  const { PlanBuilder } = await loadModule("/src/game/weapons/reloads/plan.ts");
  const { hit } = await loadModule("/src/game/weapons/reloads/touch.ts");
  const plan = new PlanBuilder("empty", 1000, 2000);
  plan.cue(0.5, "boltBack");
  hit(plan, 1000, "slideRelease");
  hit(plan, 1000, "slideRelease", { rate: 2 });
  hit(plan, 100, "slideRelease");
  const cues = plan.plan.cues.map(({ t, leadMs }) => [Number(t.toFixed(4)), Number(leadMs.toFixed(4))]);
  // Written for 2000 ms and played in 1000: the touch at half of it is 500 ms in.
  assert.deepEqual(cues, [[0.5, 0], [0.27, 230], [0.385, 115], [0, 50]]);
});

test("with fire on the left trigger the left one pushes back, on a button neither does", () => {
  const player = new FeelPlayer(ALL_ON);
  const sides = [];
  player.ps5 = { ...made(), step: (level, fire, nowMs, side) => { sides.push([side, fire.kind, level.trigger]); return true; } };
  player.hold(GUN_RULES.anvil);
  player.fireSide = "left";
  player.shot(GUN_RULES.anvil, 0);
  player.step(0, true);
  player.fireSide = null;
  player.step(1, true);
  assert.deepEqual(sides.map(([side, kind]) => [side, kind]), [["left", "beat"], ["right", "off"]]);
  assert.ok(sides[0][2] > 0);
  assert.equal(sides[1][2], 0);
});

test("the body's moves: only a hard landing, a slide once, a kick by its quality", () => {
  const out = { strong: 0, weak: 0, ms: 0 };
  const event = { impact: 0, quality: 0, pushed: false, goesOn: false, boosted: false };
  assert.equal(moveFeel({ ...event, type: "landed", impact: 5 }, out), false);
  assert.ok(moveFeel({ ...event, type: "landed", impact: 7.4 }, out));
  near(out.strong, 0.15, 0.001, "a jump on flat ground");
  assert.ok(moveFeel({ ...event, type: "landed", impact: 99 }, out));
  assert.deepEqual([out.strong, out.ms], [0.6, 80]);
  assert.ok(moveFeel({ ...event, type: "slideStarted", pushed: true }, out));
  assert.equal(out.strong, 0.3);
  assert.equal(moveFeel({ ...event, type: "slideStarted", pushed: true, goesOn: true }, out), false);
  assert.ok(moveFeel({ ...event, type: "kicked", quality: 0.5 }, out));
  assert.equal(out.strong, 0.225);
  assert.equal(moveFeel({ ...event, type: "jumped" }, out), false);
  assert.ok(moveFeel({ ...event, type: "jumped", boosted: true }, out));
  for (const type of ["wallTouched", "climbStarted", "overStarted", "leftGround", "stepped"]) {
    assert.equal(moveFeel({ ...event, type }, out), false);
  }
});

test("every sound of a reload has its touch or none", () => {
  assert.deepEqual(Object.keys(CUE_TOUCH).sort(), [...RELOAD_CUES].sort());
});

test("after stop everything is still and loose, whatever happened before", () => {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const guns = Object.values(GUN_RULES);
  const player = new FeelPlayer(ALL_ON);
  const pad = player.pad = made();
  const ps5 = player.ps5 = made();
  let now = 0;
  for (let i = 0; i < 20_000; i += 1) {
    now += random() * 30;
    const gun = guns[Math.floor(random() * guns.length)];
    const what = random();
    if (what < 0.05) player.hold(random() < 0.2 ? null : gun);
    else if (what < 0.4) player.shot(gun, now, random() < 0.1);
    else if (what < 0.5) player.letGo();
    else if (what < 0.6) player.kill(random() < 0.5, now);
    else if (what < 0.65) player.cue("magIn", 1, now + 100);
    else if (what < 0.7) {
      player.stop();
      const seen = [pad.list.length, ps5.list.length];
      player.hold(null);
      player.step(now, true);
      for (const [index, { list }] of [pad, ps5].entries()) {
        for (const { strong, weak, trigger, right } of list.slice(seen[index])) {
          assert.deepEqual([strong, weak, trigger, right.kind], [0, 0, 0, "off"]);
        }
      }
    }
    player.step(now, random() < 0.8);
    assert.ok(pad.list.every(({ right }) => right === LOOSE));
    pad.list.length = ps5.list.length = 0;
  }
  assert.ok(pad.stops > 100 && pad.stops === ps5.stops);
});

test("the browser's own way: renewed in time, a buzz in the trigger, reset to stop", () => {
  const calls = [];
  const actuator = {
    effects: ["dual-rumble", "trigger-rumble"],
    playEffect(kind, effect) {
      calls.push([kind, { ...effect }]);
      return Promise.reject(new Error("no"));
    },
    reset() {
      calls.push(["reset"]);
      return Promise.resolve("complete");
    },
  };
  const outlet = new PadOutlet(actuator);
  const level = { strong: 0, weak: 0, trigger: 0 };
  outlet.step(level, LOOSE, 0);
  assert.equal(calls.length, 0);
  Object.assign(level, { strong: 0.5, weak: 0.4, trigger: 0.3 });
  for (let now = 0; now < 250; now += 10) outlet.step(level, LOOSE, now);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], ["trigger-rumble", {
    duration: 200, startDelay: 0, strongMagnitude: 0.5, weakMagnitude: 0.4, leftTrigger: 0, rightTrigger: 0.3,
  }]);
  Object.assign(level, { strong: 0, weak: 0, trigger: 0 });
  outlet.step(level, LOOSE, 250);
  outlet.step(level, LOOSE, 260);
  outlet.stop();
  assert.deepEqual(calls.slice(3), [["reset"]]);

  calls.length = 0;
  const plain = new PadOutlet({ ...actuator, effects: undefined });
  plain.step({ strong: 0, weak: 0, trigger: 1 }, LOOSE, 0);
  assert.equal(calls.length, 0);
  plain.step({ strong: 1, weak: 0, trigger: 1 }, LOOSE, 0);
  assert.deepEqual([calls[0][0], calls[0][1].rightTrigger], ["dual-rumble", 0]);

  calls.length = 0;
  const left = new PadOutlet(actuator);
  const buzz = { strong: 0, weak: 0, trigger: 0.4 };
  left.step(buzz, LOOSE, 0, "left");
  left.step(buzz, LOOSE, 1, "left");
  left.step(buzz, LOOSE, 2, "right");
  left.stop();
  left.stop();
  assert.deepEqual(calls.map(([kind, effect]) => [kind, effect?.leftTrigger, effect?.rightTrigger]),
    [["trigger-rumble", 0.4, 0], ["trigger-rumble", 0, 0.4], ["reset", undefined, undefined]]);
});

/** A made-up PS5 controller behind a made-up `navigator.hid`. */
function madeHid({ outputs = [0x02], productId = 0x0ce6, opens = true } = {}) {
  const sent = [];
  let lost = null;
  const device = {
    opened: false, vendorId: 0x054c, productId,
    collections: [{ outputReports: outputs.map((reportId) => ({ reportId })) }],
    answer: () => Promise.resolve(),
    open: async () => {
      if (!opens) throw new Error("NotAllowedError");
      device.opened = true;
    },
    close: async () => { device.opened = false; },
    sendReport(id, data) {
      sent.push([id, ...data]);
      return device.answer();
    },
  };
  const hid = {
    requestDevice: async () => [device],
    getDevices: async () => [],
    addEventListener: (_, listener) => { lost = listener; },
    removeEventListener: () => { lost = null; },
  };
  return { device, hid, sent, unplug: () => lost?.({ device }) };
}
async function withHid(hid, run) {
  const before = Object.getOwnPropertyDescriptor(navigator, "hid");
  Object.defineProperty(navigator, "hid", { configurable: true, value: hid });
  try {
    return await run();
  } finally {
    if (before) Object.defineProperty(navigator, "hid", before);
    else delete navigator.hid;
  }
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
/** The browser's frames for this test, by hand: `run(ms, every)` lets them come. */
function madeFrames(t) {
  let now = 1000;
  let waiting = [];
  const clock = mock.method(performance, "now", () => now);
  const before = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => waiting.push(callback);
  t.after(() => {
    globalThis.requestAnimationFrame = before;
    clock.mock.restore();
  });
  return {
    get waiting() { return waiting.length; },
    run(ms, every = 10) {
      for (let gone = 0; gone < ms; gone += every) {
        now += every;
        const due = waiting;
        waiting = [];
        for (const frame of due) frame();
      }
    },
  };
}
const ALL_OFF = (report) => report[1] === 0x0f && report[3] === 0 && report[4] === 0 && report[11] === 5 && report[22] === 5;

test("a PS5 controller is taken by cable only, and every refusal has its reason", async () => {
  const problemOf = (hid, ask = true) => withHid(hid, async () => (await connectPs5(ask, () => {})).problem);
  assert.equal(await problemOf(undefined), "browser");
  assert.equal(await problemOf(madeHid().hid, false), "none");
  assert.equal(await problemOf(madeHid({ productId: 0x05c4 }).hid), "none");
  assert.equal(await problemOf(madeHid({ opens: false }).hid), "busy");
  const bluetooth = madeHid({ outputs: [0x31] });
  assert.equal(await problemOf(bluetooth.hid), "bluetooth");
  assert.equal(bluetooth.device.opened, false);
  const refused = { ...madeHid().hid, requestDevice: async () => { throw new DOMException("no", "SecurityError"); } };
  assert.equal(await problemOf(refused), "click");
  const loading = mock.method(ps5Code, "load", () => Promise.reject(new TypeError("Failed to fetch dynamically imported module")));
  assert.equal(await problemOf(madeHid().hid), "load");
  loading.mock.restore();
  assert.equal(await problemOf(madeHid().hid), null);
});

test("its messages: all off first, only changes, one on its way, a stop at once", async (t) => {
  madeFrames(t);
  const { device, hid, sent, unplug } = madeHid();
  let losses = 0;
  const { outlet } = await withHid(hid, () => connectPs5(true, () => { losses += 1; }));
  assert.equal(sent.length, 1);
  assert.ok(ALL_OFF(sent[0]));
  await settle();

  const wall = gunTrigger(GUN_RULES.anvil).wall;
  const level = { strong: 0, weak: 0, trigger: 0 };
  outlet.step(level, wall, 0);
  assert.equal(sent[1][1], 0x07);
  await settle();
  assert.equal(outlet.step(level, { ...wall }, 1), true);
  assert.equal(sent.length, 2);
  level.strong = 0.5;
  const arrive = [];
  device.answer = () => new Promise((resolve) => { arrive.push(resolve); });
  outlet.step(level, wall, 2);
  // The trigger stays as it is, so its bit is not set.
  assert.equal(sent[2][1], 0x03);
  level.strong = 0.8;
  assert.equal(outlet.step(level, wall, 3), false);
  assert.equal(sent.length, 3);
  // A stop does not wait.
  outlet.stop();
  assert.ok(ALL_OFF(sent[3]));
  outlet.stop();
  assert.equal(sent.length, 4);
  for (const one of arrive) one();
  await settle();

  // The other trigger fires from here on: this one lets go, that one gets it.
  level.strong = 0;
  device.answer = () => Promise.resolve();
  outlet.step(level, wall, 4, "left");
  await settle();
  assert.deepEqual([sent[4][1] & 0x0c, sent[4][11], sent[4][22]], [0x0c, 5, 0x25]);
  outlet.step(level, LOOSE, 5, "left");
  await settle();
  assert.deepEqual([sent[5][1] & 0x0c, sent[5][22]], [0x08, 5]);

  unplug();
  assert.equal(losses, 1);
  outlet.step(level, wall, 9);
  assert.equal(sent.length, 6);
});

test("when nobody calls any more, all goes off by itself, and comes back with the next call", async (t) => {
  const frames = madeFrames(t);
  const { device, hid, sent } = madeHid();
  const { outlet } = await withHid(hid, () => connectPs5(true, () => {}));
  await settle();
  const wall = gunTrigger(GUN_RULES.viper).wall;
  const level = { strong: 0.3, weak: 0.4, trigger: 0 };
  assert.equal(frames.waiting, 0);
  // As long as somebody calls, an unchanged level goes on, at 30 frames a second and through one long frame too.
  outlet.step(level, wall, 0);
  for (let i = 0; i < 60; i += 1) {
    await settle();
    outlet.step(level, wall, 0);
    frames.run(33, 33);
  }
  frames.run(2000, 2000);
  assert.equal(sent.length, 2);
  outlet.step(level, wall, 0);
  frames.run(240);
  assert.equal(sent.length, 2);

  // A message still on its way does not hold it up.
  device.answer = () => new Promise(() => {});
  level.weak = 0.5;
  outlet.step(level, wall, 0);
  frames.run(300);
  assert.equal(sent.length, 4);
  assert.ok(ALL_OFF(sent[3]));
  frames.run(2000);
  assert.deepEqual([sent.length, frames.waiting], [4, 0]);

  const again = madeHid();
  const other = await withHid(again.hid, () => connectPs5(true, () => {}));
  await settle();
  other.outlet.step(level, wall, 0);
  await settle();
  frames.run(300);
  await settle();
  other.outlet.step(level, wall, 0);
  assert.deepEqual(again.sent.map((report) => [report[4] > 0, report[11]]), [[false, 5], [true, 0x25], [false, 5], [true, 0x25]]);
  // A stop, a close or a plug that is pulled ends the watch with the next frame.
  await settle();
  assert.equal(frames.waiting, 1);
  other.outlet.stop();
  frames.run(10);
  assert.equal(frames.waiting, 0);
});

test("messages that fail: tried again, a stop too, and after three in a row left alone", async (t) => {
  madeFrames(t);
  const { device, hid, sent } = madeHid();
  const told = [];
  const { outlet } = await withHid(hid, () => connectPs5(true, (why) => { told.push(why); }));
  await settle();
  const fail = () => Promise.reject(new Error("NetworkError"));
  device.answer = fail;
  outlet.step({ strong: 1, weak: 1, trigger: 0 }, LOOSE, 0);
  await settle();
  device.answer = () => Promise.resolve();
  outlet.stop();
  await settle();
  assert.ok(ALL_OFF(sent.at(-1)));
  assert.equal(outlet.broken, false);

  sent.length = 0;
  device.answer = fail;
  outlet.step({ strong: 1, weak: 1, trigger: 0 }, LOOSE, 0);
  await settle();
  outlet.stop();
  await settle();
  assert.equal(sent.length, 3);
  assert.equal(outlet.broken, true);
  // Said once, and free for another try.
  assert.deepEqual(told, ["busy"]);
  assert.equal(device.opened, false);
  outlet.step({ strong: 1, weak: 1, trigger: 0 }, LOOSE, 0);
  assert.equal(sent.length, 3);
});

test("where the browser has the motors, the other way leaves them alone, and closing leaves it loose", async (t) => {
  madeFrames(t);
  const { device, hid, sent } = madeHid();
  const { outlet } = await withHid(hid, () => connectPs5(true, () => {}));
  await settle();
  const player = new FeelPlayer(ALL_ON);
  player.ps5 = outlet;
  player.pad = made();
  player.hold(GUN_RULES.breach);
  player.step(0, true);
  await settle();
  player.shot(GUN_RULES.breach, 5);
  player.step(5, false);
  assert.ok(sent.slice(1).every((report) => report[1] === 0x04 && report[3] === 0 && report[4] === 0));
  near(player.pad.list.at(-1).strong, 1, 0.001, "the browser's motors");
  await outlet.close();
  assert.ok(ALL_OFF(sent.at(-1)));
  assert.equal(device.opened, false);
});

test("a PS5 controller is known by the name the browser gives it", () => {
  assert.ok(isPs5Pad("DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)"));
  assert.ok(isPs5Pad("054c-0df2-DualSense Edge Wireless Controller"));
  assert.ok(!isPs5Pad("Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)"));
  assert.ok(!isPs5Pad("Xbox 360 Controller (XInput STANDARD GAMEPAD)"));
});
