import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { RecoilSpring } = await loadModule("/src/game/weapons/recoil-spring.ts");

const KICK = { pitch: 0.02, yaw: -0.01, hop: 0, ownReturn: false, returnMs: 380, returnDelayMs: 124 };

/** The view after `ms`, stepped at `fps`: the aim, and the punch on top. `look(ms)` is the mouse, per frame. */
function viewAfter(fps, ms, kick = {}, look = () => 0) {
  const spring = new RecoilSpring();
  spring.addKick({ ...KICK, ...kick }, 0);
  let pitch = 0;
  let yaw = 0;
  const frames = Math.round((ms / 1000) * fps);
  for (let frame = 1; frame <= frames; frame += 1) {
    const now = (frame * 1000) / fps;
    const mouse = look(now);
    if (mouse) spring.look(mouse, 0);
    spring.step(1 / fps, now);
    pitch += mouse + spring.aimPitch;
    yaw += spring.aimYaw;
  }
  return { pitch, yaw, punch: spring.punchPitch };
}

const pullOnce = (at, amount) => {
  let done = false;
  return (now) => (now < at || done ? 0 : (done = true, amount));
};

test("a kick moves the aim the same way at every frame rate", () => {
  for (const hop of [0, 0.02]) {
    const at30 = viewAfter(30, 100, { hop });
    for (const fps of [60, 120, 150]) {
      const other = viewAfter(fps, 100, { hop });
      assert.ok(Math.abs(other.pitch - at30.pitch) < 1e-9, `${fps} fps pitch`);
      assert.ok(Math.abs(other.yaw - at30.yaw) < 1e-9, `${fps} fps yaw`);
      assert.ok(Math.abs(other.punch - at30.punch) < 1e-9, `${fps} fps punch`);
    }
  }
  // 144 fps has no whole frame at 100 ms: compare at a whole second.
  assert.ok(Math.abs(viewAfter(144, 1000).pitch - viewAfter(60, 1000).pitch) < 2e-4);
});

test("the aim returns to where it was after the last shot", () => {
  for (const fps of [30, 60, 144]) {
    const { pitch, yaw, punch } = viewAfter(fps, 2000);
    assert.ok(Math.abs(pitch) < 1e-4 && Math.abs(yaw) < 1e-4 && Math.abs(punch) < 1e-6, `${fps} fps`);
  }
});

test("a pull against the kick is not given back", () => {
  assert.ok(Math.abs(viewAfter(60, 2000, {}, pullOnce(80, -0.02)).pitch) < 1e-4);
});

test("a hop goes up its full height, comes back by itself and leaves the mouse alone", () => {
  const degrees = Math.PI / 180;
  const hop = { pitch: 0, yaw: 0, hop: 1.1 * degrees };
  let top = 0;
  for (let ms = 5; ms <= 200; ms += 5) top = Math.max(top, viewAfter(200, ms, hop).punch);
  assert.ok(Math.abs(top - hop.hop) < 0.01 * hop.hop, `${top / degrees} degrees`);
  const left = viewAfter(200, 195, hop).punch / hop.hop;
  assert.ok(left > 0.08 && left < 0.15, `${left} left when the next shot comes`);
  // Pulling during a hop aims lower by the whole pull, hop or not.
  const pulled = viewAfter(60, 1000, hop, pullOnce(50, -0.01));
  assert.ok(Math.abs(pulled.pitch + 0.01) < 1e-12);
  assert.ok(Math.abs(pulled.punch) < 1e-6);
});

test("a gun with its own return comes back all the way, and a pull is not taken off", () => {
  const { pitch } = viewAfter(60, 2000, { ownReturn: true }, pullOnce(80, -0.005));
  assert.ok(Math.abs(pitch + 0.005) < 1e-4, `${pitch}`);
});
