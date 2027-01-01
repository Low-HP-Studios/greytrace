import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { MOVEMENT_MAPS } = await loadModule("/src/sim/maps/moves/index.ts");
const { createMapWorld } = await loadModule("/src/sim/maps/moves/movement-map.ts");
const { MovesRun } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getPracticeMapById } = await loadModule("/src/game/scene/practice-maps.ts");
const { MENU_MODES } = await loadModule("/src/game/menu/menu-modes.ts");
const { PRACTICE_MAP_IDS } = await loadModule("/src/game/types.ts");
const { movesPlay, takeMovesAction } = await loadModule("/src/game/scene/moves/moves-play.ts");
const session = await loadModule("/src/game/session.ts");

/** The numbers of a world, whoever made it. */
const numbers = (world) => JSON.parse(JSON.stringify({ boxes: world.boxes, floors: world.floors, ramps: world.ramps, circles: world.circles, bounds: world.bounds }));

describe("the movement maps in the game", () => {
  for (const map of MOVEMENT_MAPS) {
    test(`${map.name} is played in the world that was tested`, () => {
      const made = getPracticeMapById(map.id);
      const world = createMoveWorld({
        blockingVolumes: made.blockingVolumes, walkableSurfaces: made.walkableSurfaces, collisionRects: made.collisionRects,
        collisionCircles: made.circles, bounds: made.worldBounds,
      });
      assert.deepEqual(numbers(world), numbers(createMapWorld(map)));
      assert.deepEqual(made.playerSpawn.position, [map.gates[0].back.x, map.gates[0].back.y, map.gates[0].back.z]);
      assert.equal(made.targets.length, 0);
    });
  }

  test("they are never the map picked under Play, so none is saved", () => {
    assert.ok(PRACTICE_MAP_IDS.includes("range"));
    for (const { id } of [...MOVEMENT_MAPS, { id: "lab" }]) {
      assert.ok(!PRACTICE_MAP_IDS.includes(id) && !MENU_MODES.some(({ mapId }) => mapId === id), id);
    }
  });
});

describe("keys on a movement map", () => {
  afterEach(() => {
    movesPlay.run = null;
    session.setPlayHasGuns(true);
    session.quitToMenu();
  });

  test("Reload is the checkpoint, Reset the start, and there are no guns", () => {
    assert.equal(takeMovesAction("reload"), false, "elsewhere it reloads");
    const asked = [];
    movesPlay.run = Object.assign(new MovesRun(MOVEMENT_MAPS[0]), { askBack: () => asked.push("back"), askRestart: () => asked.push("restart") });
    for (const action of ["reload", "reset", "equipRifle", "equipSniper", "otherGun", "unarm"]) assert.ok(takeMovesAction(action), action);
    assert.deepEqual(asked, ["back", "restart"]);
    assert.equal(takeMovesAction("melee"), false);
  });

  test("the gun rack stays shut without guns", () => {
    session.beginPlay();
    session.setPlayHasGuns(false);
    session.openGunRack();
    assert.equal(session.getSession().overlay, "none");
    session.setPlayHasGuns(true);
    session.openGunRack();
    assert.equal(session.getSession().overlay, "guns", "elsewhere it opens");
  });
});
