import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { hands } = await loadModule("/src/game/input/hands.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_MOVEMENT_SETTINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");

const FRAME = 1000 / 60;
const keysOf = (first = {}, second = {}) =>
  getActionKeys({ keybinds: { ...DEFAULT_CONTROL_BINDINGS, ...first }, secondKeys: { ...DEFAULT_SECOND_KEYS, ...second } });
const KEYS = keysOf();
const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
const floor = (y = 0) => createMoveWorld({ walkableSurfaces: [{ kind: "slab", ...wide, y }], bounds: wide });

/** A driver with a clock of its own; `run` draws frames until the time is over. */
function play(world = floor(), y = 0) {
  const driver = new MovementDriver(world);
  let now = 50_000;
  const held = {};
  driver.place(0, y, 0, 0, false);
  return {
    driver,
    now: () => now,
    key: (code, down, keys = KEYS) => {
      held[code] = down;
      driver.key(code, down, keys, held, now, now);
    },
    run(ms, each = () => {}) {
      for (const end = now + ms; now < end;) {
        now += FRAME;
        driver.advance(now, 0);
        each(driver.view);
      }
    },
  };
}
const slideNow = (game) => {
  game.key("KeyW", true);
  game.key("ShiftLeft", true);
  game.run(1000);
  game.key(DEFAULT_CONTROL_BINDINGS.crouch, true);
  game.run(60);
};

describe("MovementDriver", () => {
  test("movement driver: a key that comes up does not end what a controller still holds", () => {
    const game = play();
    game.driver.press("sprint", true, {}, DEFAULT_CONTROL_BINDINGS, game.now(), game.now());
    hands.press("pad", "sprint", 0);
    const tapShift = () => {
      game.key("ShiftLeft", true);
      game.run(50);
      game.key("ShiftLeft", false);
      game.run(50);
      return game.driver.sim.isHeld("sprint");
    };
    assert.equal(tapShift(), true);
    hands.letGo(0);
    assert.equal(tapShift(), false);
  });


  test("one key may do two things, and an action without a key does nothing", () => {
    const game = play();
    game.key("KeyW", true, keysOf({ sprint: "KeyW" }));
    game.key("", true, keysOf({ moveLeft: "" }));
    game.run(800);
    assert.ok(game.driver.view.sprinting);
    assert.equal(game.driver.view.x, 0);
  });

  test("a key held through a pause moves him again, but does not jump or slide", () => {
    const game = play();
    const holdAll = () => {
      for (const code of ["KeyW", "ShiftLeft", "Space", DEFAULT_CONTROL_BINDINGS.crouch]) {
        game.driver.hold(code, KEYS, game.now());
      }
    };
    game.key("KeyW", true);
    game.run(300);
    game.driver.sim.releaseButtons();
    game.run(500);
    assert.equal(game.driver.view.speed, 0);
    // The repeats of a second, about 30 of them.
    for (let i = 0; i < 30; i += 1) {
      holdAll();
      game.run(33, (view) => assert.ok(view.grounded && !view.crouched));
    }
    assert.ok(game.driver.view.sprinting);
    game.key("KeyW", false);
    game.key("ShiftLeft", false);
    game.run(500);
    assert.equal(game.driver.view.speed, 0);
  });

  test("the saved speeds count against their defaults", () => {
    const { driver } = play();
    driver.setFromGame(DEFAULT_MOVEMENT_SETTINGS, false);
    const { walkScale, jogScale, sprintScale, crouchScale } = driver.settings;
    assert.deepEqual([walkScale, jogScale, sprintScale, crouchScale], [1, 1, 1, 1]);
    driver.setFromGame({ ...DEFAULT_MOVEMENT_SETTINGS, rifleJogSpeedScale: 0.54 }, true);
    assert.equal(driver.settings.jogScale, 0.5);
    assert.equal(driver.settings.fire, true);
  });

  test("a slide comes in, holds and goes out in the view", () => {
    const game = play();
    slideNow(game);
    const { slide } = game.driver;
    assert.equal(slide.phase, "entry");
    game.run(150);
    assert.equal(slide.phase, "glide");
    game.key(DEFAULT_CONTROL_BINDINGS.crouch, false);
    game.run(40);
    assert.equal(slide.phase, "recover");
    assert.ok(slide.progress < 0.4);
    game.run(160);
    assert.deepEqual([slide.phase, slide.active], ["none", false]);
  });

  test("a teleport out of a slide leaves nothing of it", () => {
    const game = play();
    slideNow(game);
    game.driver.place(5, 0, 5, 1, true);
    assert.equal(game.driver.slide.active, false);
    assert.equal(game.driver.view.slide.active, false);
    assert.equal(game.driver.view.speed, 0);
    game.run(20);
    assert.equal(game.driver.slide.phase, "none");
  });

  test("behind the pause menu he hangs where he is, and then flies on", () => {
    const game = play();
    game.key("Space", true);
    game.run(200);
    const { view } = game.driver;
    const { y, vy } = view;
    assert.ok(y > 0.5);
    let now = game.now();
    for (let i = 0; i < 300; i += 1) game.driver.stand((now += FRAME));
    assert.equal(game.driver.events.count, 0);
    game.driver.advance(now + FRAME, 0);
    assert.ok(Math.abs(view.y - (y + (vy * FRAME) / 1000)) < 0.02, `${y} at ${vy} to ${view.y}`);
  });

  test("hard landings dip the eye, and the clip is for someone who stands", () => {
    const action = { kind: "none", progress: 0, headingYaw: 0 };
    for (const [forward, kind] of [[false, "land"], [true, "none"]]) {
      const game = play(floor(), 3);
      if (forward) game.key("KeyW", true);
      let landed = 0;
      for (let i = 0; i < 90 && !landed; i += 1) {
        game.run(1);
        for (let e = 0; e < game.driver.events.count; e += 1) landed ||= game.driver.events.items[e].impact;
      }
      assert.ok(landed >= 7, `${landed}`);
      if (forward) game.run(200);
      game.driver.readAction(action, 0, game.now());
      assert.equal(action.kind, kind);
      if (!forward) assert.ok(game.driver.landingDip(game.now() + 60) > 0.01);
      game.driver.readAction(action, 0, game.now() + 400);
      assert.equal(action.kind, "none");
    }
  });

  test("a kick off a wall gives the eye a small push and turns nothing, and a teleport takes it away", () => {
    const wall = createMoveWorld({
      walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], bounds: wide,
      blockingVolumes: [{ center: [0, 2, -3.5], size: [10, 4, 1], noClimb: true }],
    });
    const game = play(wall);
    game.key("KeyW", true);
    game.key("ShiftLeft", true);
    game.run(180);
    const jump = (down) => game.key("Space", down);
    jump(true);
    game.run(50);
    jump(false);
    let kicked = false;
    let deepest = 0;
    game.run(900, (view) => {
      if (view.wall.touching && !kicked) {
        kicked = true;
        jump(true);
      }
      if (view.kick.ageS < 0.2) deepest = Math.max(deepest, game.driver.landingDip(game.now()));
    });
    assert.ok(kicked && game.driver.view.kick.ageS < 2);
    assert.ok(deepest > 0.01 && deepest < 0.03, `${deepest}`);
    game.driver.place(0, 0, 0, 0, false);
    assert.equal(game.driver.landingDip(game.now()), 0);
  });

  test("in the three areas nobody gets on anything high, only what is there to be run over is open", async () => {
    const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");
    const { FURNITURE, RUN_PIECES } = await loadModule("/src/game/scene/hall/halls.ts");
    const { boxes } = createMoveWorld({ ...PRACTICE_MAPS.range, bounds: null });
    const open = boxes.filter((box) => !box.noClimb).map((box) => box.maxY);
    assert.ok(boxes.length > 20 && Math.max(...open) <= 1.6, `${Math.max(...open)}`);
    assert.ok(boxes.some((box) => box.maxY === 1.1 && !box.noClimb), "the low cover stays open");
    const at = ({ minX, minZ, height }) => boxes.find((box) => Math.abs(box.minX - minX) < 1e-9 && Math.abs(box.minZ - minZ) < 1e-9 && Math.abs(box.maxY - height) < 1e-9);
    for (const thing of FURNITURE) assert.ok(at(thing).noClimb, thing.kind);
    for (const piece of RUN_PIECES) assert.equal(Boolean(at(piece).noClimb), piece.kind === "wall", piece.kind);
  });

  test("falling out of the map is told once", () => {
    const game = play(createMoveWorld({ walkableSurfaces: [{ kind: "slab", minX: -1, maxX: 1, minZ: -1, maxZ: 1, y: 0 }], bounds: wide }));
    game.key("KeyW", true);
    let falls = 0;
    game.run(4000, () => (falls += game.driver.fellOut ? 1 : 0));
    assert.equal(falls, 1);
  });
});
