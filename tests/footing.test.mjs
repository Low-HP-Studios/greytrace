import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");
const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });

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
  const key = (code, down) => driver.key(code, down, KEYS, {}, now, now);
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

  test("his own eye goes up and down the same ramp, walking, jogging and sprinting", () => {
    for (const hz of [60, 144, 200]) {
      for (const [name, keys] of [["jog", ["KeyW"]], ["sprint", ["KeyW", "ShiftLeft"]], ["walk", ["KeyW"]]]) {
        for (const [way, z, y, yaw] of [["up", -1, 0, UP], ["down", 5.2, 2.4, 0]]) {
          const game = play({ hz, keys, z, y, yaw });
          if (name === "walk") game.driver.settings.walk = true;
          let last = null;
          let seen = 0;
          game.run(4000, (view, footing) => {
            const now = { z: view.z, y: view.y + footing.eye };
            if (last && view.z > 1 && view.z < 3) {
              seen += 1;
              const slope = (now.y - last.y) / (now.z - last.z);
              assert.ok(Math.abs(slope - 0.2 / 0.35) < 0.08, `${name} ${way} ${hz}: ${slope.toFixed(3)}`);
            }
            last = now;
          });
          assert.ok(seen > 10, `${name} ${way} ${hz}`);
        }
      }
    }
  });

  test("in a jump on flat ground his own eye stays where it is over his feet", () => {
    const game = play({ hz: 144, steps: [], keys: ["Space"] });
    game.run(700, (_, footing) => assert.ok(Math.abs(footing.eye) < 1e-9));
  });

  test("landing on a stair is no jolt for his own eye, wherever and at whatever rate he does it", () => {
    for (const hz of [60, 144, 200]) {
      for (let from = -2; from < 0.5; from += 0.07) {
        const game = play({ hz, keys: ["KeyW", "ShiftLeft"], z: -3 });
        let jumped = false;
        let last = null;
        game.run(1800, (view, footing, dt) => {
          if (!jumped && view.z > from) game.key("Space", (jumped = true));
          // Never faster than he falls or rises himself, or up the ramp.
          const eye = view.y + footing.eye;
          if (last !== null) {
            const most = Math.max(Math.abs(view.vy), last.vy, 0.7 * view.speed) + 3.5;
            assert.ok(Math.abs(eye - last.eye) / dt < most, `${hz}, from ${from.toFixed(2)}, z ${view.z.toFixed(2)}: ${((eye - last.eye) / dt).toFixed(1)} m/s`);
          }
          last = { eye, vy: Math.abs(view.vy) };
        });
      }
    }
  });

  test("jumping down the stairs the eye comes down once and does not jump back up", () => {
    // He often lands just before a step's edge and is over the next one before he is drawn on this one.
    for (const hz of [144, 200]) {
      for (const keys of [["KeyW"], ["KeyW", "ShiftLeft"]]) {
        for (let from = 5.5; from > 4.8; from -= 0.01) {
          const game = play({ hz, keys, z: from, y: 2.4, yaw: 0 });
          game.run(150);
          game.key("Space", true);
          let last = null;
          let fell = 0;
          game.run(1100, (view, footing, dt) => {
            const now = { eye: view.y + footing.eye, seen: view.y + footing.camera };
            if (!view.grounded) fell = Math.abs(view.vy);
            else if (last !== null) {
              const place = `${hz} ${keys.length}, from ${from.toFixed(2)}, z ${view.z.toFixed(2)}`;
              for (const what of ["eye", "seen"]) {
                const by = now[what] - last[what];
                assert.ok(by < 0.005, `${what} up ${(by * 100).toFixed(1)} cm: ${place}`);
                assert.ok(-by < (fell + 0.7 * view.speed + 1.3) * dt, `${what} down ${(-by * 100).toFixed(1)} cm: ${place}`);
              }
            }
            last = now;
          });
          assert.ok(fell > 5, "he did jump");
        }
      }
    }
  });

  /** One block 2 m wide from z 0 on. */
  const step = (height) => [{ min: { x: -2, y: 0, z: 0 }, max: { x: 2, y: height, z: 6 } }];

  test("down off a curb he cannot step up, the eye does not sink before the edge", () => {
    const game = play({ hz: 144, steps: step(0.45), z: 1.5, y: 0.45, yaw: 0 });
    let last = null;
    let quickest = 0;
    let dropped = false;
    game.run(900, (view, footing, dt) => {
      const eye = view.y + footing.eye;
      if (view.y > 0.449) assert.ok(Math.abs(footing.eye) < 1e-6, `${footing.eye}`);
      else dropped = true;
      if (last !== null) quickest = Math.max(quickest, (last - eye) / dt);
      last = eye;
    });
    assert.ok(dropped && quickest < 6, `${quickest}`);
    assert.ok(Math.abs(game.driver.footing.eye) < 0.01);
  });

  test("the low steps inside a stair are no way up from its side", () => {
    // Beside the sixth step, 1.2 m high: the first ones reach in under it.
    const driver = new MovementDriver(world(stairs));
    driver.place(-2.4, 0, 1.9, -Math.PI / 2, false);
    let now = 50_000;
    driver.advance(now, -Math.PI / 2);
    driver.key("KeyW", true, KEYS, {}, now, now);
    for (let i = 0; i < 60; i += 1) {
      driver.advance((now += 1000 / 60), -Math.PI / 2);
      assert.ok(Math.abs(driver.footing.eye) < 1e-6, `${driver.footing.eye}`);
    }
  });

  test("crouched under a roof the eye keeps its 14 cm", () => {
    const eyeCrouched = 1.07;
    for (const over of [1.18, 1.25, 1.3]) {
      const roof = { min: { x: -2, y: 0.2 + over, z: -4 }, max: { x: 2, y: 3, z: 6 } };
      const game = play({ hz: 144, steps: [...step(0.2), roof], z: -2.5, keys: ["KeyC", "KeyW"] });
      game.run(2500, ({ y, z }, { eye }) => {
        const free = 0.2 + over - (y + eyeCrouched + eye);
        // No less than there is without a step, where the roof is as low as he is.
        assert.ok(free > Math.min(0.14, 0.2 + over - y - eyeCrouched) - 0.006, `${free.toFixed(3)} at z ${z.toFixed(2)}, ${over}`);
      });
      assert.ok(game.driver.view.z > 0.5, "he went up under it");
    }
  });

  test("on flat ground it adds nothing at all", () => {
    const game = play({ hz: 144, steps: [], keys: ["KeyW", "ShiftLeft"] });
    game.run(1500, (_, footing) => {
      assert.ok(Math.abs(footing.camera) < 1e-9 && Math.abs(footing.body) < 1e-9 && !footing.away && footing.landsS === 0 && Math.abs(footing.floor) < 1e-9);
    });
  });

  test("in a jump the camera stays a little behind him and comes home again", () => {
    for (const hz of [60, 144, 200]) {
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
    for (const hz of [60, 144, 200]) {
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
    // Half a metre: with a jump just before it he goes over it, and is on top before his middle is.
    for (const hz of [60, 144, 200]) {
      const game = play({ hz, steps: [{ min: { x: -2, y: 0, z: 0 }, max: { x: 2, y: 0.5, z: 12 } }], keys: ["KeyW", "ShiftLeft"] });
      let most = -Infinity;
      game.run(1200, (view, footing) => {
        if (view.mode === "ground" && view.z > -0.9 && view.z < 0) game.key("Space", true);
        most = Math.max(most, footing.camera);
      });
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
