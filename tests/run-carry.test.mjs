// How a gun is carried in a run: the rules, without a body or a picture.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { RUN, RUN_WAYS, RunCarry, SHOT_ANGLE, dropOf, getRunWay, readRunWay } = await loadModule("/src/game/anim/run-carry.ts");
const { keepLeftArm, keepShoulder, letLeftArmRun, placeRunGun } = await loadModule("/src/game/scene/runtime/run-gun.ts");
const { createHumanPose } = await loadModule("/src/game/anim/human-pose.ts");
const { swingArms } = await loadModule("/src/game/anim/free-arms.ts");
const { createArmChain } = await loadModule("/src/game/scene/runtime/arm-ik.ts");
const { createSway, settle } = await loadModule("/src/game/anim/sway.ts");

const FIELDS = ["right", "up", "ahead", "yaw", "pitch", "roll"];
/** Two steps of a sprint (seconds). */
const CYCLE = 0.52;
const JOG = { sprinting: false, hands: false, leftNeeded: false, leftAway: false, aiming: false, busy: 0, running: true, speed: 5.6, verticalSpeed: 0, turnRate: 0, aimPitch: 0 };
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
  beforeEach(() => {
    reset();
    RUN.way = 1;
  });
  afterEach(() => reset());

  test("nobody gets another run than today's by himself", () => {
    assert.equal(before.way, 0);
    assert.deepEqual(["", "?run=0", "?run=x", "?other=a"].map(readRunWay), [0, 0, 0, 0]);
    assert.deepEqual(["?run=a", "?movedebug&run=b"].map((search) => RUN_WAYS[readRunWay(search)]), ["a", "b"]);
    RUN.way = 0;
    assert.equal(getRunWay(), null);
    const carry = run(1, () => SPRINT);
    assert.ok(carry.off && carry.numbers === null && carry.share === 0 && carry.elbowOut("left") === 0);
    for (const field of FIELDS) assert.equal(placeOf(carry)[field], 0);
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
    for (const field of FIELDS) RUN.ways.a.long.own.swing[field] = 0;
    const { yaw } = RUN.ways.a.long.own.place;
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

  test("while the range stands nothing moves, but a new number shows", () => {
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

  test("the switch back to today lets it out softly, down to nothing at all", () => {
    const carry = run(1.3, () => SPRINT);
    RUN.way = 0;
    let last = placeOf(carry);
    run(2.5, () => SPRINT, { carry, from: 1.3, each: () => {
      const now = placeOf(carry);
      assert.ok(Math.abs(now.yaw - last.yaw) < 5);
      last = now;
    } });
    assert.ok(carry.off);
    for (const field of FIELDS) assert.equal(placeOf(carry)[field], 0);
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

describe("a run with one hand on the gun", () => {
  const before = RUN.way;
  beforeEach(() => {
    RUN.way = 2;
  });
  afterEach(() => {
    RUN.way = before;
    RUN.amount = 1;
  });
  /** Seconds until `leftFree` is past `to`, from a run of `carry` under `frame`. */
  const secondsTo = (carry, frame, to, hz = 200) => {
    const up = to > carry.leftFree;
    for (let i = 0; i < 2 * hz; i++) {
      if (up ? carry.leftFree >= to : carry.leftFree <= to) return i / hz;
      run(1 / hz, () => frame, { hz, carry });
    }
    return Infinity;
  };

  test("the left hand lets go only in a sprint, and only on this way", () => {
    assert.equal(run(2, () => JOG).leftFree, 0);
    assert.ok(run(0.6, () => SPRINT).leftFree > 0.97);
    // A tap of the sprint: it only loosens and is back.
    const tap = run(0.03, () => SPRINT).leftFree;
    assert.ok(tap < 0.25, `${tap}`);
    RUN.way = 1;
    assert.equal(run(2, () => SPRINT).leftFree, 0);
  });

  test("it is back soon when it is wanted, and never faster than a hand", () => {
    for (const [name, wants] of Object.entries({
      aim: { ...SPRINT, aiming: true }, shot: { ...SPRINT, busy: 1 }, reload: { ...SPRINT, hands: true, leftNeeded: true }, stop: { ...JOG, running: false, speed: 0 },
    })) {
      const seconds = secondsTo(run(1.3, () => SPRINT, { hz: 200 }), wants, 0.1);
      assert.ok(seconds > 0.12 && seconds < 0.36, `${name}: ${seconds} s`);
      let last = 1;
      const carry = run(1.3, () => SPRINT);
      last = carry.leftFree;
      run(0.6, () => wants, { carry, each: () => {
        // Its way is about 0.7 m long, so this is its fastest: 11 cm in a frame of 60.
        assert.ok(last - carry.leftFree < 0.16, `${name}: ${last - carry.leftFree} in a frame`);
        last = carry.leftFree;
      } });
      assert.ok(carry.leftFree < 0.01, name);
    }
  });

  test("while another gun is taken it runs on; while it is on an edge it stays where it came from", () => {
    const carry = run(1.3, () => SPRINT);
    const free = carry.leftFree;
    assert.ok(run(0.5, () => ({ ...SPRINT, hands: true }), { carry }).leftFree >= free);
    // Over a block: the hand on it is laid over the free arm.
    const on = carry.leftFree;
    assert.equal(run(0.5, () => ({ ...JOG, hands: true, leftAway: true }), { carry }).leftFree, on);
    // A reload in the middle of it wants the hand at the gun.
    assert.ok(run(0.5, () => ({ ...JOG, hands: true, leftAway: true, leftNeeded: true }), { carry }).leftFree < 0.02);
    assert.ok(run(0.5, () => ({ ...SPRINT, hands: true, leftAway: true }), { carry }).leftFree < 0.02, "and it does not let go up there");
  });

  test("the slider for all of it takes the free hand along", () => {
    const carry = run(1.3, () => SPRINT);
    RUN.amount = 0;
    assert.equal(carry.leftFree, 0);
  });

  test("a long gun and a pistol stand up, the heavy one hangs, and none is at the crosshair", () => {
    for (const own of [true, false]) {
      const [long, pistol, heavy] = ["long", "pistol", "heavy"].map((kind) => {
        const seen = [];
        run(3, () => SPRINT, { each: (carry, t) => { if (t > 1.5) seen.push(placeOf(carry, kind, own)); } });
        return { low: Math.min(...seen.map((one) => one.pitch)), high: Math.max(...seen.map((one) => one.pitch)) };
      });
      assert.ok(long.low > 25 && pistol.low > 25, JSON.stringify([long, pistol]));
      assert.ok(heavy.high < 0, JSON.stringify(heavy));
    }
  });

  test("a shot out of it: the barrel is there in its frame, for all three kinds and both views", () => {
    for (const kind of ["long", "heavy", "pistol"]) {
      for (const own of [true, false]) {
        for (let start = 1; start < 1.6; start += 0.07) {
          const carry = run(start, () => SPRINT);
          carry.step({ ...SPRINT, busy: 1 }, 1 / 60);
          carry.shoot(kind, own);
          assert.ok(angleOf(placeOf(carry, kind, own)) <= SHOT_ANGLE + 1e-9);
          run(0.07, () => ({ ...JOG, busy: 1 }), { carry, from: start });
          assert.ok(angleOf(placeOf(carry, kind, own)) < 1);
        }
      }
    }
  });

  test("from both hands to one in the middle of a run nothing jumps", () => {
    for (const kind of ["long", "heavy", "pistol"]) {
      RUN.way = 1;
      const carry = run(1.3, () => SPRINT);
      let last = placeOf(carry, kind);
      let free = carry.leftFree;
      for (const way of [2, 1, 2]) {
        RUN.way = way;
        run(0.4, () => SPRINT, { carry, from: 1.3, each: (one, t) => {
          const now = placeOf(one, kind);
          // (The steps of this run begin anew at each change of the way.)
          if (t > 1.32) assert.ok(Math.hypot(now.yaw - last.yaw, now.pitch - last.pitch, now.roll - last.roll) < 13, `${kind}: ${JSON.stringify([last, now])}`);
          assert.ok(Math.abs(one.leftFree - free) < 0.15);
          last = now;
          free = one.leftFree;
        } });
      }
    }
  });
});

describe("the left arm between the gun and its run", () => {
  function createBody() {
    const model = new THREE.Group();
    const bones = [];
    const add = (parent, name, x, y, z = 0) => {
      const bone = new THREE.Bone();
      bone.name = name;
      bone.position.set(x, y, z);
      parent.add(bone);
      bones.push(bone);
      return bone;
    };
    const chest = add(model, "Spine2", 0, 1.3);
    const upper = add(add(chest, "LeftShoulder", 0.04, 0.1), "LeftArm", 0.13, 0);
    const hand = add(add(upper, "LeftForeArm", 0, -0.25), "LeftHand", 0, -0.23);
    for (const [finger, off] of [["Index", 0.03], ["Middle", 0], ["Pinky", -0.04]]) add(hand, `LeftHand${finger}1`, off, -0.09);
    model.updateMatrixWorld(true);
    const left = createArmChain(model, "Left", new Map(bones.map((bone) => [bone, bone.matrixWorld.clone()])));
    return { model, left, right: null, chest, chestRestInverse: new THREE.Quaternion() };
  }
  /** The arm on the gun: before the chest, its forearm rolled. */
  const holdGun = ({ model, left }) => {
    left.upper.parent.quaternion.setFromEuler(new THREE.Euler(0, 0.2, 0.1));
    left.upper.quaternion.setFromEuler(new THREE.Euler(-1.1, 0.5, 0.4));
    left.fore.quaternion.setFromEuler(new THREE.Euler(-1.2, 1.4, 0));
    left.hand.quaternion.setFromEuler(new THREE.Euler(0.3, 1.2, -0.4));
    model.updateMatrixWorld(true);
  };

  test("off it, on in the steps and back: no joint ever goes the long way round, and it ends on the gun", () => {
    const body = createBody();
    const { left } = body;
    const pose = createHumanPose();
    const last = {};
    const joints = { upper: left.upper, fore: left.fore, hand: left.hand };
    left.upper.parent.quaternion.identity();
    keepLeftArm();
    for (let i = 0; i <= 90; i++) {
      const share = Math.min(1, i / 18, (90 - i) / 18);
      left.upper.parent.quaternion.identity();
      keepShoulder(left);
      holdGun(body);
      const onGun = left.hand.getWorldPosition(new THREE.Vector3());
      swingArms(pose, { phase: wrap(i / 31), way: 1, sideways: 0, walk: 0, dash: 1, crouch: 0, firstPerson: 0 });
      if (share > 0) letLeftArmRun(body, pose.arms[0], share);
      else keepLeftArm();
      body.model.updateMatrixWorld(true);
      const at = left.hand.getWorldPosition(new THREE.Vector3());
      if (share === 0) assert.ok(at.distanceTo(onGun) < 1e-6);
      for (const [name, joint] of Object.entries(joints)) {
        if (last[name]) assert.ok(joint.quaternion.angleTo(last[name]) < 0.35, `${name} ${joint.quaternion.angleTo(last[name])} at ${i}`);
        last[name] = joint.quaternion.clone();
      }
      if (last.at) assert.ok(at.distanceTo(last.at) < 0.12, `hand ${at.distanceTo(last.at)} at ${i}`);
      last.at = at;
    }
  });
});
