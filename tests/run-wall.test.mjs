import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { RunWall } = await loadModule("/src/game/scene/runtime/run-wall.ts");

/** From the grip to the muzzle of a long gun, and how high he holds it (metres). */
const MUZZLE = new THREE.Vector3(0.8, 0.05, 0);
const UP = new THREE.Vector3(0, 1, 0);
const RAD = Math.PI / 180;
const box = (x, z, width, depth, height = 3) => ({ id: "wall", kind: "wall", center: [x, height / 2, z], size: [width, height, depth] });

/** Runs along -Z with the barrel swinging about 45 degrees to the left; how far the muzzle is over `x` = -0.35 at most. */
function run(volumes, { fps = 60, seconds = 1.5, from = 0, yaw = (t) => 45 + 8 * Math.sin(t * 9), way = [0, -8.6] } = {}) {
  const wall = new RunWall();
  const gun = new THREE.Object3D();
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector2(...way);
  const backs = [];
  let deepest = -Infinity;
  for (let i = 1; i <= seconds * fps; i += 1) {
    const t = i / fps;
    position.set(way[0] * t, 0, from + way[1] * t);
    gun.position.set(position.x + 0.1, 1.2, position.z - 0.15);
    const off = yaw(t);
    // Barrel +X: without a turn it points along -Z.
    gun.quaternion.setFromAxisAngle(UP, (90 + off) * RAD);
    const back = wall.step(gun, MUZZLE, off, position, velocity, volumes, 1 / fps);
    gun.quaternion.setFromAxisAngle(UP, (90 + off - back) * RAD);
    const muzzle = MUZZLE.clone().applyQuaternion(gun.quaternion).add(gun.position);
    if (t > 0.3) deepest = Math.max(deepest, -0.35 - muzzle.x);
    backs.push(back);
  }
  return { backs, deepest };
}

describe("The barrel beside a wall in a run", () => {
  const left = box(-0.6, 0, 0.5, 60);

  test("without a wall, or with one out of reach, on his right or under the muzzle, nothing changes", () => {
    for (const volumes of [[], [box(-1.6, 0, 0.5, 60)], [box(0.6, 0, 0.5, 60)], [box(-0.6, 0, 0.5, 60, 1)]]) {
      assert.ok(run(volumes).backs.every((back) => back === 0));
    }
  });

  test("along a wall on his left the muzzle stays out of it at every frame rate", () => {
    assert.ok(run([]).deepest > 0.15);
    for (const fps of [30, 60, 144, 240]) assert.ok(run([left], { fps }).deepest < 0.005, `${fps}`);
  });

  test("it is out of a wall that begins ahead before it gets there, and goes back softly after its end", () => {
    const { backs } = run([box(-0.6, -8, 0.5, 6)], { fps: 144, yaw: () => 45 });
    const reaches = Math.round((5 - 0.15 - 0.57) / 8.6 * 144);
    assert.ok(backs[reaches] > 14, `${backs[reaches]}`);
    assert.equal(backs[20], 0);
    assert.ok(backs.at(-1) < 0.01);
    for (let i = 1; i < backs.length; i += 1) assert.ok(Math.abs(backs[i] - backs[i - 1]) < 4, `${i}`);
  });

  test("a barrel that is back on the aim for a shot is never turned past it", () => {
    const { backs } = run([left], { yaw: (t) => (t < 0.8 ? 45 : 3) });
    assert.ok(backs.every((back, i) => back <= ((i + 1) / 60 < 0.8 ? 45 : 3)));
    assert.ok(run([left], { yaw: () => -5 }).backs.every((back) => back === 0));
  });

  test("a wall he runs into counts as little as none", () => {
    assert.ok(run([box(0, -9, 20, 0.5)], { seconds: 0.9 }).backs.every((back) => back === 0));
  });
});
