// Less recoil on the move, through the driver as the game uses it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { MOVING_RECOIL } = await loadModule("/src/game/weapons/moving-recoil.ts");
const { RecoilSpring } = await loadModule("/src/game/weapons/recoil-spring.ts");
const { GUN_RULES, shotKick } = await loadModule("/src/game/weapons/gun-rules.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS: keybinds, DEFAULT_SECOND_KEYS: secondKeys } = await loadModule("/src/game/types.ts");
const KEYS = getActionKeys({ keybinds, secondKeys });

const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
const LESS = MOVING_RECOIL.less;

function start({ fps = 60, wallZ } = {}) {
  const world = createMoveWorld({
    walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], bounds: wide,
    blockingVolumes: wallZ === undefined ? [] : [{ center: [0, 3, wallZ - 0.5], size: [40, 6, 1], material: "wall", noClimb: true }],
  });
  const driver = new MovementDriver(world);
  let now = 10_000;
  driver.place(0, 0, 0, 0, false);
  return {
    driver,
    key: (action, down) => driver.key(keybinds[action], down, KEYS, {}, now, now),
    run(ms, { aimT = 0, each = () => {} } = {}) {
      for (const end = now + ms - 1e-6; now < end;) {
        now += 1000 / fps;
        driver.advance(now, 0);
        driver.stepRecoil(driver.view.speed, aimT, 1 / fps);
        each(driver.recoil.scale);
      }
      return driver.recoil.scale;
    },
  };
}
const near = (value, want, off, text) => assert.ok(Math.abs(value - want) <= off, `${text}: ${value}, not ${want}`);

test("standing, all 13 guns kick to the last digit as their own numbers say", () => {
  const game = start();
  const scales = [game.run(300)];
  game.key("moveRight", true);
  game.run(800);
  game.key("moveRight", false);
  // After a stop it is a stand again, and not nearly one.
  scales.push(game.run(1500));
  assert.deepEqual(scales, [1, 1]);
  const guns = Object.entries(GUN_RULES);
  assert.equal(guns.length, 13);
  for (const [id, rules] of guns) {
    const [plain, scaled] = [new RecoilSpring(), new RecoilSpring()];
    for (let shot = 0; shot < rules.magazine; shot += 1) {
      const at = shot * rules.fireIntervalMs;
      plain.addKick(shotKick(rules, shot), at);
      scaled.addKick(shotKick(rules, shot), at, game.driver.recoil.scale);
      for (let ms = 0; ms < rules.fireIntervalMs; ms += 10) {
        plain.step(0.01, at + ms);
        scaled.step(0.01, at + ms);
        assert.deepEqual([scaled.aimPitch, scaled.aimYaw, scaled.punchPitch], [plain.aimPitch, plain.aimYaw, plain.punchPitch], id);
      }
    }
  }
});

test("moving, the spray is the same shape and smaller", () => {
  const [plain, less] = [new RecoilSpring(), new RecoilSpring()];
  const kick = shotKick(GUN_RULES.forge, 4);
  plain.addKick(kick, 0);
  less.addKick(kick, 0, 0.7);
  plain.step(0.05, 50);
  less.step(0.05, 50);
  for (const name of ["aimPitch", "aimYaw", "punchPitch"]) near(less[name], plain[name] * 0.7, 1e-12, name);
});

test("full to the side, about the same forward and backward, also aiming", () => {
  for (const [action, aimT] of [["moveLeft", 0], ["moveRight", 0], ["moveForward", 0], ["moveBackward", 0], ["moveLeft", 1], ["moveForward", 1]]) {
    const game = start();
    game.driver.settings.aim = aimT === 1;
    game.driver.settings.aimShare = 0.6;
    game.key(action, true);
    near(game.run(1200, { aimT }), 1 - LESS, LESS * 0.12, `${action}, aim ${aimT}`);
  }
});

test("a slide counts, the air and a wall do not", () => {
  const game = start();
  game.key("moveForward", true);
  game.key("sprint", true);
  game.run(900);
  game.key("crouch", true);
  near(game.run(500), 1 - LESS, 0.01, "slide");
  game.key("crouch", false);
  game.key("jump", true);
  game.run(550);
  assert.equal(game.driver.view.grounded, false);
  assert.ok(game.driver.recoil.scale > 1 - LESS * 0.05, "air");

  const wall = start({ wallZ: -1 });
  wall.key("moveForward", true);
  assert.equal(wall.run(2500), 1);
});

test("strafing left and right keeps most of it, at every frame rate", () => {
  const least = [30, 60, 144, 240].map((fps) => {
    const game = start({ fps });
    game.key("moveLeft", true);
    game.run(600);
    let worst = 0;
    for (let i = 0; i < 6; i += 1) {
      game.key(i % 2 ? "moveRight" : "moveLeft", false);
      game.key(i % 2 ? "moveLeft" : "moveRight", true);
      game.run(400, { each: (scale) => { worst = Math.max(worst, scale); } });
    }
    return 1 - worst;
  });
  for (const share of least) assert.ok(share > LESS * 0.6, `${share} of ${LESS} left`);
  assert.ok(Math.max(...least) - Math.min(...least) < 0.02, least.join());
});
