import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { RecoilSpring } = await loadModule("/src/game/weapons/recoil-spring.ts");

/** Aim (without the punch) after `ms`, stepped at `fps`. */
function aimAfter(fps, ms, kick = 0.02) {
  const spring = new RecoilSpring();
  spring.addKick(kick, -kick / 2, 380, 124, 0);
  let pitch = 0;
  let yaw = 0;
  const frames = Math.round((ms / 1000) * fps);
  for (let frame = 1; frame <= frames; frame += 1) {
    spring.step(1 / fps, (frame * 1000) / fps);
    pitch += spring.aimPitch;
    yaw += spring.aimYaw;
  }
  return { pitch, yaw, punch: spring.punchPitch };
}

test("a kick moves the aim the same way at every frame rate", () => {
  const at30 = aimAfter(30, 100);
  for (const fps of [60, 120, 150]) {
    const other = aimAfter(fps, 100);
    assert.ok(Math.abs(other.pitch - at30.pitch) < 1e-9, `${fps} fps pitch`);
    assert.ok(Math.abs(other.yaw - at30.yaw) < 1e-9, `${fps} fps yaw`);
    assert.ok(Math.abs(other.punch - at30.punch) < 1e-9, `${fps} fps punch`);
  }
  // 144 fps has no whole frame at 100 ms: compare at a whole second.
  assert.ok(Math.abs(aimAfter(144, 1000).pitch - aimAfter(60, 1000).pitch) < 2e-4);
});

test("the aim returns to where it was after the last shot", () => {
  for (const fps of [30, 60, 144]) {
    const { pitch, yaw, punch } = aimAfter(fps, 2000);
    assert.ok(Math.abs(pitch) < 1e-4 && Math.abs(yaw) < 1e-4 && Math.abs(punch) < 1e-6, `${fps} fps`);
  }
});

test("a pull against the kick is not given back", () => {
  const spring = new RecoilSpring();
  spring.addKick(0.02, 0, 380, 124, 0);
  let aim = 0;
  for (let frame = 1; frame <= 120; frame += 1) {
    if (frame === 5) {
      spring.look(-0.02, 0);
      aim -= 0.02;
    }
    spring.step(1 / 60, (frame * 1000) / 60);
    aim += spring.aimPitch;
  }
  assert.ok(Math.abs(aim) < 1e-4);
});
