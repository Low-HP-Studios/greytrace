// The light and the heavy fist: which button is which, a fist that waits, the step in, and somebody below in a jump.
// The same at every frame rate.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { makeGlass } from "./made-glass.mjs";

const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { MELEE, WAITS_AT, STEP_ENDS_AT, LET_GO_MS } = await loadModule("/src/game/melee/melee-data.ts");
const { Punches } = await loadModule("/src/game/scene/runtime/punches.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");
const { TuningBook } = await loadModule("/src/game/tuning/values.ts");
const { MELEE_TAB } = await loadModule("/src/game/tuning/melee-values.ts");

const RATES = [30, 60, 144, 200];
const EMPTY = { armed: false, free: true, inAir: false };
const near = (value, wanted, within, text = "") => assert.ok(Math.abs(value - wanted) <= within, `${text} ${value}, not ${wanted}`);

/** Plays presses and says when each blow began, landed and what it was. */
function play(rate, keys, { until = 4000, at = () => EMPTY, waits, meets = () => true } = {}) {
  const melee = new Melee();
  const blows = [];
  const frames = [];
  const waiting = [...keys];
  for (let now = 3.7; now < until; now += 1000 / rate) {
    while (waiting.length > 0 && waiting[0][0] <= now) {
      const [ms, act] = waiting.shift();
      act(melee, ms);
    }
    let landsAt = null;
    melee.step(at(now), now, (ms, last) => {
      const met = meets(ms);
      if (met || last) landsAt = ms;
      return met;
    }, waits);
    const { view } = melee;
    if (melee.started) blows.push({ at: melee.startedAt, row: view.row, hand: view.hand, landsAt: null });
    if (melee.landed) blows.at(-1).landsAt = landsAt;
    frames.push({ now, active: view.active, phase: view.phase, waits: view.waits, landed: view.landed });
  }
  return { melee, blows, frames };
}
const down = (weight) => (melee, ms) => { melee.press(ms, weight); melee.hold(true, weight); };
const up = (weight) => (melee) => melee.hold(false, weight);
const press = (weight) => (melee, ms) => melee.press(ms, weight);

describe("light and heavy", () => {
  for (const rate of RATES) {
    test(`held, each goes on at its own pace, and the heavy one is always the right hand, ${rate} frames a second`, () => {
      const { nextMs, landMs } = MELEE.heavy;
      const { blows } = play(rate, [[500, down("heavy")], [500 + 2 * nextMs + 50, up("heavy")]]);
      assert.deepEqual(blows.map(({ row, hand }) => [row, hand]), [["heavy", "right"], ["heavy", "right"], ["heavy", "right"]]);
      blows.forEach(({ at, landsAt }, i) => {
        near(at, 500 + i * nextMs, 0.01);
        near(landsAt - at, landMs, 0.01);
      });
    });

    test(`with both held the last one pressed goes on, and then the other, ${rate} frames a second`, () => {
      const { blows } = play(rate, [[500, down("light")], [700, down("heavy")], [2000, up("heavy")], [2900, up("light")]]);
      const rows = blows.map(({ row }) => row);
      assert.deepEqual(rows.slice(0, 3), ["punch", "heavy", "heavy"]);
      assert.equal(rows.at(-1), "punch");
    });

    test(`the heavy one in the air has its own times and still lands just after his feet are down, ${rate} frames a second`, () => {
      const { landMs } = MELEE.flyingHeavy;
      const fly = (downMs) => play(rate, [[500, press("heavy")]], { at: (ms) => ({ ...EMPTY, inAir: ms < downMs }) }).blows[0];
      assert.equal(fly(2000).row, "flyingHeavy");
      near(fly(2000).landsAt, 500 + landMs, 0.01);
      near(fly(500 + landMs - 90).landsAt, 500 + landMs, 0.01);
      assert.equal(fly(500 + landMs * 0.4 - 1000 / rate - 2).landsAt, null);
    });
  }

  test("beside a gun none is heavy: that button is the sight's", () => {
    const armed = () => ({ ...EMPTY, armed: true });
    assert.equal(play(60, [[500, press("heavy")]], { at: armed }).blows.length, 0);
    assert.deepEqual(play(60, [[500, press("light")]], { at: armed }).blows.map(({ row, hand }) => [row, hand]), [["punch", "left"]]);
  });

  test("a gun drawn in the middle cuts it, and the held button starts nothing after that", () => {
    const { blows, frames } = play(60, [[500, down("heavy")]], { at: (ms) => ({ ...EMPTY, free: ms < 600 || ms > 900, armed: ms > 900 }) });
    assert.equal(blows.length, 1);
    assert.equal(blows[0].landsAt, null);
    assert.ok(!frames.some(({ now, active }) => active && now > 600 + LET_GO_MS + 34));
  });

  test("a heavy one is not turned into a light one", () => {
    const { blows } = play(60, [[500, press("heavy")], [560, press("light")], [640, press("light")]]);
    assert.deepEqual(blows.map(({ row }) => row), ["heavy"]);
  });

  test("the numbers of the plan", () => {
    const table = Object.fromEntries(["punch", "heavy", "flying", "flyingHeavy"].map((id) => {
      const { head, body, leg, landMs, nextMs } = MELEE[id];
      return [id, [head, body, leg, landMs, nextMs]];
    }));
    assert.deepEqual(table, {
      punch: [40, 25, 20, 110, 400], heavy: [90, 55, 40, 320, 900], flying: [60, 38, 25, 150, 600], flyingHeavy: [100, 75, 50, 260, 1100],
    });
    for (const id of Object.keys(table)) assert.ok(MELEE[id].landMs + MELEE[id].openMs < MELEE[id].wholeMs && MELEE[id].wholeMs <= MELEE[id].nextMs, id);
  });
});

describe("a fist that waits", () => {
  for (const rate of RATES) {
    test(`stands drawn back as long as it is told to, and everything after it is later, ${rate} frames a second`, () => {
      for (const row of ["punch", "heavy"]) {
        const weight = row === "heavy" ? "heavy" : "light";
        const { landMs, nextMs, wholeMs } = MELEE[row];
        const drawn = landMs * WAITS_AT[row];
        const { blows, frames } = play(rate, [[500, down(weight)], [500 + nextMs + 200, up(weight)]], { waits: (ms) => ms < 500 + drawn + 65 });
        // Asked every 10 ms from the moment it is drawn back.
        near(blows[0].landsAt, 500 + landMs + 70, 0.01, row);
        near(blows[1].at, 500 + nextMs + 70, 0.01, row);
        const stands = frames.filter(({ waits }) => waits);
        assert.ok(stands.length > 0);
        for (const { phase } of stands) near(phase, drawn / wholeMs, 1e-9);
        for (let i = 1; i < frames.length; i += 1) {
          if (frames[i].active && frames[i - 1].active && frames[i].now < 500 + nextMs) assert.ok(frames[i].phase >= frames[i - 1].phase - 1e-9);
        }
      }
    });

    test(`never longer than ${MELEE.waitMs} ms, drawn back and out together, ${rate} frames a second`, () => {
      const { blows } = play(rate, [[500, press("light")]], { waits: () => true });
      near(blows[0].landsAt, 500 + MELEE.punch.landMs + MELEE.waitMs, 0.01);
      const out = play(rate, [[500, press("light")]], { waits: (_, landsIn) => landsIn === 0, meets: () => false });
      near(out.blows[0].landsAt, 500 + MELEE.punch.landMs + MELEE.punch.openMs + MELEE.waitMs, 0.01);
    });

    test(`in the air it waits no longer than until his feet are down, ${rate} frames a second`, () => {
      const downMs = 580;
      const { blows } = play(rate, [[500, press("light")]], { waits: () => true, at: (ms) => ({ ...EMPTY, inAir: ms < downMs }) });
      assert.ok(blows[0].landsAt !== null && blows[0].landsAt <= downMs + 1000 / rate + 100, `${blows[0].landsAt}`);
    });
  }

  test("a drop ends the waiting", () => {
    const { frames } = play(60, [[500, press("heavy")], [700, (melee, ms) => melee.drop(ms)]], { waits: () => true });
    assert.ok(!frames.some(({ now, waits }) => waits && now > 700));
  });
});

const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
const floor = { walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], bounds: wide };

/** Asks for a step along -Z in every frame, as the punch does. */
function step(rate, world, { from = [0, 0], metres = 0.5, need = metres, run = false, jump = false, y = 0 } = {}) {
  const sim = new MovementSim(createMoveWorld(world));
  sim.reset(from[0], y, from[1], 0);
  let now = 1000;
  sim.advance(now, 0);
  if (run) sim.button("forward", true, now, now);
  if (run) for (const until = now + 1500; now < until;) sim.advance(now += 1000 / rate, 0);
  if (jump) sim.button("jump", true, now, now);
  if (jump) sim.advance(now += 34, 0);
  const start = { x: sim.state.x, z: sim.state.z, speed: Math.hypot(sim.state.vx, sim.state.vz) };
  const began = now;
  sim.openStep(metres);
  let fastest = 0;
  while (now < began + 400) {
    const left = need - (start.z - sim.state.z);
    sim.stepToward(0, -1, Math.max(0, run ? need : left), Math.max(0, began + 250 - now));
    now += 1000 / rate;
    sim.advance(now, 0);
    fastest = Math.max(fastest, Math.hypot(sim.state.vx, sim.state.vz));
  }
  return { sim, gone: start.z - sim.state.z, start, fastest, ms: now - began };
}

describe("the step in", () => {
  for (const rate of RATES) {
    test(`goes as far as it is asked to and no further, ${rate} frames a second`, () => {
      near(step(rate, floor).gone, 0.5, 0.01);
      near(step(rate, floor, { need: 0.3 }).gone, 0.3, 0.03);
      assert.equal(step(rate, floor, { metres: 0 }).gone, 0);
    });

    test(`gives no speed: a jog is as fast during it and after it, ${rate} frames a second`, () => {
      const { fastest, start, sim, gone, ms } = step(rate, floor, { run: true });
      near(fastest, start.speed, 1e-6);
      near(sim.view.speed, start.speed, 1e-6);
      near(gone, (start.speed * ms) / 1000 + 0.5, 0.06);
    });

    test(`not off an edge, not into a wall, not in the air, ${rate} frames a second`, () => {
      const deck = { ...floor, blockingVolumes: [{ center: [0, 1, 0], size: [4, 2, 4] }] };
      const edge = step(rate, deck, { from: [0, -1.6], y: 2, metres: 1.2 });
      assert.ok(edge.sim.state.y === 2 && edge.sim.state.z > -2 && edge.sim.view.grounded, `${edge.sim.state.z}`);
      const wall = { ...floor, blockingVolumes: [{ center: [0, 1.5, -1], size: [4, 3, 0.2] }] };
      const before = step(rate, wall, { from: [0, -0.35], metres: 1.2 });
      assert.ok(before.sim.state.z >= -0.9 + 0.35 - 1e-6, `${before.sim.state.z}`);
      near(step(rate, floor, { jump: true }).gone, 0, 1e-9);
    });
  }

  test("a jump out of it takes none of it along, and a new place ends it", () => {
    const sim = new MovementSim(createMoveWorld(floor));
    sim.reset(0, 0, 0, 0);
    let now = 1000;
    sim.advance(now, 0);
    sim.openStep(0.8);
    sim.stepToward(0, -1, 0.8, 300);
    for (let i = 0; i < 5; i += 1) sim.advance(now += 1000 / 120, 0);
    assert.ok(sim.state.z < 0);
    sim.button("jump", true, now, now);
    sim.advance(now += 25, 0);
    const { z } = sim.state;
    for (let i = 0; i < 20; i += 1) sim.advance(now += 1000 / 120, 0);
    assert.equal(sim.state.z, z);
    sim.openStep(0.8);
    sim.reset(3, 0, 3, 0);
    sim.stepToward(0, -1, 0.8, 300);
    for (let i = 0; i < 20; i += 1) sim.advance(now += 1000 / 120, 0);
    assert.equal(sim.state.z, 3);
  });
});

const quiet = new Proxy({}, { get: () => () => {} });

/** A drone as somebody to strike at would be too much of one thing: a round post, 0.5 m across and as high as he is, that can move. */
function makePost(x, z, speedX = 0, low = 0, high = 1.55) {
  const at = new THREE.Vector3(x, (low + high) / 2, z);
  const moved = new THREE.Vector3();
  const RADIUS = 0.25;
  const hitboxes = {
    getWorldBounds: (out) => { out.center.copy(at); out.radius = (high - low) / 2; },
    raycast: ({ origin, direction }, most, out) => {
      const [dx, dz, ox, oz] = [direction.x, direction.z, origin.x - at.x, origin.z - at.z];
      const a = dx * dx + dz * dz;
      const b = ox * dx + oz * dz;
      const c = ox * ox + oz * oz - RADIUS * RADIUS;
      const root = b * b - a * c;
      if (a < 1e-9 || root < 0) return false;
      const distance = (-b - Math.sqrt(root)) / a;
      const y = origin.y + direction.y * distance;
      if (distance < 0 || distance > most || y < low || y > high) return false;
      out.zone = y > high - 0.15 ? "head" : "body";
      out.part = null;
      out.distance = distance;
      out.point.copy(origin).addScaledVector(direction, distance);
      out.normal.set(0, 0, 1);
      return true;
    },
  };
  return {
    at, moved,
    handle: { targetId: "t", root: new THREE.Group(), hitboxes, shootableMeshes: [], path: null, moved },
    go: (dt) => { moved.set(speedX * dt, 0, 0); return () => at.add(moved); },
  };
}

const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });
const EYE = 1.38;

/** He stands or runs at a post, clicks at a distance from its front, and what comes of it. */
function strike(rate, { far, weight = "light", run = false, post = makePost(0, 0), eyeY = EYE, inAir = false, way = [0, 0, -1], wall = null, blocks = [] }) {
  const driver = new MovementDriver(createMoveWorld({ ...floor, blockingVolumes: blocks }));
  driver.sim.settings.freeHands = true;
  const hits = [];
  const punches = new Punches({
    bullets: { handleOf: () => post.handle }, getTargets: () => [{ id: "t", disabled: false }], getHandle: () => undefined,
    castWorld: (from, to, most) => {
      if (wall === null || to.z >= 0) return null;
      const distance = (wall - from.z) / to.z;
      return distance > 0 && distance <= most
        ? { point: from.clone().addScaledVector(to, distance), normal: new THREE.Vector3(0, 0, 1), distance, object: undefined, face: null }
        : null;
    },
    game: { getAudio: () => quiet, getStore: () => ({ hit: (_, damage) => { hits.push(damage); return null; } }) },
  });
  let now = 10_000;
  const front = post.at.z + 0.1;
  driver.place(0, 0, run ? front + 9 : front + far, 0, false);
  driver.advance(now, 0);
  if (run) for (const code of ["KeyW", "ShiftLeft"]) driver.key(code, true, KEYS, {}, now, now);
  const look = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(...way).normalize(), firstPerson: true };
  const frame = () => {
    now += 1000 / rate;
    const drawn = post.go(1 / rate);
    driver.advance(now, 0);
    look.eye.set(driver.view.x, eyeY, driver.view.z);
    look.from.copy(look.eye);
    punches.step({ armed: false, free: true, inAir, body: driver.sim }, look, now);
    drawn();
  };
  frame();
  while (driver.view.z - front > far + 1e-6) frame();
  const from = { z: driver.view.z, now };
  punches.press(now, weight);
  let landed = null;
  for (const until = now + 700; now < until && landed === null;) {
    frame();
    if (punches.melee.landed) landed = { on: punches.view.strike.kind, after: now - from.now, gone: from.z - driver.view.z, waited: punches.melee.waited };
  }
  return { ...landed, hits, driver, front };
}

describe("getting there", () => {
  for (const rate of RATES) {
    test(`somebody just out of reach: he goes there, and as far as he has to, ${rate} frames a second`, () => {
      const light = strike(rate, { far: 1.4 });
      assert.equal(light.on, "target");
      assert.deepEqual(light.hits, [MELEE.punch.body]);
      assert.ok(light.gone > 0.2 && light.gone <= MELEE.stepIn + 0.01, `${light.gone}`);
      const heavy = strike(rate, { far: 1.7, weight: "heavy" });
      assert.equal(heavy.on, "target");
      assert.deepEqual(heavy.hits, [MELEE.heavy.body]);
      assert.ok(heavy.gone > 0.5 && heavy.gone <= MELEE.heavyStepIn + 0.01, `${heavy.gone}`);
      for (const one of [light, heavy]) assert.ok(one.driver.view.z - one.front >= STEP_ENDS_AT - 0.02);
    });

    test(`nobody there, or too far for it: he stays where he is, ${rate} frames a second`, () => {
      for (const far of [1.7, 2.5]) {
        const { on, gone } = strike(rate, { far });
        assert.equal(on, "none");
        near(gone, 0, 1e-9);
      }
      near(strike(rate, { far: 1.3, way: [Math.sin(0.42), 0, -Math.cos(0.42)] }).gone, 0, 1e-9, "24 degrees beside");
      near(strike(rate, { far: 1.3, wall: -0.2 + 1 }).gone, 0, 1e-9, "behind a wall");
    });

    test(`running at somebody the fist waits for him, ${rate} frames a second`, () => {
      const run = strike(rate, { far: 3, run: true });
      assert.equal(run.on, "target");
      assert.ok(run.waited > 0 && run.waited <= MELEE.waitMs, `${run.waited}`);
      const close = strike(rate, { far: 1.6, run: true });
      assert.equal(close.on, "target");
      assert.equal(close.waited, 0);
      assert.equal(strike(rate, { far: 6, run: true }).waited, 0);
    });

    test(`in a jump also somebody a little under the crosshair, on the ground nobody, ${rate} frames a second`, () => {
      const low = { far: 0.8, post: makePost(0, 0, 0, 0, 1.1), eyeY: 1.38 };
      assert.equal(strike(rate, { ...low, inAir: true }).on, "target");
      assert.equal(strike(rate, low).on, "none");
      assert.equal(strike(rate, { ...low, post: makePost(0, 0, 0, 0, 0.7), inAir: true }).on, "none");
    });
  }

  test("each slider at 0 is without it", () => {
    const saved = { ...MELEE };
    try {
      Object.assign(MELEE, { waitMs: 0, stepIn: 0, heavyStepIn: 0, below: 0 });
      assert.equal(strike(60, { far: 1.4 }).on, "none");
      assert.equal(strike(60, { far: 1.4 }).gone, 0);
      assert.equal(strike(60, { far: 3, run: true }).waited, 0);
      assert.equal(strike(60, { far: 0.8, post: makePost(0, 0, 0, 0, 1.1), inAir: true }).on, "none");
    } finally {
      Object.assign(MELEE, saved);
    }
  });
});

describe("the aim button on the glass", () => {
  const tapAim = (made) => {
    made.press(1, "aim");
    made.pass(60);
    made.up(1);
  };

  test("with empty hands a tap is one blow and nothing stays on; with a gun the sight stays", () => {
    const made = makeGlass();
    made.setOpen(true);
    made.setPlate(null);
    tapAim(made);
    made.pass(50);
    assert.ok(!made.hands.held("aim"));
    assert.deepEqual(made.heard, ["aim down", "aim up"]);
    made.setPlate("longGun");
    tapAim(made);
    made.pass(50);
    assert.ok(made.hands.held("aim"));
    // Put away with the sight up.
    made.setPlate(null);
    made.pass(50);
    assert.ok(!made.hands.held("aim"));
  });

  test("a finger that stays holds it, also when a gun comes meanwhile, and lets go with the finger", () => {
    const made = makeGlass();
    made.setOpen(true);
    made.setPlate(null);
    made.press(1, "aim");
    made.pass(100);
    assert.ok(made.hands.held("aim"));
    made.setPlate("shortGun");
    made.pass(20);
    made.up(1);
    made.pass(50);
    assert.ok(!made.hands.held("aim"));
  });
});

test("a tuning save from before plays without waiting, step and look below; one with them keeps them", () => {
  const book = new TuningBook([MELEE_TAB]);
  const own = book.everyNumber({});
  const old = { ...own };
  for (const key of Object.keys(old)) if (/heavy|Heavy|waitMs|stepIn|below/.test(key)) delete old[key];
  const changes = book.changesFor({ changed: {}, all: old });
  assert.deepEqual(changes, { "melee.waitMs": 0, "melee.stepIn": 0, "melee.heavyStepIn": 0, "melee.below": 0 });
  assert.deepEqual(book.changesFor({ changed: {}, all: own }), {});
});
