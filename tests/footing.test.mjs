import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { DEFAULT_CONTROL_BINDINGS } = await loadModule("/src/game/types.ts");

const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
/** Twelve steps up to a deck, 20 cm high and 35 cm deep, from z 0 on. Each reaches in under the deck. */
const stairs = Array.from({ length: 12 }, (_, i) => (
  { min: { x: -2, y: 0, z: i * 0.35 }, max: { x: 2, y: (i + 1) * 0.2, z: 12 } }
));
const world = (steps) => createMoveWorld({
  walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }],
  blockingVolumes: steps.map(({ min, max }) => ({
    center: [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2],
    size: [max.x - min.x, max.y - min.y, max.z - min.z],
  })),
  bounds: wide,
});

/** Yaw that looks along +Z: up the stairs. */
const UP = Math.PI;

function play({ hz, steps = stairs, z = -3, yaw = UP, y = 0, keys = ["KeyW"] }) {
  const driver = new MovementDriver(world(steps));
  let now = 50_000;
  driver.place(0, y, z, yaw, false);
  driver.advance(now, yaw);
  const key = (code, down) => driver.key(code, down, DEFAULT_CONTROL_BINDINGS, now, now);
  for (const code of keys) key(code, true);
  return {
    driver,
    key,
    run(ms, each) {
      for (const end = now + ms; now < end;) {
        now += 1000 / hz;
        driver.advance(now, yaw);
        each?.(driver.view, driver.footing, 1 / hz);
      }
    },
  };
}

describe("the camera's footing from outside", () => {
  for (const hz of [60, 144, 200]) {
    for (const [name, keys] of [["jog", ["KeyW"]], ["sprint", ["KeyW", "ShiftLeft"]]]) {
      test(`stairs are an even ramp at ${hz} frames a second, ${name}`, () => {
        const game = play({ hz, keys });
        const slopes = [];
        let last = null;
        let feet = 0;
        game.run(3000, (view, footing) => {
          const now = { z: view.z, y: view.y + footing.camera };
          if (last && view.z > 1 && view.z < 3) {
            slopes.push((now.y - last.y) / (now.z - last.z));
            feet = Math.max(feet, Math.abs(view.y - last.feet));
          }
          last = { ...now, feet: view.y };
        });
        assert.ok(slopes.length > 10);
        assert.ok(feet > 0.02, "the feet themselves do go step by step");
        for (const slope of slopes) assert.ok(Math.abs(slope - 0.2 / 0.35) < 0.08, `${slope.toFixed(3)}`);
      });
    }
  }

  test("on flat ground it adds nothing at all", () => {
    const game = play({ hz: 144, steps: [], keys: ["KeyW", "ShiftLeft"] });
    game.run(1500, (_, footing) => {
      assert.ok(Math.abs(footing.camera) < 1e-9 && Math.abs(footing.body) < 1e-9 && footing.back === 0 && Math.abs(footing.floor) < 1e-9);
    });
  });

  test("in a jump the camera goes back softly and comes home again", () => {
    for (const hz of [60, 144]) {
      const game = play({ hz, steps: [], keys: ["Space"] });
      let back = 0;
      let low = 0;
      let last = null;
      let quickest = 0;
      game.run(80);
      game.key("Space", false);
      game.run(620, (_, footing, dt) => {
        if (last !== null) quickest = Math.max(quickest, Math.abs(footing.back - last) / dt);
        last = footing.back;
        back = Math.max(back, last);
        low = Math.min(low, footing.camera);
      });
      assert.ok(back > 1.1 && back <= 1.25, `${back}`);
      assert.ok(low < -0.12 && low >= -0.17, `${low}`);
      assert.ok(quickest < 6, `${quickest}`);
      game.run(1500);
      assert.ok(Math.abs(game.driver.footing.back) < 0.01 && Math.abs(game.driver.footing.camera) < 0.001);
    }
  });

  test("put somewhere else it keeps nothing of the old place", () => {
    const game = play({ hz: 60, steps: [], keys: ["Space"] });
    game.run(300);
    game.driver.place(5, 0, 5, 0, false);
    game.run(20);
    const { camera, body, back } = game.driver.footing;
    assert.ok(Math.abs(camera) + Math.abs(body) + Math.abs(back) < 1e-6);
  });
});
