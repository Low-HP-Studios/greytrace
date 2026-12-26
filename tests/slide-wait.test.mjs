import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { getSlideWait, publishSlideWait, subscribeSlideWait } = await loadModule("/src/game/hud/slide-wait.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");

const FRAME = 1000 / 60;

test("the slide's line gets one write at its start and end, and one more when it grows", () => {
  const driver = new MovementDriver(createMoveWorld({ groundLevelY: 0 }));
  driver.place(0, 0, 0, 0, false);
  let now = 9000;
  let writes = 0;
  const stop = subscribeSlideWait(() => { writes += 1; });
  const keys = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });
  const key = (code, down) => driver.key(code, down, keys, {}, now, now);
  const run = (ms) => {
    for (const end = now + ms; now < end;) publishSlideWait(driver.advance((now += FRAME), 0).slideReady);
  };
  const crouch = DEFAULT_CONTROL_BINDINGS.crouch;
  key("KeyW", true);
  key("ShiftLeft", true);
  run(1000);
  assert.equal(getSlideWait(), null);
  const pressedAt = now;
  key(crouch, true);
  run(300);
  const first = getSlideWait();
  assert.equal(writes, 1);
  assert.ok(Math.abs(first.startedAt - pressedAt) < 10);
  assert.ok(Math.abs(first.durationMs - MOVE.boostWaitS * 1000) < 1);
  key(crouch, false);
  run(1000);
  key(crouch, true); // Too early: the wait grows, from the same start.
  run(200);
  const second = getSlideWait();
  assert.equal(writes, 2);
  assert.ok(Math.abs(second.startedAt - first.startedAt) < 1e-3);
  assert.ok(second.durationMs > first.durationMs + 100);
  key(crouch, false);
  run(3000);
  assert.equal(getSlideWait(), null);
  assert.equal(writes, 3);
  stop();
});
