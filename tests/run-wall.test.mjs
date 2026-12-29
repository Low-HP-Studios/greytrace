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

/** As he does: about 45 degrees to the left, 8 more and 8 less with the steps. */
const swings = (t) => 45 + 8 * Math.sin(t * 9);

/**
 * Runs along -Z with the barrel to the left; how far the muzzle is over `x` = -0.35 at most.
 * `looks`: how far he looks to the left of his way (degrees); `backs`: how far the barrel is turned
 * back; `barrel`: how far it is off his view (both degrees).
 */
function run(volumes, { fps = 60, seconds = 1.5, from = 0, yaw = swings, way = [0, -8.6], looks = () => 0 } = {}) {
  const wall = new RunWall();
  const gun = new THREE.Object3D();
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector2(...way);
  const backs = [];
  const barrel = [];
  let deepest = -Infinity;
  for (let i = 1; i <= seconds * fps; i += 1) {
    const t = i / fps;
    position.set(way[0] * t, 0, from + way[1] * t);
    gun.position.set(position.x + 0.1, 1.2, position.z - 0.15);
    const off = yaw(t);
    const left = looks(t);
    // Barrel +X: without a turn it points along -Z.
    gun.quaternion.setFromAxisAngle(UP, (90 + left + off) * RAD);
    const back = wall.step(gun, MUZZLE, off, left * RAD, position, velocity, volumes, 1 / fps);
    gun.quaternion.setFromAxisAngle(UP, (90 + left + off - back) * RAD);
    const muzzle = MUZZLE.clone().applyQuaternion(gun.quaternion).add(gun.position);
    if (t > 0.3) deepest = Math.max(deepest, -0.35 - muzzle.x);
    backs.push(back);
    barrel.push(off - back);
  }
  return { backs, barrel, deepest };
}

/** The most a row of numbers changes from one frame to the next. */
const mostStep = (row) => row.reduce((most, value, i) => (i ? Math.max(most, Math.abs(value - row[i - 1])) : 0), 0);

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

  test("sliding along a wall he looks into, by any angle, the barrel moves no faster than with its steps", () => {
    for (const fps of [30, 60, 144]) {
      // The steps alone, and what the way back out of the wall may add to them (degrees a frame).
      const most = mostStep(run([], { fps }).barrel) * 1.7;
      for (let into = 0; into <= 70; into += 1) {
        const { barrel } = run([left], { fps, seconds: 3, looks: () => into });
        // Once the barrel has found its place beside the wall.
        const step = mostStep(barrel.slice(fps / 2));
        assert.ok(step <= most, `${into} degrees at ${fps}: ${step} of ${most}`);
      }
    }
  });

  test("up to 25 degrees into the wall it turns back all it takes, past 35 not at all, and between them evenly", () => {
    const mean = (into) => {
      const { backs } = run([left], { fps: 60, seconds: 3, looks: () => into });
      return backs.slice(60).reduce((sum, back) => sum + back, 0) / (backs.length - 60);
    };
    assert.ok(run([left], { looks: () => 20 }).deepest < 0.005);
    for (const into of [36, 45, 60, 70]) assert.ok(mean(into) < 0.01, `${into}`);
    for (let into = 0; into < 70; into += 1) assert.ok(Math.abs(mean(into + 1) - mean(into)) < 8, `${into}`);
  });

  test("turning his view into the wall and out again does not throw the barrel about", () => {
    // 90 degrees a second.
    const looks = (t) => Math.min(60, Math.max(0, 90 * (t - 0.6))) - Math.min(60, Math.max(0, 90 * (t - 1.8)));
    assert.ok(mostStep(run([left], { seconds: 3, looks }).barrel.slice(30)) < 5.8);
  });

  test("a wall that counts all at once, at a corner or by a flick of the view, turns the barrel at an even pace", () => {
    for (const fps of [30, 60, 144]) {
      const corner = run([box(-0.6, -8, 0.5, 6)], { fps, yaw: () => 45, looks: () => 22 });
      const flick = run([left], { fps, yaw: () => 45, looks: (t) => (t > 0.5 && t < 0.9 ? 20 : 50) });
      for (const { backs } of [corner, flick]) {
        assert.ok(Math.max(...backs) > 30);
        assert.ok(mostStep(backs) * fps < 165, `${mostStep(backs) * fps} degrees a second at ${fps}`);
      }
    }
  });

  test("a wall on his right that he looks into changes nothing", () => {
    for (const into of [10, 30, 45, 60]) assert.ok(run([box(0.6, 0, 0.5, 60)], { looks: () => -into }).backs.every((back) => back === 0));
  });

  test("a wall he runs into counts as little as none", () => {
    assert.ok(run([box(0, -9, 20, 0.5)], { seconds: 0.9 }).backs.every((back) => back === 0));
  });
});
