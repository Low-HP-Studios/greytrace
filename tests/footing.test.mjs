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
      assert.ok(Math.abs(footing.camera) < 1e-9 && Math.abs(footing.body) < 1e-9 && !footing.away && footing.landsS === 0 && Math.abs(footing.floor) < 1e-9);
    });
  });

  test("in a jump the camera stays a little behind him and comes home again", () => {
    for (const hz of [60, 144]) {
      const game = play({ hz, steps: [], keys: ["Space"] });
      let low = 0;
      let away = 0;
      game.run(80);
      game.key("Space", false);
      game.run(620, (_, footing, dt) => {
        low = Math.min(low, footing.camera);
        if (footing.away) away += dt;
      });
      assert.ok(low < -0.12 && low >= -0.17, `${low}`);
      assert.ok(away > 0.4, `${away}`);
      game.run(1500);
      assert.ok(!game.driver.footing.away && Math.abs(game.driver.footing.camera) < 0.001);
    }
  });

  test("in the air it knows when he is down again, and how high he is until then", () => {
    for (const hz of [60, 144]) {
      const game = play({ hz, steps: [], keys: ["Space"] });
      const seen = [];
      let at = 0;
      game.run(1200, (view, footing, dt) => {
        at += dt;
        seen.push({ at, y: view.y, grounded: view.grounded, landsS: footing.landsS, fall: Float32Array.from(footing.fall) });
      });
      const from = seen.findIndex(({ grounded }) => !grounded);
      const down = seen.find(({ grounded }, i) => i > from && grounded);
      const early = seen[from + 2];
      assert.ok(Math.abs(early.at + early.landsS - down.at) < 0.08, `${early.at + early.landsS} s, really ${down.at}`);
      for (const { at: when, y } of seen.slice(from + 2).filter(({ at: when }) => when < down.at)) {
        const i = Math.round((when - early.at) / 0.05);
        if (Math.abs(when - early.at - i * 0.05) < 0.002) assert.ok(Math.abs(early.y + early.fall[i] - y) < 0.15, `${when}: ${early.y + early.fall[i]}, really ${y}`);
      }
    }
  });

  test("getting up on a step it is not thrown up", () => {
    // Half a metre: he goes over it, and is on top before his middle is.
    for (const hz of [60, 144]) {
      const game = play({ hz, steps: [{ min: { x: -2, y: 0, z: 0 }, max: { x: 2, y: 0.5, z: 12 } }], keys: ["KeyW", "ShiftLeft"] });
      let most = -Infinity;
      game.run(1200, (_, footing) => { most = Math.max(most, footing.camera); });
      assert.ok(game.driver.view.y > 0.4, "he is on it");
      assert.ok(most < 0.05, `${most}`);
    }
  });

  test("put somewhere else it keeps nothing of the old place", () => {
    const game = play({ hz: 60, steps: [], keys: ["Space"] });
    game.run(300);
    game.driver.place(5, 0, 5, 0, false);
    game.run(20);
    const { camera, body, away } = game.driver.footing;
    assert.ok(Math.abs(camera) + Math.abs(body) < 1e-6 && !away);
  });
});
