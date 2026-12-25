import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { tracers, spawnTracer, holdsMuzzle, followMuzzle } = await loadModule("/src/game/scene/runtime/shot-fx/tracers.ts");
const { updateViewModelScale } = await loadModule("/src/game/scene/runtime/view-model.ts");

const LEAD = new THREE.Vector3(0, 0, -0.09);
const camera = new THREE.PerspectiveCamera();
const muzzleAt = (ms) => new THREE.Vector3(0.2 + (ms % 1000) * 0.0056, 1.4, -0.8);

function fire(ms, more = {}) {
  return spawnTracer({
    id: "arc", from: muzzleAt(ms).add(LEAD), lead: LEAD, path: new THREE.Vector3(0, 1.6, 0), way: new THREE.Vector3(0, 0, -1),
    end: 80, clear: 80, speed: 600, firedAtMs: ms, ...more,
  });
}
const row = (place) => Array.from(tracers.ring.array.subarray(place, place + tracers.ring.stride));
const tail = (place) => new THREE.Vector3().fromArray(tracers.ring.array, place + 16);

describe("the tail of a bullet's trail", () => {
  test("goes with the muzzle while it hangs there, then is let go; line, front and end never change", () => {
    for (const hz of [30, 60, 144, 240]) {
      const shot = 10_000 + hz;
      const place = fire(shot);
      const first = row(place);
      let followed = 0;
      for (let ms = shot; ms < shot + 80; ms += 1000 / hz) {
        const muzzle = muzzleAt(ms);
        const holds = holdsMuzzle(ms);
        assert.equal(holds, ms - shot <= 34.5, `${hz} fps, ${ms - shot} ms`);
        if (holds) {
          followMuzzle(muzzle, camera, ms);
          assert.ok(tail(place).distanceTo(muzzle.add(LEAD)) < 1e-5, `${hz} fps, ${ms - shot} ms`);
          followed += 1;
        }
        assert.deepEqual(row(place).slice(0, 16), first.slice(0, 16));
      }
      assert.ok(followed >= 2, `${followed}`);
    }
  });

  test("a gun that stands still leaves the trail as it was fired", () => {
    const place = fire(20_000);
    const first = row(place);
    for (const ms of [20_000, 20_016, 20_033]) if (holdsMuzzle(ms)) followMuzzle(muzzleAt(20_000), camera, ms);
    row(place).forEach((value, i) => assert.ok(Math.abs(value - first[i]) < 1e-5));
    holdsMuzzle(20_100);
  });

  test("all pellets of a shot hang on it, and a trail without a gun on nothing", () => {
    const pellets = Array.from({ length: 8 }, () => fire(30_000));
    const free = fire(30_000, { lead: null });
    const muzzle = muzzleAt(30_020);
    assert.ok(holdsMuzzle(30_020));
    followMuzzle(muzzle, camera, 30_020);
    for (const place of pellets) assert.ok(tail(place).distanceTo(muzzle.clone().add(LEAD)) < 1e-5);
    assert.ok(tail(free).distanceTo(muzzleAt(30_000).add(LEAD)) < 1e-5);
    assert.equal(holdsMuzzle(30_100), false);
  });

  test("while the view zooms it is where the gun is drawn, not where it is", () => {
    const place = fire(40_000);
    updateViewModelScale(30, 3, 38, 1);
    try {
      const muzzle = new THREE.Vector3(0.1, -0.1, -0.8);
      assert.ok(holdsMuzzle(40_010));
      followMuzzle(muzzle, camera, 40_010);
      const at = tail(place);
      const scale = at.x / 0.1;
      assert.ok(Math.abs(scale - 1) > 0.05 && Math.abs(at.y / -0.1 - scale) < 1e-4, `${scale}`);
      assert.ok(Math.abs(at.z + 0.89) < 1e-5);
    } finally {
      updateViewModelScale(30, 1, 30, 0);
    }
    holdsMuzzle(40_100);
  });
});
