import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const RATES = [60, 144, 200];
const SHARES = ["tuck", "drop", "climb", "wallFoot", "away", "gunUp"];

const { Parkour } = await loadModule("/src/game/scene/runtime/parkour.ts");
const { createArmChain, solveArmIK } = await loadModule("/src/game/scene/runtime/arm-ik.ts");
const { createGunHandTargets } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { getLabStation, LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
/** A wall on the left (its face at x = 0) and one ahead (z = 0). */
const CORNER = createMoveWorld({
  blockingVolumes: [{ center: [-0.5, 2, 5], size: [1, 4, 12] }, { center: [5, 2, -0.5], size: [12, 4, 1] }]
    .map((volume) => ({ ...volume, noClimb: true })),
  walkableSurfaces: [], collisionCircles: [], bounds: { minX: -20, maxX: 20, minZ: -20, maxZ: 20 },
});
const { LabPilot } = await loadModule("/src/sim/movement/lab-run.ts");

/** Two arms on a trunk, hanging, 0.48 m from shoulder to wrist. */
function createArms() {
  const model = new THREE.Group();
  const bind = new Map();
  const bones = [];
  const add = (parent, name, x, y) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, 0);
    parent.add(bone);
    bones.push(bone);
    return bone;
  };
  const trunk = add(model, "Spine2", 0, 1.3);
  for (const [side, x] of [["Left", 1], ["Right", -1]]) {
    const upper = add(add(trunk, `${side}Shoulder`, 0.04 * x, 0.1), `${side}Arm`, 0.13 * x, 0);
    const hand = add(add(upper, `${side}ForeArm`, 0, -0.25), `${side}Hand`, 0, -0.23);
    for (const [finger, off] of [["Index", 0.03], ["Middle", 0], ["Pinky", -0.04]]) add(hand, `${side}Hand${finger}1`, off * x, -0.09);
  }
  model.updateMatrixWorld(true);
  for (const bone of bones) bind.set(bone, bone.matrixWorld.clone());
  const rest = bones.map((bone) => bone.position.clone());
  const skeleton = { left: createArmChain(model, "Left", bind), right: createArmChain(model, "Right", bind) };
  /** As the body motion leaves them, before the arms are solved. */
  const pose = (at, drop) => {
    bones.forEach((bone, i) => {
      bone.position.copy(rest[i]);
      bone.quaternion.identity();
    });
    model.position.set(at.x, at.y - drop, at.z);
    model.rotation.y = Math.PI;
    model.updateMatrixWorld(true);
  };
  return { skeleton, pose };
}

describe("parkour body and hand", () => {
  /** Plays the first try of a station and calls `each` after every frame. */
  function play(id, hz, each, { gunBusy = 0, handBusy = false } = {}) {
    const station = getLabStation(id);
    const { start, drive, maxS } = station.tries[0];
    const sim = new MovementSim(LAB_WORLD);
    sim.reset(start.x, start.y, start.z, 0);
    sim.autopilot = new LabPilot(drive, maxS).fill;
    const parkour = new Parkour();
    const at = new THREE.Vector3();
    const dt = 1 / hz;
    let now = 1000;
    sim.advance(now, 0);
    for (let i = 0; i < maxS * hz; i += 1) {
      now += dt * 1000;
      const view = sim.advance(now, 0);
      at.set(view.x, view.y, view.z);
      parkour.step(view, at, 0, 0, gunBusy, handBusy, dt);
      each?.(view, parkour);
    }
    return parkour;
  }

  test("the hand's place is on the top edge of a real block and does not move", () => {
    for (const id of ["O3s", "O4s", "O6s", "T4", "T6"]) {
      for (const hz of RATES) {
        let first = null;
        play(id, hz, (view, { hand }) => {
          if (hand.phase === "none" || hand.phase === "back" || (first && hand.spot.distanceTo(first) > 0.5)) return;
          first ??= hand.spot.clone();
          assert.ok(hand.spot.distanceTo(first) < 1e-6, `${id} at ${hz}: the place moved`);
          const { x, y, z } = hand.spot;
          const on = LAB_WORLD.boxes.find((box) =>
            Math.abs(box.maxY - y) < 1e-6 && x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ);
          assert.ok(on, `${id} at ${hz}: not on a block`);
          const in_ = Math.min(x - on.minX, on.maxX - x, z - on.minZ, on.maxZ - z);
          assert.ok(in_ < 0.1, `${id} at ${hz}: ${in_} m in from the edge`);
        });
        assert.ok(first, `${id} at ${hz}: no hand came up`);
      }
    }
  });

  test("everything is gone again after the move", () => {
    for (const id of ["O3s", "O4s", "O6s", "T6", "W2"]) {
      const { cue, active } = play(id, 60);
      assert.equal(active, false, id);
      for (const share of SHARES) assert.ok(Math.abs(cue[share]) < 0.02, `${id}: ${share} ${cue[share]}`);
    }
  });

  test("the body does about the same at every frame rate", () => {
    for (const [id, share] of [["O4s", "tuck"], ["O4s", "drop"], ["T6", "climb"], ["W2", "wallFoot"], ["W2", "away"]]) {
      const [slow, ...others] = RATES.map((hz) => {
        let area = 0;
        play(id, hz, (_, { cue }) => { area += cue[share] / hz; });
        return area;
      });
      assert.ok(slow > 0.05, `${id} ${share} ${slow}`);
      for (const area of others) assert.ok(Math.abs(area - slow) < 0.04, `${id} ${share}: ${slow} and ${area}`);
    }
  });

  test("a busy hand stays on its work, a busy gun stays down", () => {
    play("T6", 60, (_, { hand, cue }) => {
      assert.equal(hand.phase, "none");
      assert.ok(cue.gunUp < 1e-6);
    }, { gunBusy: 1, handBusy: true });
  });

  test("with empty hands the right hand goes to the edge and home again without a jump", () => {
    for (const id of ["O7", "T2", "T4", "T5", "T6"]) {
      const { skeleton, pose } = createArms();
      const targets = createGunHandTargets();
      const now = new THREE.Vector3();
      const last = new THREE.Vector3();
      const way = new THREE.Vector3();
      const lastWay = new THREE.Vector3();
      let frames = 0;
      let held = 0;
      play(id, 200, (view, parkour) => {
        pose(view, parkour.cue.drop);
        parkour.placeFreeArms(skeleton, targets, 1);
        now.copy(targets.rightWrist).sub(view);
        way.copy(now).sub(last);
        if (frames > 1) {
          assert.ok(way.length() < 0.08, `${id}: ${way.length()} m in one frame, ${parkour.right.phase}`);
          assert.ok(way.distanceTo(lastWay) < 0.05, `${id}: a kink of ${way.distanceTo(lastWay)} m, ${parkour.right.phase}`);
        }
        if (parkour.right.phase === "hold") {
          held += 1;
          assert.ok(targets.rightWrist.distanceTo(parkour.hand.spot) < 0.5, `${id}: not beside the left hand`);
        }
        last.copy(now);
        lastWay.copy(way);
        frames += 1;
      });
      // The trunk here does not lean over the edge, so some let go early.
      assert.ok(held > 0, `${id}: the right hand never got there`);
    }
  });

  test("the hands do not jump when the gun is put away or drawn in the middle of a move", () => {
    const pole = new THREE.Vector3(0, -1, 0);
    const spot = new THREE.Vector3();
    const other = new THREE.Vector3();
    for (const id of ["O4s", "O7", "T6"]) {
      for (const swapAt of [2, 6, 12, 20, 1e9]) {
        for (const first of [true, false]) {
          const { skeleton, pose } = createArms();
          const targets = createGunHandTargets();
          const gun = {};
          const last = [new THREE.Vector3(), new THREE.Vector3()];
          const feet = new THREE.Vector3();
          let moved = 0;
          let frames = 0;
          play(id, 60, (view, parkour) => {
            if (parkour.active) moved += 1;
            const armed = first === (moved < swapAt);
            pose(view, parkour.cue.drop);
            if (armed) {
              // Held in front of the chest.
              targets.hasLeft = true;
              targets.leftWrist.set(view.x - 0.02, view.y + 1.2 - parkour.cue.drop, view.z - 0.32);
              targets.rightWrist.set(view.x + 0.12, view.y + 1.15 - parkour.cue.drop, view.z - 0.15);
              targets.leftQuat.identity();
              targets.rightQuat.identity();
              parkour.placeLeftHand(skeleton, targets, 1);
              solveArmIK(skeleton.left, targets.leftWrist, targets.leftQuat, pole, 1, 0);
              solveArmIK(skeleton.right, targets.rightWrist, targets.rightQuat, pole, 1, 0);
            } else parkour.placeFreeArms(skeleton, targets, 1);
            parkour.keepHands(skeleton, armed ? gun : null, null);
            [skeleton.left, skeleton.right].forEach((chain, i) => {
              spot.setFromMatrixPosition(chain.hand.matrixWorld);
              // On the edge a hand goes by as fast as he runs: seen from him or in the world, whichever is less.
              const seen = other.copy(spot).sub(view).distanceTo(new THREE.Vector3().copy(last[i]).sub(feet));
              const step = Math.min(seen, spot.distanceTo(last[i]));
              if (frames > 0 && parkour.active) {
                assert.ok(step < 0.15, `${id}, ${first ? "away" : "drawn"} at frame ${swapAt}: ${i ? "right" : "left"} hand ${step} m in one frame (${parkour.hand.phase})`);
              }
              last[i].copy(spot);
            });
            feet.set(view.x, view.y, view.z);
            frames += 1;
          });
          assert.ok(moved > 12, id);
        }
      }
    }
  });

  test("a hand that goes from the gun to hanging turns on the whole way, not at its end", () => {
    const { skeleton, pose } = createArms();
    const parkour = new Parkour();
    const sim = new MovementSim(LAB_WORLD);
    sim.reset(0, 0, 0, 0);
    const view = sim.advance(1000, 0);
    const gun = {};
    const last = new THREE.Quaternion();
    const turn = new THREE.Quaternion();
    const hanging = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.6);
    let most = 0;
    for (let frame = 0; frame < 24; frame += 1) {
      const armed = frame < 4;
      parkour.step(view, new THREE.Vector3(), 0, 0, 0, false, 1 / 60);
      pose({ x: 0, y: 0, z: 0 }, 0);
      const goal = armed ? new THREE.Vector3(0.1, 1.2, -0.35) : new THREE.Vector3(0.2, 0.95, 0);
      solveArmIK(skeleton.right, goal, armed ? new THREE.Quaternion() : hanging, new THREE.Vector3(0, -1, 0), 1, 0);
      parkour.keepHands(skeleton, armed ? gun : null, null);
      turn.setFromRotationMatrix(skeleton.right.hand.matrixWorld);
      if (frame > 0) most = Math.max(most, turn.angleTo(last));
      last.copy(turn);
    }
    assert.ok(last.angleTo(hanging) < 0.01);
    assert.ok(most < 0.5, `${most} rad in one frame`);
  });

  test("a hand that lets go of a gun beside the shoulder goes round the joint, not through it", () => {
    const { skeleton, pose } = createArms();
    const parkour = new Parkour();
    const sim = new MovementSim(LAB_WORLD);
    sim.reset(0, 0, 0, 0);
    const view = sim.advance(1000, 0);
    const gun = {};
    const spot = new THREE.Vector3();
    const goal = new THREE.Vector3();
    const shoulder = new THREE.Vector3();
    let near = Infinity;
    for (let frame = 0; frame < 24; frame += 1) {
      const armed = frame < 4;
      parkour.step(view, new THREE.Vector3(), 0, 0, 0, false, 1 / 60);
      pose({ x: 0, y: 0, z: 0 }, 0);
      shoulder.setFromMatrixPosition(skeleton.right.upper.matrixWorld);
      goal.copy(shoulder).add(armed ? new THREE.Vector3(-0.17, -0.03, -0.05) : new THREE.Vector3(0.24, 0.04, 0.05));
      solveArmIK(skeleton.right, goal, new THREE.Quaternion(), new THREE.Vector3(0, -1, 0), 1, 0);
      parkour.keepHands(skeleton, armed ? gun : null, null);
      near = Math.min(near, spot.setFromMatrixPosition(skeleton.right.hand.matrixWorld).distanceTo(shoulder));
      assert.equal(parkour.emptied, 0, "on the ground a camera that comes in sees the hands");
    }
    assert.ok(near > 0.12, `${near} m from the joint`);
    assert.ok(spot.distanceTo(goal) < 5e-3);
  });

  test("hands that let go of a gun standing up at a wall stay out of the view of a camera that comes in, at once", () => {
    const { skeleton, pose } = createArms();
    const parkour = new Parkour();
    const sim = new MovementSim(LAB_WORLD);
    sim.reset(0, 0, 0, 0);
    const still = sim.advance(1000, 0);
    const climbs = { ...still, wall: { ...still.wall, climbing: true } };
    const gun = {};
    for (let frame = 0; frame < 50; frame += 1) {
      const armed = frame < 24;
      parkour.step(climbs, new THREE.Vector3(), 0, 0, 0, false, 1 / 60);
      pose({ x: 0, y: 0, z: 0 }, 0);
      solveArmIK(skeleton.right, new THREE.Vector3(0.2, armed ? 1.5 : 0.95, -0.2), new THREE.Quaternion(), new THREE.Vector3(0, -1, 0), 1, 0);
      parkour.keepHands(skeleton, armed ? gun : null, null);
      const { emptied } = parkour;
      if (armed || frame > 41) assert.equal(emptied, 0, `frame ${frame}`);
      else if (frame < 31) assert.ok(emptied > 0.99, `frame ${frame}: ${emptied}`);
    }
  });

  test("V in the middle of an empty hand's way to the gun does not throw the hand", () => {
    const spot = new THREE.Vector3();
    for (const own of [true, false]) {
      for (const flipAt of [1, 3, 6]) {
        const { skeleton, pose } = createArms();
        const parkour = new Parkour();
        const sim = new MovementSim(LAB_WORLD);
        sim.reset(0, 0, 0, 0);
        const view = sim.advance(1000, 0);
        const last = new THREE.Vector3();
        const eye = new THREE.Vector3();
        for (let frame = 0; frame < 24; frame += 1) {
          const armed = frame >= 4;
          parkour.step(view, new THREE.Vector3(), 0, 0, 0, false, 1 / 60);
          pose({ x: 0, y: 0, z: 0 }, 0);
          // Hanging beside him, then in front of the chest; the eye bobs a little.
          const goal = armed ? new THREE.Vector3(0.12, 1.15, -0.15) : new THREE.Vector3(0.2, 0.95, 0);
          solveArmIK(skeleton.right, goal, new THREE.Quaternion(), new THREE.Vector3(0, -1, 0), 1, 0);
          const firstPerson = frame >= 4 + flipAt ? own : !own;
          parkour.keepHands(skeleton, armed ? eye : null, firstPerson ? eye.set(0, 1.62, 0.1) : null);
          spot.setFromMatrixPosition(skeleton.right.hand.matrixWorld);
          if (frame > 0) assert.ok(spot.distanceTo(last) < 0.13, `V after ${flipAt} frames: ${spot.distanceTo(last)} m in frame ${frame}`);
          last.copy(spot);
        }
        assert.ok(spot.distanceTo(new THREE.Vector3(0.12, 1.15, -0.15)) < 0.01);
      }
    }
  });

  test("a throw off a ledge shows as one soft push in the body, a plain way over does not", () => {
    for (const hz of RATES) {
      let most = 0;
      let last = 0;
      let pushes = 0;
      let throws = 0;
      let since = 0;
      play("L1", hz, (view, { cue }) => {
        if (view.thrownS < since) throws += 1;
        since = view.thrownS;
        assert.ok(Math.abs(cue.thrown - last) < 0.5 * (60 / hz) + 0.1, `${cue.thrown - last} in one frame at ${hz} fps`);
        if (last < 0.3 && cue.thrown >= 0.3) pushes += 1;
        last = cue.thrown;
        most = Math.max(most, last);
      });
      assert.equal(throws, 1);
      assert.equal(pushes, 1);
      assert.ok(most > 0.6 && last < 0.01, `${most} ${last}`);
    }
    play("O4s", 60, (_, { cue }) => assert.equal(cue.thrown, 0));
  });

  test("low blocks are stepped over without a hand", () => {
    for (const id of ["O1", "O2"]) play(id, 60, (_, { hand }) => assert.equal(hand.phase, "none", id));
  });

  test("the kicked place is on the wall that was touched", () => {
    let kicks = 0;
    let wall = null;
    play("W2", 200, ({ wall: seen, kick }) => {
      if (seen.touching || seen.comingS >= 0) wall = { x: seen.x, z: seen.z };
      if (kick.ageS > 0.02) return;
      kicks += 1;
      assert.ok(Math.hypot(kick.x - wall.x, kick.z - wall.z) < 0.1);
    });
    assert.ok(kicks > 0);
  });

  test("a foot swung out far behind him takes longer to the wall, a near one goes as before", () => {
    /** The share of the foot's hold on the wall, from the first frame it has one. */
    const goes = (feet) => {
      const shares = [];
      const parkour = new Parkour();
      const sim = new MovementSim(LAB_WORLD);
      const { start, drive, maxS } = getLabStation("W1").tries[0];
      sim.reset(start.x, start.y, start.z, 0);
      sim.autopilot = new LabPilot(drive, maxS).fill;
      let now = 1000;
      sim.advance(now, 0);
      for (let i = 0; i < maxS * 60 && shares.length < 6; i += 1) {
        now += 1000 / 60;
        const view = sim.advance(now, 0);
        parkour.step(view, new THREE.Vector3(view.x, view.y, view.z), 0, 0, 0, false, 1 / 60, feet);
        if (parkour.cue.wallFoot > 0) shares.push(parkour.cue.wallFoot);
      }
      return shares;
    };
    const foot = (z) => ({ x: 0, y: 0.3, z });
    const plain = goes(null);
    assert.equal(plain.length, 6);
    assert.deepEqual(goes([foot(0.2), foot(0.2)]), plain);
    const far = goes([foot(-1), foot(-1)]);
    far.forEach((share, i) => assert.ok(share < plain[i], `frame ${i}`));
    const fastest = (shares) => Math.max(...shares.map((share, i) => share - (shares[i - 1] ?? 0)));
    assert.ok(fastest(far) < 0.8 * fastest(plain), `${fastest(far)} and ${fastest(plain)}`);
  });

  test("between two walls of a corner the foot lets go of one before it goes to the other", () => {
    let changes = 0;
    for (const x of [0.6, 1.2]) for (const first of [0.17, 0.2, 0.3]) for (const every of [0.18, 0.26, 0.4]) for (const a of [false, true]) {
      // A wall on the left (x = 0) and one ahead (z = 0), both 4 m high.
      const sim = new MovementSim(CORNER);
      sim.reset(x, 0, 4, 0);
      sim.autopilot = new LabPilot((_, t) => ({ w: true, shift: true, a, yaw: 5, jump: t > first && (t - first) % every < 0.05 }), 2).fill;
      const parkour = new Parkour();
      const at = new THREE.Vector3();
      let now = 1000;
      let last = null;
      sim.advance(now, 0);
      for (let i = 0; i < 120; i += 1) {
        now += 1000 / 60;
        const view = sim.advance(now, 0);
        at.set(view.x, view.y, view.z);
        const off = Math.hypot(view.wall.x - at.x, view.wall.z - at.z);
        assert.ok(!view.wall.touching || off < 0.5, `the wall is touched ${off.toFixed(2)} m away`);
        parkour.step(view, at, 0, 0, 0, false, 1 / 60);
        const { cue } = parkour;
        const foot = { x: at.x - cue.footX, z: at.z - cue.footZ, y: at.y + cue.footY, yaw: cue.wallYaw, share: cue.wallFoot };
        if (last && Math.abs(foot.yaw - last.yaw) > 1) changes += 1;
        if (last && Math.min(last.share, foot.share) > 0.1) {
          const step = foot.share * Math.hypot(foot.x - last.x, foot.y - last.y, foot.z - last.z);
          assert.ok(step < 0.25, `${(step * 100).toFixed(0)} cm in one frame, x ${x}, first ${first}, every ${every}, a ${a}, frame ${i}`);
          assert.ok(Math.abs(foot.yaw - last.yaw) < 0.5, `the foot changes the wall at a share of ${last.share}`);
        }
        last = foot;
      }
    }
    assert.ok(changes > 0, "nobody went from one wall to the other");
  });

  test("from outside, a gun carried up a ledge takes the wrist round the shoulder, not through it", () => {
    const { skeleton, pose } = createArms();
    const at = new THREE.Vector3();
    pose(at, 0);
    const shoulder = new THREE.Vector3().setFromMatrixPosition(skeleton.right.upper.matrixWorld);
    const parkour = new Parkour();
    const gun = new THREE.Group();
    const wrist = new THREE.Vector3();
    parkour.step(new MovementSim(LAB_WORLD).advance(0, 0), at, 0, 0, 0, false, 1 / 60);
    const run = (each) => {
      for (let i = 0; i <= 40; i += 1) {
        // From in front of the shoulder, past it at 1 cm, to under and behind it; the gun is held at the wrist.
        gun.position.copy(shoulder).add(wrist.set(0.01, 0.05 - 0.004 * i, -0.09 + 0.0045 * i));
        wrist.copy(gun.position);
        each(parkour.clearShoulder(gun, skeleton.right, wrist), i);
      }
    };
    parkour.cue.gunUp = parkour.cue.tuck = parkour.cue.climb = 0;
    run((moved) => assert.equal(moved, false, "outside of a move the gun stays where it is"));
    parkour.cue.tuck = 1;
    let last = null;
    run(() => {
      const from = gun.position.clone().sub(shoulder);
      assert.ok(from.length() > 0.09, `${from.length()} m from the joint`);
      if (last) assert.ok(from.distanceTo(last) < 0.02 && from.angleTo(last) < 0.2);
      last = from;
    });
  });
});
