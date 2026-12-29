// How a gun is carried in a run: the rules, without a body or a picture.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { RUN, RunCarry, SHOT_ANGLE, dropOf } = await loadModule("/src/game/anim/run-carry.ts");
const { placeRunGun } = await loadModule("/src/game/scene/runtime/run-gun.ts");
const { createSway, settle } = await loadModule("/src/game/anim/sway.ts");

const FIELDS = ["right", "up", "ahead", "yaw", "pitch", "roll"];
/** Two steps of a sprint (seconds). */
const CYCLE = 0.52;
const JOG = { sprinting: false, hands: false, aiming: false, busy: 0, running: true, speed: 5.6, verticalSpeed: 0, turnRate: 0, aimPitch: 0 };
const SPRINT = { ...JOG, sprinting: true, speed: 8.6 };
const placeOf = (carry, kind = "long", own = true) => ({ ...carry.placeOf(kind, own, {}) });
const angleOf = ({ yaw, pitch }) => Math.hypot(yaw, pitch);
const wrap = (turns) => turns - Math.floor(turns);

/** A run of `seconds`; `at(t)` gives the frame, `each` sees every one of them. */
function run(seconds, at, { hz = 60, carry = new RunCarry(), from = 0, each } = {}) {
  const dt = 1 / hz;
  for (let i = 1; i <= Math.round(seconds * hz); i++) {
    const frame = at(from + i * dt);
    carry.step(frame, dt);
    carry.follow(frame.running ? wrap((from + i * dt) / CYCLE) : null, CYCLE, dt);
    if (frame.shoots) carry.shoot("long", true);
    each?.(carry, from + i * dt, frame);
  }
  return carry;
}

describe("a gun in a run", () => {
  const before = structuredClone(RUN);
  /** Number by number: the tuning menu holds on to the objects. */
  const reset = (live = RUN, from = before) => {
    for (const [key, value] of Object.entries(from)) {
      if (value !== null && typeof value === "object") reset(live[key], value);
      else live[key] = value;
    }
  };
  afterEach(() => reset());

  test("everybody gets it as the owner approved it", () => {
    assert.equal(before.amount, 1);
    const long = placeOf(run(1.3, () => SPRINT));
    // Before his own eyes and from outside, long gun and pistol: off the aim to the left and up, and lower.
    assert.deepEqual([before.long.own.place, before.long.seen.place, before.pistol.own.place, before.pistol.seen.place].map((one) => FIELDS.map((field) => one[field])), [
      [-0.023, -0.028, -0.045, 28, 7, 14], [-0.03, -0.12, 0.03, 46, 16, 14], [-0.012, -0.014, 0, 24, 4, 10], [0.01, 0.045, -0.01, 30, 24, 8],
    ]);
    assert.ok(long.yaw > 20 && long.up < 0);
  });

  test("at an amount of 0 there is nothing of it, whatever he does", () => {
    RUN.amount = 0;
    const carry = run(1.3, () => ({ ...SPRINT, turnRate: 3, verticalSpeed: 4, aimPitch: -0.8 }), { each: (one) => {
      assert.ok(one.off && one.share === 0);
      for (const kind of ["long", "heavy", "pistol"]) for (const own of [true, false]) assert.ok(FIELDS.every((field) => placeOf(one, kind, own)[field] === 0));
      assert.ok(one.elbowOut("left") === 0 && one.elbowOut("right") === 0);
    } });
    RUN.amount = 1;
    assert.ok(!carry.off && placeOf(carry).yaw > 20, "and it is there again at once");
  });

  test("the same at 60, 144 and 200 frames a second", () => {
    for (const seconds of [0.15, 0.3, 0.5, 1, 1.7]) {
      const [slow, ...fast] = [60, 144, 200].map((hz) => placeOf(run(seconds, () => SPRINT, { hz })));
      // A frame of 1/144 s does not end at every time asked for: the steps are up to 3.5 ms further.
      for (const one of fast) {
        for (const field of FIELDS) {
          const within = ["yaw", "pitch", "roll"].includes(field) ? 1 : 0.0025;
          assert.ok(Math.abs(one[field] - slow[field]) < within, `${field} after ${seconds} s: ${one[field]}, ${slow[field]}`);
        }
      }
    }
  });

  test("it goes with the steps: each cycle the same, left and right not", () => {
    const seen = [];
    run(6 * CYCLE, () => SPRINT, { hz: 100 / CYCLE, each: (carry) => seen.push(placeOf(carry)) });
    const last = seen.slice(500, 600);
    for (const [i, one] of seen.slice(400, 500).entries()) {
      for (const field of FIELDS) assert.ok(Math.abs(one[field] - last[i][field]) < 0.02, field);
    }
    const spread = (field) => Math.max(...last.map((one) => one[field])) - Math.min(...last.map((one) => one[field]));
    assert.ok(spread("right") > 0.03 && spread("up") > 0.02 && spread("roll") > 5, "it lives");
    // Up and down twice, to the sides once.
    const highest = last.filter((one, i) => one.up > last[(i + 99) % 100].up && one.up >= last[(i + 1) % 100].up);
    const right = last.filter((one, i) => one.right > last[(i + 99) % 100].right && one.right >= last[(i + 1) % 100].right);
    assert.deepEqual([highest.length, right.length], [2, 1]);
    // It is lowest after a foot has landed, and its barrel swings after the gun.
    const at = (field, pick) => last.findIndex((one) => one[field] === pick(...last.map((every) => every[field]))) / 100;
    const lowest = wrap(at("up", Math.min) * 2 + 0.02) / 2;
    assert.ok(lowest > 0.02 && lowest < 0.25, `lowest at ${lowest}`);
  });

  test("it drops at a foot faster than it comes up", () => {
    const heights = Array.from({ length: 1000 }, (_, i) => -dropOf(i / 2000));
    const down = heights.filter((one, i) => one < heights[(i + 999) % 1000]).length;
    assert.ok(down > 250 && down < 450, `${down} of 1000 on the way down`);
  });

  test("the muzzle stays left of the middle, below the crosshair, and near", () => {
    for (const kind of ["pistol", "long"]) {
      for (const own of [true, false]) {
        run(3, (t) => ({ ...SPRINT, turnRate: 4 * Math.sin(3 * t) }), { each: (carry, t) => {
          const one = placeOf(carry, kind, own);
          assert.ok(Math.hypot(one.right, one.up, one.ahead) < 0.22, "near its place");
          assert.ok(Math.abs(one.yaw) < 70 && Math.abs(one.pitch) < 40 && Math.abs(one.roll) < 35, JSON.stringify(one));
          if (t > 0.8) assert.ok(one.yaw > 8, `muzzle at ${one.yaw}`);
        } });
      }
    }
  });

  test("in a jog the barrel stays on the aim, and the gun still lives", () => {
    let most = 0;
    run(2, () => JOG, { each: (carry) => {
      const one = placeOf(carry);
      assert.equal(angleOf(one), 0);
      most = Math.max(most, Math.abs(one.right));
    } });
    assert.ok(most > 0.004 && most < 0.02, `${most} m to the side`);
  });

  test("a start and a stop swing past their place, a little", () => {
    let furthest = 0;
    for (const field of FIELDS) RUN.long.own.swing[field] = 0;
    const { yaw } = RUN.long.own.place;
    const carry = run(1.5, () => SPRINT, { each: (one) => { furthest = Math.max(furthest, placeOf(one).yaw); } });
    assert.ok(furthest > yaw * 1.02 && furthest < yaw * 1.2, `${furthest} of ${yaw}`);
    let least = 0;
    run(1.5, () => ({ ...JOG, running: false, speed: 0 }), { carry, each: (one) => { least = Math.min(least, placeOf(one).yaw); } });
    assert.ok(least < 0 && least > -yaw * 0.2, `${least}`);
    assert.ok(angleOf(placeOf(carry)) < 0.05, "and is back on the aim");
  });

  test("a shot out of a run: the barrel is there in its frame, all of the gun in 70 ms, and it stays", () => {
    for (const hz of [30, 60, 144, 200]) {
      for (let start = 1; start < 1.6; start += 0.07) {
        const carry = run(start, () => SPRINT, { hz });
        assert.ok(angleOf(placeOf(carry)) > 15, "it is off the aim before");
        run(1 / hz, () => ({ ...SPRINT, busy: 1, shoots: true }), { hz, carry, from: start });
        assert.ok(angleOf(placeOf(carry)) <= SHOT_ANGLE + 1e-9, `${angleOf(placeOf(carry))} degrees at ${hz}`);
        run(0.07, () => ({ ...JOG, busy: 1 }), { hz, carry, from: start });
        run(0.28, () => ({ ...JOG, busy: 1 }), { hz, carry, from: start + 0.07, each: (one) => {
          const { right, up, ahead, roll, ...turn } = placeOf(one);
          assert.ok(angleOf(turn) < 1 && Math.abs(roll) < 4 && Math.hypot(right, up, ahead) < 0.012, JSON.stringify(placeOf(one)));
        } });
        assert.ok(Math.hypot(...FIELDS.map((field) => placeOf(carry)[field])) < 1e-3);
      }
    }
  });

  test("the same shot for every kind of gun in both views, also looking down", () => {
    for (const kind of ["long", "heavy", "pistol"]) {
      for (const own of [true, false]) {
        for (const aimPitch of [0.6, 0, -0.8, -1.5]) {
          const carry = run(1.3, () => ({ ...SPRINT, aimPitch }));
          carry.step({ ...SPRINT, aimPitch, busy: 1 }, 1 / 60);
          carry.shoot(kind, own);
          assert.ok(angleOf(placeOf(carry, kind, own)) <= SHOT_ANGLE + 1e-9, `${kind} ${own} ${aimPitch}`);
          run(0.08, () => ({ ...JOG, aimPitch, busy: 1 }), { carry, from: 1.3 });
          assert.ok(angleOf(placeOf(carry, kind, own)) < 1);
        }
      }
    }
  });

  test("whatever he does, no frame is a jump", () => {
    let seed = 7;
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const kinds = [
      () => SPRINT, () => SPRINT, () => JOG,
      () => ({ ...JOG, running: false, speed: 0 }),
      () => ({ ...SPRINT, hands: true }),
      () => ({ ...JOG, aiming: true }),
      () => ({ ...SPRINT, running: false, verticalSpeed: 7 - 14 * chance() }),
      () => ({ ...SPRINT, turnRate: 12 * (chance() - 0.5) }),
    ];
    const carry = new RunCarry();
    let last = null;
    let kind = SPRINT;
    let until = 0;
    run(120, (t) => {
      if (t > until) {
        kind = kinds[Math.floor(chance() * kinds.length)]();
        until = t + 0.03 + chance() * 0.5;
      }
      return kind;
    }, { carry, each: () => {
      const now = placeOf(carry);
      if (last) {
        assert.ok(Math.hypot(now.right - last.right, now.up - last.up, now.ahead - last.ahead) < 0.027, `place ${JSON.stringify([last, now])}`);
        assert.ok(Math.hypot(now.yaw - last.yaw, now.pitch - last.pitch, now.roll - last.roll) < 11, `turn ${JSON.stringify([last, now])}`);
      }
      last = now;
    } });
  });

  test("steps that begin anew somewhere else do not throw the gun", () => {
    const carry = run(1.3, () => SPRINT);
    let last = placeOf(carry);
    for (let i = 0; i < 30; i++) {
      carry.step(SPRINT, 1 / 60);
      carry.follow(wrap(0.5 + 1.3 / CYCLE + i / 60 / CYCLE), CYCLE, 1 / 60);
      const now = placeOf(carry);
      if (i === 0) carry.follow(null, CYCLE, 0);
      assert.ok(Math.abs(now.right - last.right) < 0.014, `${now.right - last.right}`);
      last = now;
    }
  });

  test("while the range stands nothing moves, but another amount shows", () => {
    const carry = run(1.3, () => SPRINT);
    const before = placeOf(carry);
    for (let i = 0; i < 50; i++) {
      carry.step(SPRINT, 0);
      carry.follow(wrap(1.3 / CYCLE), CYCLE, 0);
    }
    for (const field of FIELDS) assert.ok(Math.abs(placeOf(carry)[field] - before[field]) < 1e-9, field);
    RUN.amount = 0;
    for (const field of FIELDS) assert.ok(Math.abs(placeOf(carry)[field]) < 0.01, field);
  });

  test("from outside the heavy one gets out of the way of his hip in a look down, and nothing else changes", () => {
    const at = (kind, own, degrees) => placeOf(run(1.3, () => ({ ...SPRINT, aimPitch: (degrees * Math.PI) / 180 })), kind, own);
    for (const degrees of [80, 20, 0, -2, -4]) assert.deepEqual(at("heavy", false, degrees), at("long", false, degrees), `${degrees}`);
    for (const degrees of [0, -45, -85]) assert.deepEqual(at("heavy", true, degrees), at("long", true, degrees), `${degrees}`);
    let last = at("heavy", false, -4);
    for (let degrees = -5; degrees >= -88; degrees--) {
      const [now, long] = [at("heavy", false, degrees), at("long", false, degrees)];
      assert.ok(now.up >= long.up && now.ahead <= long.ahead && now.pitch <= long.pitch);
      assert.ok(now.up - last.up >= 0 && now.up - last.up < 0.005, `${degrees}`);
      last = now;
    }
    const [down, long] = [at("heavy", false, -46), at("long", false, -46)];
    assert.ok(down.up - long.up > 0.12 && long.pitch - down.pitch > 8);
  });

  test("the spring is worked out exactly", () => {
    const [one, many] = [createSway(1), createSway(1)];
    settle(one, 0, 2.3, 0.6, 0.2);
    for (let i = 0; i < 50; i++) settle(many, 0, 2.3, 0.6, 0.004);
    assert.ok(Math.abs(one.value - many.value) < 1e-9 && Math.abs(one.speed - many.speed) < 1e-9);
  });

  test("a place is seen as it is written: right, up, ahead, muzzle left and up, canted left", () => {
    // The gun on an aim along -Z: barrel +X, top +Y, its right +Z.
    const gun = new THREE.Object3D();
    gun.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
    const rest = gun.quaternion.clone();
    placeRunGun(gun, { right: 0.1, up: 0.2, ahead: 0.3, yaw: 30, pitch: 0, roll: 0 }, 1, 1);
    assert.ok(gun.position.distanceTo(new THREE.Vector3(0.1, 0.2, -0.3)) < 1e-9);
    assert.ok(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(gun.quaternion).x + 0.5) < 1e-9, "to the left");
    gun.quaternion.copy(rest);
    placeRunGun(gun, { right: 0, up: 0, ahead: 0, yaw: 0, pitch: 30, roll: 0 }, 1, 1);
    assert.ok(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(gun.quaternion).y - 0.5) < 1e-9, "up");
    gun.quaternion.copy(rest);
    placeRunGun(gun, { right: 0, up: 0, ahead: 0, yaw: 0, pitch: 0, roll: 30 }, 1, 1);
    assert.ok(Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(gun.quaternion).x + 0.5) < 1e-9, "its top to the left");
  });
});
