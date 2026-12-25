import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { ViewChange } = await loadModule("/src/game/scene/runtime/view-change.ts");
const { createArmChain, forearmTurn, solveArmIK, turnForearm } = await loadModule("/src/game/scene/runtime/arm-ik.ts");

const GUN = {};
/** Where the two views hold a gun, from the player's place and the way he looks. */
const HELD = {
  outside: { position: new THREE.Vector3(0.2, 1.2, -0.3), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(1, 0.2, 0)) },
  own: { position: new THREE.Vector3(0.15, 1.45, -0.55), quaternion: new THREE.Quaternion() },
};

/** Plays a player who runs and turns; `view(ms)` says whether the view is first person. */
function play(hz, ms, view, { aim = () => 0, gunAt = () => GUN, steady = false } = {}) {
  const change = new ViewChange();
  const group = new THREE.Object3D();
  const player = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const rows = [];
  for (let i = 0; i <= (ms * hz) / 1000; i += 1) {
    const at = (i * 1000) / hz;
    const yaw = steady ? 0 : at * 0.002;
    player.set(steady ? 0 : at * 0.008, 0, steady ? 0 : -at * 0.004);
    const held = view(at) ? HELD.own : HELD.outside;
    turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    group.position.copy(held.position).applyQuaternion(turn).add(player);
    group.quaternion.copy(turn).multiply(held.quaternion);
    const wanted = { position: group.position.clone(), quaternion: group.quaternion.clone() };
    const moved = change.step(group, gunAt(at), view(at), player, yaw, aim(at), 1 / hz);
    turn.invert();
    rows.push({
      at, moved, off: group.position.distanceTo(wanted.position), turned: group.quaternion.angleTo(wanted.quaternion),
      place: group.position.clone().sub(player).applyQuaternion(turn), quat: turn.clone().multiply(group.quaternion),
    });
  }
  return rows;
}

const fastest = (rows, hz) => Math.max(...rows.slice(1).map((row, i) => row.place.distanceTo(rows[i].place) * hz));

describe("V with a gun in the hands", () => {
  test("the gun goes from one place to the other without a jump, while he runs and turns", () => {
    for (const hz of [30, 60, 144, 200]) {
      for (const own of [true, false]) {
        const rows = play(hz, 1000, (at) => (at >= 200) === own);
        assert.ok(fastest(rows, hz) < 2.6, `${hz}: ${fastest(rows, hz)} m/s`);
        const first = rows.find((row) => row.at >= 200);
        assert.ok(first.off > 0.2, `${hz}: starts ${first.off} m from its new place`);
        const last = rows[rows.length - 1];
        assert.ok(!last.moved && last.off < 1e-9 && last.turned < 1e-6);
        const there = rows.find((row) => row.at > 210 && !row.moved);
        assert.ok(there.at < 560, `${hz}: there after ${there.at - 200} ms`);
      }
    }
  });

  test("V again on the way goes on from where the gun is", () => {
    const rows = play(60, 1200, (at) => at >= 200 && at < 300);
    assert.ok(fastest(rows, 60) < 2.6, `${fastest(rows, 60)} m/s`);
    assert.ok(rows[rows.length - 1].off < 1e-9);
  });

  test("a gun that nobody looks at in another way stays exactly where it is held", () => {
    for (const row of play(60, 500, () => true)) assert.ok(!row.moved && row.off === 0 && row.turned < 1e-6);
  });

  test("with the sight up the gun is where the sight needs it", () => {
    const rows = play(60, 600, (at) => at >= 200, { aim: (at) => Math.min(1, Math.max(0, (at - 100) / 150)) });
    assert.ok(fastest(rows, 60) < 8);
    for (const row of rows) if (row.at >= 251) assert.ok(row.off < 1e-9, `${row.at}: ${row.off}`);
  });

  test("another gun starts from its own place", () => {
    const other = {};
    const rows = play(60, 500, (at) => at >= 200, { gunAt: (at) => (at < 250 ? GUN : other) });
    for (const row of rows) if (row.at >= 251) assert.ok(!row.moved && row.off < 1e-9);
  });
});

/** An arm as the solver wants it: shoulder, elbow and wrist, with a palm. */
function createSkeleton() {
  const model = new THREE.Group();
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
  const bind = new Map(bones.map((bone) => [bone, bone.matrixWorld.clone()]));
  return { left: createArmChain(model, "Left", bind), right: createArmChain(model, "Right", bind) };
}

describe("the elbows after V", () => {
  test("they go round no faster than an arm turns, and the hands stay where they are", () => {
    for (const hz of [60, 144]) {
      const skeleton = createSkeleton();
      const change = new ViewChange();
      const group = new THREE.Object3D();
      const player = new THREE.Vector3();
      const elbow = new THREE.Vector3();
      const hand = new THREE.Vector3();
      const was = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const goals = { left: new THREE.Vector3(0.25, 1.3, 0.25), right: new THREE.Vector3(-0.25, 1.3, 0.25) };
      let most = 0;
      for (let i = 0; i < hz; i += 1) {
        const own = i / hz > 0.2;
        group.position.set(0, 1.3, own ? 0.3 : 0.25);
        change.step(group, GUN, own, player, 0, 0, 1 / hz);
        const pole = new THREE.Vector3(0, own ? 0.9 : -1, 0.2);
        for (const side of ["left", "right"]) solveArmIK(skeleton[side], goals[side], quat, pole, 1);
        change.keepElbows(skeleton, 0, 1 / hz);
        for (const side of ["left", "right"]) {
          hand.setFromMatrixPosition(skeleton[side].hand.matrixWorld);
          assert.ok(hand.distanceTo(goals[side]) < 2e-3, `${hz}: ${side} hand ${hand.distanceTo(goals[side])} m off`);
        }
        elbow.setFromMatrixPosition(skeleton.right.fore.matrixWorld);
        if (i > 0) most = Math.max(most, elbow.distanceTo(was) * hz);
        was.copy(elbow);
      }
      assert.ok(most < 3.2, `${hz}: the elbow at ${most} m/s`);
      assert.ok(was.y > 1.4, `and it gets there: ${was.toArray()}`);
    }
  });
});

describe("an elbow after V", () => {
  test("is not let go because the wanted place sweeps past it once", () => {
    const skeleton = createSkeleton();
    const change = new ViewChange();
    const group = new THREE.Object3D();
    const player = new THREE.Vector3();
    const goal = new THREE.Vector3(-0.25, 1.3, 0.25);
    const quat = new THREE.Quaternion();
    const elbow = new THREE.Vector3();
    const was = new THREE.Vector3();
    let most = 0;
    for (let i = 0; i < 60; i += 1) {
      // At rest until the change is over and just past it, then the wanted elbow is on the other side at once.
      const pole = new THREE.Vector3(0, i < 28 ? -1 : 1, 0.2);
      solveArmIK(skeleton.right, goal, quat, pole, 1);
      change.step(group, GUN, i >= 10, player, 0, 0, 1 / 60);
      change.keepElbows(skeleton, 0, 1 / 60);
      elbow.setFromMatrixPosition(skeleton.right.fore.matrixWorld);
      if (i > 0) most = Math.max(most, elbow.distanceTo(was) * 60);
      was.copy(elbow);
    }
    assert.ok(most < 3.2, `the elbow at ${most} m/s`);
  });
});

describe("the elbows of a gun put away soon after V", () => {
  test("they go on to where the empty arms hang no faster than an arm turns, and are then let go", () => {
    const skeleton = createSkeleton();
    const change = new ViewChange();
    const group = new THREE.Object3D();
    const player = new THREE.Vector3();
    const elbow = new THREE.Vector3();
    const was = new THREE.Vector3();
    const goal = new THREE.Vector3(-0.25, 1.3, 0.25);
    const quat = new THREE.Quaternion();
    let most = 0;
    for (let i = 0; i < 90; i += 1) {
      const armed = i < 24;
      const pole = new THREE.Vector3(0, armed ? 0.9 : -1, 0.2);
      solveArmIK(skeleton.right, goal, quat, pole, 1);
      const wanted = new THREE.Vector3().setFromMatrixPosition(skeleton.right.fore.matrixWorld);
      if (armed) {
        change.step(group, GUN, i >= 18, player, 0, 0, 1 / 60);
        change.keepElbows(skeleton, 0, 1 / 60);
      } else {
        change.putAway(null, 1 / 60);
        change.keepElbows(skeleton, 0, 1 / 60);
      }
      elbow.setFromMatrixPosition(skeleton.right.fore.matrixWorld);
      if (i > 0) most = Math.max(most, elbow.distanceTo(was) * 60);
      was.copy(elbow);
      if (i > 70) assert.ok(elbow.distanceTo(wanted) < 1e-6, "still held at the end");
    }
    assert.ok(most < 3.2, `the elbow at ${most} m/s`);
  });
});

describe("the arms when a gun is put away or drawn, without V", () => {
  const goal = new THREE.Vector3(-0.25, 1.3, 0.25);
  const quat = new THREE.Quaternion();

  /** The gun's hold and the empty arm have the elbow on opposite sides and the forearm rolled by `roll` against each other. */
  function swap(hz, roll, away, switching = () => false) {
    const skeleton = createSkeleton();
    const { right } = skeleton;
    const change = new ViewChange();
    const group = new THREE.Object3D();
    const player = new THREE.Vector3();
    const was = new THREE.Quaternion();
    const fore = new THREE.Quaternion();
    const wanted = new THREE.Quaternion();
    const hand = new THREE.Vector3();
    let most = 0;
    let bare = 0;
    for (let i = 0; i < hz * 1.2; i += 1) {
      const armed = i / hz < 0.3 === away;
      solveArmIK(right, goal, quat, new THREE.Vector3(0, armed ? 0.9 : -1, 0.2), 1);
      if (!armed) turnForearm(right, roll);
      right.fore.getWorldQuaternion(wanted);
      if (i > 0) bare = Math.max(bare, wanted.angleTo(was));
      if (armed) change.step(group, GUN, true, player, 0, 0, 1 / hz);
      else change.putAway(null, 1 / hz);
      change.keepElbows(skeleton, 0, 1 / hz, switching(i / hz));
      right.fore.getWorldQuaternion(fore);
      if (i > 0) most = Math.max(most, fore.angleTo(was));
      was.copy(fore);
      assert.ok(hand.setFromMatrixPosition(right.hand.matrixWorld).distanceTo(goal) < 2e-3, "the hand stays where it is");
      assert.ok(right.hand.getWorldQuaternion(fore).angleTo(quat) < 1e-3, "and as it is");
    }
    return { most: most * hz, bare, off: was.angleTo(wanted) };
  }

  test("elbow and forearm go over to the new hold no faster than an arm turns, and get there", () => {
    for (const hz of [60, 144]) {
      for (const away of [true, false]) {
        for (const roll of [0, 1.2, 3.1, -3.1]) {
          const { most, bare, off } = swap(hz, roll, away);
          assert.ok(bare > 1, "without it the forearm is thrown round");
          assert.ok(most < 24, `${hz}, ${away ? "away" : "drawn"}, ${roll}: ${most} rad/s`);
          assert.ok(off < 1e-3, `${hz}, ${away ? "away" : "drawn"}, ${roll}: ${off} rad off at the end`);
        }
      }
    }
  });

  test("a forearm that has stood quite still sets off at once, however far it has to turn", () => {
    for (const roll of [2.6, 3.1, -2.6]) {
      const skeleton = createSkeleton();
      const { right } = skeleton;
      const change = new ViewChange();
      const group = new THREE.Object3D();
      const fore = new THREE.Quaternion();
      const was = new THREE.Quaternion();
      for (let i = 0; i < 40; i += 1) {
        solveArmIK(right, goal, quat, new THREE.Vector3(0, -1, 0.2), 1);
        if (i >= 10) turnForearm(right, roll);
        change.step(group, GUN, true, new THREE.Vector3(), 0, 0, 1 / 60);
        change.keepElbows(skeleton, 0, 1 / 60, true);
        right.fore.getWorldQuaternion(fore);
        const turned = fore.angleTo(was);
        if (i === 10) assert.ok(Math.abs(turned - 10 / 60) < 1e-3, `${roll}: ${turned} rad in the first frame`);
        was.copy(fore);
      }
    }
  });

  test("while a gun is on its way they follow too, and an arm that stays is left exactly alone", () => {
    const skeleton = createSkeleton();
    const { right } = skeleton;
    const change = new ViewChange();
    const group = new THREE.Object3D();
    const player = new THREE.Vector3();
    const fore = new THREE.Quaternion();
    for (let i = 0; i < 30; i += 1) {
      solveArmIK(right, goal, quat, new THREE.Vector3(0, -1, 0.2), 1);
      right.fore.getWorldQuaternion(fore);
      change.step(group, GUN, true, player, 0, 0, 1 / 60);
      change.keepElbows(skeleton, 0, 1 / 60, true);
      assert.ok(right.fore.getWorldQuaternion(new THREE.Quaternion()).equals(fore));
    }
    const elbow = new THREE.Vector3().setFromMatrixPosition(right.fore.matrixWorld);
    solveArmIK(right, goal, quat, new THREE.Vector3(0, 1, 0.2), 1);
    change.step(group, GUN, true, player, 0, 0, 1 / 60);
    change.keepElbows(skeleton, 0, 1 / 60, true);
    assert.ok(new THREE.Vector3().setFromMatrixPosition(right.fore.matrixWorld).distanceTo(elbow) < 0.05);
  });

  test("the forearm's roll is measured as it is turned", () => {
    const { right } = createSkeleton();
    solveArmIK(right, goal, quat, new THREE.Vector3(0, -1, 0.2), 1);
    const before = forearmTurn(right);
    turnForearm(right, 0.7);
    assert.ok(Math.abs(forearmTurn(right) - before - 0.7) < 1e-6);
  });
});

describe("V with the wrist beside the shoulder", () => {
  /** The gun goes from one place beside or behind the right shoulder to the own view's hold ahead of it, or back. */
  function change(hz, beside, own, { arm = true } = {}) {
    const skeleton = createSkeleton();
    const view = new ViewChange();
    const group = new THREE.Object3D();
    const player = new THREE.Vector3();
    const shoulder = new THREE.Vector3().setFromMatrixPosition(skeleton.right.upper.matrixWorld);
    const ahead = shoulder.clone().add(new THREE.Vector3(0, -0.3, 0.3));
    const elbow = new THREE.Vector3();
    const was = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const pole = new THREE.Vector3(-0.3, -1, 0);
    let nearest = Infinity;
    let fastest = 0;
    let handOff = 0;
    for (let i = 0; i < hz * 0.8; i += 1) {
      const first = i / hz > 0.2 === own;
      group.position.copy(first ? ahead : shoulder).add(first ? player : beside);
      const wanted = group.position.clone();
      const moved = view.step(group, GUN, first, player, 0, 0, 1 / hz, arm ? skeleton.right : null, arm ? wanted : null);
      if (!moved) assert.ok(group.position.distanceTo(wanted) < 1e-9);
      solveArmIK(skeleton.right, group.position, quat, pole, 1);
      view.keepElbows(skeleton, 0, 1 / hz);
      handOff = Math.max(handOff, was.setFromMatrixPosition(skeleton.right.hand.matrixWorld).distanceTo(group.position));
      nearest = Math.min(nearest, group.position.distanceTo(shoulder));
      const last = elbow.clone();
      elbow.setFromMatrixPosition(skeleton.right.fore.matrixWorld);
      if (i > 0) fastest = Math.max(fastest, elbow.distanceTo(last) * hz);
    }
    return { nearest, fastest, handOff, end: group.position.clone(), wanted: own ? ahead : shoulder.clone().add(beside) };
  }

  test("the hand goes round the shoulder and not through it, and the elbow follows", () => {
    const beside = new THREE.Vector3(-0.02, 0.045, -0.05);
    for (const hz of [60, 144]) {
      for (const own of [true, false]) {
        const straight = change(hz, beside, own, { arm: false });
        const round = change(hz, beside, own);
        assert.ok(straight.nearest < 0.03, "the straight way leads through the joint");
        assert.ok(round.nearest > 0.065, `${hz}: ${round.nearest} m from the shoulder`);
        assert.ok(straight.fastest > 2 * round.fastest, `${hz}: elbow ${straight.fastest} and ${round.fastest} m/s`);
        assert.ok(round.fastest < 3.2, `${hz}: elbow ${round.fastest} m/s`);
        assert.ok(round.handOff < 3e-3, `${hz}: the hand is ${round.handOff} m off the gun`);
        assert.ok(round.end.distanceTo(round.wanted) < 1e-9);
      }
    }
  });

  test("it stays on its side when the new place moves past the point opposite the old one", () => {
    for (const side of [-1, 1]) {
      const skeleton = createSkeleton();
      const view = new ViewChange();
      const group = new THREE.Object3D();
      const player = new THREE.Vector3();
      const shoulder = new THREE.Vector3().setFromMatrixPosition(skeleton.right.upper.matrixWorld);
      const was = new THREE.Vector3();
      let most = 0;
      for (let i = 0; i < 40; i += 1) {
        const first = i < 10;
        const past = side * THREE.MathUtils.clamp((i - 14) / 60, -0.06, 0.06);
        group.position.copy(shoulder).add(first ? new THREE.Vector3(0, 0, 0.25) : new THREE.Vector3(past, 0, -0.2));
        view.step(group, GUN, first, player, 0, 0, 1 / 60, skeleton.right, group.position.clone());
        if (i > 0) most = Math.max(most, group.position.distanceTo(was));
        was.copy(group.position);
      }
      assert.ok(most < 0.1, `${most} m in one frame`);
    }
  });

  test("a way that keeps clear of the shoulder stays as straight as it was", () => {
    const beside = new THREE.Vector3(-0.05, -0.32, 0.12);
    for (const own of [true, false]) {
      const straight = change(60, beside, own, { arm: false });
      const round = change(60, beside, own);
      assert.equal(round.nearest, straight.nearest);
      assert.equal(round.fastest, straight.fastest);
    }
  });
});

describe("the chest's turn after the arms, over V", () => {
  const UP = new THREE.Vector3(0, 1, 0);
  /** In first person the chest is turned by `turn` for the arms, from outside it is not; returns its turn off the body's pose. */
  function play(hz, view, { turn = 0.6, sway = 0 } = {}) {
    const change = new ViewChange();
    const group = new THREE.Object3D();
    const chest = new THREE.Object3D();
    const pose = new THREE.Quaternion();
    const rows = [];
    for (let i = 0; i <= hz; i += 1) {
      const at = i / hz;
      chest.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), sway * at);
      pose.copy(chest.quaternion);
      change.readChest(chest);
      change.step(group, GUN, view(at), new THREE.Vector3(), 0, 0, 1 / hz);
      if (view(at)) chest.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(UP, turn));
      change.keepChest(chest);
      rows.push({ at, turned: pose.angleTo(chest.quaternion), off: view(at) ? turn : 0 });
    }
    return rows;
  }

  test("it goes out and comes in over some frames, and then it is exactly the view's own", () => {
    for (const hz of [60, 144]) {
      for (const own of [true, false]) {
        const rows = play(hz, (at) => at >= 0.3 === own, { sway: 0.8 });
        const most = Math.max(...rows.slice(1).map((row, i) => Math.abs(row.turned - rows[i].turned))) * hz;
        assert.ok(most < 4, `${hz}: ${most} rad/s`);
        const early = rows.find((row) => row.at > 0.32);
        assert.ok(Math.abs(early.turned - early.off) > 0.4, "it goes on from the last view's turn");
        for (const row of rows) if (row.at < 0.3 || row.at > 0.6) assert.ok(Math.abs(row.turned - row.off) < 1e-6);
      }
    }
  });

  test("V again on the way goes on from where the chest is", () => {
    const rows = play(60, (at) => at < 0.3 || at >= 0.4);
    const most = Math.max(...rows.slice(1).map((row, i) => Math.abs(row.turned - rows[i].turned)));
    assert.ok(most < 0.07, `${most} rad in one frame`);
  });

  test("a gun put away soon after V leaves it behind to go out, one put away later does not", () => {
    for (const goneAt of [0.35, 0.8]) {
      const change = new ViewChange();
      const chest = new THREE.Object3D();
      const group = new THREE.Object3D();
      const turned = [];
      for (let i = 0; i < 72; i += 1) {
        const at = i / 60;
        chest.quaternion.identity();
        if (at < goneAt) {
          change.readChest(chest);
          change.step(group, GUN, at < 0.3, new THREE.Vector3(), 0, 0, 1 / 60);
          if (at < 0.3) chest.quaternion.setFromAxisAngle(UP, 0.6);
          change.keepChest(chest);
        } else change.putAway(chest, 1 / 60);
        turned.push(2 * Math.acos(Math.min(1, chest.quaternion.w)));
      }
      const most = Math.max(...turned.slice(1).map((turn, i) => Math.abs(turn - turned[i])));
      assert.ok(most < 0.07, `${most} rad in one frame`);
      assert.equal(turned.at(-1), 0);
    }
  });

  test("with no gun in the hands nothing is left of it", () => {
    const change = new ViewChange();
    const chest = new THREE.Object3D();
    const group = new THREE.Object3D();
    const step = (own) => {
      chest.quaternion.identity();
      change.readChest(chest);
      change.step(group, GUN, own, new THREE.Vector3(), 0, 0, 1 / 60);
      if (own) chest.quaternion.setFromAxisAngle(UP, 0.5);
      change.keepChest(chest);
    };
    step(true);
    change.forget();
    step(false);
    assert.ok(chest.quaternion.angleTo(new THREE.Quaternion()) < 1e-6);
  });
});
