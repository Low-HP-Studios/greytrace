import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const side = await loadModule("/src/game/scene/runtime/gun-side.ts");
const { PlayerMotion } = await loadModule("/src/game/scene/runtime/player-motion.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { parsePersistedSettings } = await loadModule("/src/game/settings/settings-storage.ts");

const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} and ${b}`);

/** The player's own picture: a group with a hand in it. */
function made(hand) {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  const held = new THREE.Mesh();
  group.add(held);
  scene.add(group);
  const mirror = new side.GunMirror(group);
  const isNew = mirror.take(hand, scene);
  return { scene, group, held, mirror, isNew };
}

function makeCamera() {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
  camera.position.set(3, 1.6, -4);
  camera.rotation.set(-0.3, 0.8, 0.1, "YXZ");
  camera.updateMatrixWorld(true);
  return camera;
}

describe("the gun in the left hand", () => {
  afterEach(() => {
    side.gunSide.value = 1;
  });

  test("a saved hand is kept, everybody else holds it in the right one", () => {
    const read = (settings) => parsePersistedSettings({ settings }).settings.gunHand;
    assert.equal(read({ gunHand: "left" }), "left");
    assert.equal(read({ gunHand: "both" }), "right");
    assert.equal(read({}), "right");
  });

  test("in the right hand nothing is touched", () => {
    const { mirror, group, scene, isNew } = made("right");
    assert.equal(isNew, false);
    mirror.on();
    assert.ok(group.matrix.equals(new THREE.Matrix4()));
    scene.onBeforeRender();
    assert.ok(group.matrix.equals(new THREE.Matrix4()));
    const camera = makeCamera();
    const was = camera.matrixWorld.clone();
    side.swapCamera(camera, new THREE.Vector3(1, 2, 3));
    assert.ok(camera.matrixWorld.equals(was));
    assert.equal(side.realCamera(camera), camera);
    const moves = new MovementSim({ boxes: [], surfaces: [], ramps: [] }).view;
    assert.equal(side.mirrorMoves(moves), moves);
    const volumes = [{ center: [1, 1, 1], size: [1, 1, 1] }];
    assert.equal(side.mirrorVolumes(volumes), volumes);
  });

  test("what the twin holds on the right of his view is drawn on the left of the real one, at the same height", () => {
    const { scene, held, mirror } = made("left");
    const camera = makeCamera();
    const eye = camera.position.clone();
    side.swapCamera(camera, eye);
    // To the right, down and ahead of the camera everything is worked out with.
    held.position.set(0.2, -0.15, -0.6).applyMatrix4(camera.matrixWorld);
    const muzzle = side.mirrorPoint(held.position.clone());
    const drawnBy = side.realCamera(camera).matrixWorld.clone();
    side.swapCamera(camera, eye);
    assert.ok(eye.distanceTo(camera.position) < 1e-12);
    camera.matrixWorld.elements.forEach((value, i) => near(drawnBy.elements[i], value, `camera ${i}`));
    mirror.on();
    scene.updateMatrixWorld();
    const drawn = new THREE.Vector3().setFromMatrixPosition(held.matrixWorld);
    assert.ok(drawn.distanceTo(muzzle) < 1e-12, "the muzzle of the shots is the one that is drawn");
    const seen = drawn.applyMatrix4(camera.matrixWorldInverse);
    near(seen.x, -0.2, "across");
    near(seen.y, -0.15, "up");
    near(seen.z, -0.6, "ahead");
    // (By this three turns the winding of the faces.)
    assert.ok(held.matrixWorld.determinant() < 0);
  });

  test("the sight stays on the middle of the picture", () => {
    const { scene, held, mirror } = made("left");
    const camera = makeCamera();
    const eye = camera.position.clone();
    side.swapCamera(camera, eye);
    held.position.set(0, 0, -0.3).applyMatrix4(camera.matrixWorld);
    side.swapCamera(camera, eye);
    mirror.on();
    scene.updateMatrixWorld();
    const at = new THREE.Vector3().setFromMatrixPosition(held.matrixWorld).project(camera);
    near(at.x, 0, "across");
    near(at.y, 0, "up");
  });

  test("a roll added while the hands are worked out is seen the other way round", () => {
    made("left");
    const camera = makeCamera();
    const other = camera.clone();
    other.rotateZ(-0.1);
    const eye = new THREE.Vector3();
    side.swapCamera(camera, eye);
    camera.rotateZ(0.1);
    side.swapCamera(camera, eye);
    near(camera.quaternion.angleTo(other.quaternion), 0, "roll");
  });

  test("his bones are turned round only while they are drawn, in a second picture of the frame too", () => {
    const { scene, held, mirror } = made("left");
    held.position.x = 1;
    const x = () => held.matrixWorld.elements[12];
    scene.updateMatrixWorld();
    assert.equal(x(), 1);
    mirror.on();
    for (let picture = 0; picture < 2; picture += 1) {
      scene.updateMatrixWorld();
      scene.onBeforeRender();
      assert.equal(x(), -1);
      scene.onAfterRender();
      assert.equal(x(), 1);
    }
    mirror.on();
    mirror.letGo();
    scene.updateMatrixWorld();
    assert.equal(x(), 1);
    scene.onBeforeRender();
    assert.equal(x(), 1);
  });

  test("edges, walls and blocks lie on the other side for him, and nothing real is changed", () => {
    side.gunSide.value = -1;
    const { view } = new MovementSim({ boxes: [], surfaces: [], ramps: [] });
    Object.assign(view, { x: 2, vx: 3, drawnVx: 4, yaw: 0.5, z: 7 });
    Object.assign(view.wall, { x: 1, nx: -1, edge: { left: 0.2, right: 0.9, depth: 0.4 } });
    Object.assign(view.over, { handX: 5, nx: 1, yaw: 0.25, edge: { left: 1, right: 2, depth: 3 } });
    const before = structuredClone(view);
    const moves = side.mirrorMoves(view);
    assert.deepEqual(view, before);
    assert.deepEqual([moves.x, moves.vx, moves.drawnVx, moves.yaw, moves.z], [-2, -3, -4, -0.5, 7]);
    assert.deepEqual([moves.wall.x, moves.wall.nx, moves.wall.edge], [-1, 1, { left: 0.9, right: 0.2, depth: 0.4 }]);
    assert.deepEqual([moves.over.handX, moves.over.nx, moves.over.yaw, moves.over.edge], [-5, -1, -0.25, { left: 2, right: 1, depth: 3 }]);
    // Again with the same object, and everything new in it.
    view.x = 3;
    assert.equal(side.mirrorMoves(view), moves);
    assert.equal(moves.x, -3);
    const volumes = [{ center: [1, 2, 3], size: [4, 5, 6] }];
    assert.deepEqual(side.mirrorVolumes(volumes), [{ center: [-1, 2, 3], size: [4, 5, 6] }]);
    assert.equal(side.mirrorVolumes(volumes), side.mirrorVolumes(volumes));
  });

  test("the twin leans and goes the other way, and his eye comes out where the real one is", () => {
    side.gunSide.value = -1;
    const motion = new PlayerMotion();
    const { frame } = motion;
    frame.position.set(3, 0, 5);
    frame.velocity.set(2, 1);
    frame.aimYaw = 0.4;
    motion.step(true, 1 / 60);
    assert.deepEqual(motion.twin.position.toArray(), [-3, 0, 5]);
    assert.deepEqual(motion.twin.velocity.toArray(), [-2, 1]);
    assert.equal(motion.twin.yaw, -0.4);
    assert.deepEqual(frame.position.toArray(), [3, 0, 5]);
  });
});
