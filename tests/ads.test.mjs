import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { gunScale, hipGunScale, stepRaise, stepZoom, zoomAt, zoomedFov } = await loadModule("/src/game/weapons/ads.ts");
const { GUN_RULES } = await loadModule("/src/game/weapons/gun-rules.ts");

const RATES = [30, 60, 144, 240];

/** Frames until the raise is over. */
function frames(from, aiming, raiseMs, fps) {
  let raised = from;
  let count = 0;
  while (raised !== (aiming ? 1 : 0)) {
    const next = stepRaise(raised, aiming, raiseMs, 1000 / fps);
    assert.ok(aiming ? next > raised : next < raised, `${raised} to ${next}`);
    raised = next;
    count += 1;
    assert.ok(count < 1000);
  }
  return count;
}

test("the sight is exactly up after the gun's raise time, to the frame", () => {
  for (const [id, { raiseMs }] of Object.entries(GUN_RULES)) {
    for (const fps of RATES) {
      assert.equal(frames(0, true, raiseMs, fps), Math.ceil(raiseMs / (1000 / fps) - 1e-3), `${id} at ${fps} fps`);
    }
  }
});

test("every gun is down again after 160 ms", () => {
  for (const fps of RATES) assert.equal(frames(1, false, 300, fps), Math.ceil(160 / (1000 / fps) - 1e-3));
});

test("the raise is half way in time at three quarters, at every frame rate", () => {
  for (const steps of [1, 6, 20]) {
    let raised = 0;
    for (let i = 0; i < steps; i += 1) raised = stepRaise(raised, true, 200, 100 / steps);
    assert.ok(Math.abs(raised - 0.75) < 1e-9);
  }
});

test("letting go half way and pressing again goes on from there", () => {
  let raised = 0;
  let widest = 0;
  for (let frame = 0; frame < 400; frame += 1) {
    const next = stepRaise(raised, frame % 23 < 14, 170, 1000 / 144);
    widest = Math.max(widest, Math.abs(next - raised));
    raised = next;
  }
  // The most a whole raise or a whole way down moves in its first frame.
  assert.ok(widest <= 1 - (1 - 1000 / 144 / 160) ** 2 + 1e-9, `${widest}`);
});

test("it stays up, and down, without moving", () => {
  assert.equal(stepRaise(1, true, 200, 7), 1);
  assert.equal(stepRaise(0, false, 200, 7), 0);
});

test("the zoom goes from 4x to 8x and back in 120 ms", () => {
  let zoom = 4;
  for (let i = 0; i < 6; i += 1) zoom = stepZoom(zoom, 8, 10);
  assert.ok(Math.abs(zoom - 4 * Math.SQRT2) < 1e-9);
  for (let i = 0; i < 7; i += 1) zoom = stepZoom(zoom, 8, 10);
  assert.equal(zoom, 8);
  for (let i = 0; i < 13; i += 1) zoom = stepZoom(zoom, 4, 10);
  assert.equal(zoom, 4);
  assert.equal(stepZoom(2, 2, 10), 2);
});

test("the picture has its whole zoom with the sight up, none at the hip, and grows all the way", () => {
  for (const zoom of [1.2, 1.5, 2, 3, 8]) {
    assert.equal(zoomAt(zoom, 0), 1);
    assert.ok(Math.abs(zoomAt(zoom, 1) - zoom) < 1e-12);
    let last = 1;
    for (let raised = 0; raised <= 1; raised += 0.01) {
      const now = zoomAt(zoom, raised);
      assert.ok(now >= last, `${zoom} at ${raised}`);
      last = now;
    }
  }
  assert.equal(zoomAt(4, 0.3), 1, "a scope zooms once its glass is near the eye");
});

test("the held gun has the hip's size at the hip and its sight's own with the sight up", () => {
  const tan = (fov) => Math.tan((fov * Math.PI) / 360);
  for (const zoom of [1.5, 3, 8]) {
    assert.equal(gunScale(80, 1, 43, 0), 1);
    const camera = zoomedFov(80, zoom);
    assert.ok(Math.abs(gunScale(camera, zoom, 43, 1) - tan(camera) / tan(43)) < 1e-9);
    // The gun on the screen does not notice the zoom of the world behind it.
    const seen = (live) => gunScale(zoomedFov(80, live), live, 43, 0.6) / tan(zoomedFov(80, live));
    assert.ok(Math.abs(seen(zoom) - seen(1)) < 1e-9);
  }
});

test("the gun keeps its size on the screen in every field of view", () => {
  const tan = (fov) => Math.tan((fov * Math.PI) / 360);
  for (const fov of [45, 50, 77.55, 120]) {
    const fromHip = hipGunScale(fov, fov);
    for (const raised of [0, 0.3, 0.8, 1]) {
      const zoom = zoomAt(1.6, raised);
      const inPlayers = gunScale(zoomedFov(fov, zoom), zoom, 43, raised, fromHip) / tan(zoomedFov(fov, zoom));
      const inDefault = gunScale(zoomedFov(50, zoom), zoom, 43, raised) / tan(zoomedFov(50, zoom));
      assert.ok(Math.abs(inPlayers / inDefault - 1) < 1e-9, `${fov}, raised ${raised}`);
    }
  }
  // With the default nothing is scaled at all, also while a slide opens the view.
  assert.equal(hipGunScale(50, 50), 1);
  assert.equal(hipGunScale(56, 50), 1);
  // A slide opens the view for the gun as much as it does with the default.
  assert.ok(Math.abs(hipGunScale(76, 70) - tan(76) / tan(56)) < 1e-9);
  // Coming from the menu the view is narrower for a moment.
  assert.ok(Math.abs(hipGunScale(45, 110) - tan(45) / tan(50)) < 1e-9);
});
