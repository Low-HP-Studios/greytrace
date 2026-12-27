import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const THREE = await import("three");
const { RibRoom } = await loadModule("/src/game/scene/runtime/rib-room.ts");

/** A trunk of 34 x 22 cm whose Spine2 stands in the origin. */
const HALF = 0.17;
const DEEP = 0.11;
function trunk() {
  const bone = new THREE.Bone();
  bone.name = "mixamorig:Spine2";
  bone.updateMatrixWorld(true);
  const points = [];
  for (let y = -0.32; y < 0.17; y += 0.04) for (let i = 0; i < 24; i += 1) points.push(Math.cos(i * Math.PI / 12) * HALF, y, Math.sin(i * Math.PI / 12) * DEEP);
  const count = points.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bone);
  mesh.bind(new THREE.Skeleton([bone]));
  return mesh;
}

/** The left arm, 25 + 25 cm, from the shoulder at 19, 20, -3 cm. */
const SHOULDER = new THREE.Vector3(0.19, 0.2, -0.03);
const arm = () => ({
  side: "Left", foreOffset: 0.25, handOffset: 0.25, palmD: new THREE.Vector3(0, 0, 1),
  upper: { matrixWorld: new THREE.Matrix4().setPosition(SHOULDER) },
});
const CHEST = new THREE.Matrix4();
const STILL = new THREE.Quaternion();

/** Where the elbow lands with this pole. */
function elbow(hand, pole) {
  const to = hand.clone().sub(SHOULDER);
  const along = to.length() / 2;
  to.normalize();
  const side = pole.clone().addScaledVector(to, -pole.dot(to)).normalize();
  return SHOULDER.clone().addScaledVector(to, along).addScaledVector(side, Math.sqrt(0.25 ** 2 - along ** 2));
}
const inside = (p) => Math.hypot(p.x / HALF, p.z / DEEP) < 1;
const DOWN = new THREE.Vector3(-0.2, -1, -0.3).normalize();

/** `seconds` of frames with the elbow pointing down; the pole at the end. */
function settle(room, hand, seconds = 1, hz = 60, each) {
  const pole = new THREE.Vector3();
  const palm = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), hand.clone().sub(elbow(hand, new THREE.Vector3(1, -1, 0))).normalize());
  for (let i = 0; i < seconds * hz; i += 1) {
    room.apply(arm(), hand, palm, CHEST, STILL, 1 / hz, pole.copy(DOWN));
    each?.(pole);
  }
  return pole;
}

describe("room for the elbows at the ribs", () => {
  // A hand at the far side of the chest: hanging down, the elbow would be inside.
  const hand = new THREE.Vector3(-0.06, 0.12, 0.2);

  test("an elbow inside the trunk comes out of it, to its own side", () => {
    assert.ok(inside(elbow(hand, DOWN)));
    const at = elbow(hand, settle(new RibRoom(trunk()), hand));
    assert.ok(!inside(at) && at.x > 0.1, at.toArray().map((x) => x.toFixed(3)).join());
  });

  test("an arm that is clear is left alone", () => {
    const out = new THREE.Vector3(0.45, 0.1, 0.25);
    const pole = settle(new RibRoom(trunk()), out);
    assert.ok(elbow(out, pole).distanceTo(elbow(out, DOWN)) < 0.02);
  });

  test("it goes there softly, and a still step moves nothing", () => {
    const room = new RibRoom(trunk());
    let last = elbow(hand, DOWN);
    let step = 0;
    const each = (pole) => {
      const at = elbow(hand, pole);
      const now = at.distanceTo(last);
      assert.ok(now < 0.03, `${now}`);
      // No jump off the mark in the first frame after V either.
      assert.ok(Math.abs(now - step) < 0.008, `${step} to ${now}`);
      step = now;
      last = at;
    };
    settle(room, hand, 1, 60, each);
    const there = last.clone();
    room.apply(arm(), hand, STILL, CHEST, STILL, 0, last.copy(DOWN));
    assert.ok(elbow(hand, last).distanceTo(there) < 1e-6);
    // His own eyes see the elbows where they hang: `reset` starts from there again.
    room.reset();
    last = elbow(hand, DOWN);
    step = 0;
    settle(room, hand, 1, 60, each);
    assert.ok(last.distanceTo(there) < 1e-3);
  });
});
