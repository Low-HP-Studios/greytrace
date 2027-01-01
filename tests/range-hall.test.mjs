// The halls of the range: what stands where, which one is lit, and the light worked out for them.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { DOORWAY, FURNITURE, HALL_BACK_Z, HALL_HEIGHT, HALLS, hallAt, hallStepAt, LAMPS, lampLines, SWITCH_COUNT } = await loadModule("/src/game/scene/hall/halls.ts");
const { HallLevels } = await loadModule("/src/game/scene/hall/hall-level.ts");
const { buildHalls } = await loadModule("/src/game/scene/hall/hall-pieces.ts");
const { BOT_ARENA_VOLUMES, DRONE_FIELD, ACTIVATOR_PLATE, ACTIVATOR_PLATES, PLAYGROUND_AREAS, PLAYGROUND_DRONES, RANGE_DUMMIES } = await loadModule("/src/game/scene/playground/layout.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");

describe("the halls of the range", () => {
  test("every spawn stands in its own hall, on the line", () => {
    for (const { id, spawn } of PLAYGROUND_AREAS) {
      const { position: [x, y, z] } = spawn;
      const hall = hallAt(x);
      assert.equal(hall.id, id);
      assert.ok(x > hall.minX + 1 && x < hall.maxX - 1 && y === 0 && z < HALL_BACK_Z - 1);
    }
  });

  test("a switch hangs on the wall behind the shooter, in its own hall, with nothing before it", () => {
    for (const { id, section, at: [x, y, z] } of ACTIVATOR_PLATES) {
      assert.equal(hallAt(x).id, section, id);
      assert.ok(z > HALL_BACK_Z - 0.3 && z < HALL_BACK_Z, id);
      for (const thing of FURNITURE) {
        const over = x + 0.4 > thing.minX && x - 0.4 < thing.maxX && y - 0.45 < thing.height;
        assert.ok(!over, `${id} is behind a ${thing.kind}`);
      }
    }
  });

  test("the start of a challenge is the last switch of its board, beside the one that turns it off, and apart from the others", () => {
    for (const { id, minX, maxX } of HALLS) {
      const plates = ACTIVATOR_PLATES.filter(({ section }) => section === id);
      assert.equal(plates.length, SWITCH_COUNT[id]);
      assert.deepEqual([plates[0].kind, ...plates.slice(-2).map(({ kind }) => kind)], ["toggle", "challengeSwitch", "challenge"]);
      // From left to right for somebody who has turned round.
      const gaps = plates.slice(1).map(({ at }, i) => plates[i].at[0] - at[0]);
      const apart = gaps.at(-2);
      for (const [i, gap] of gaps.entries()) assert.ok(gap > ACTIVATOR_PLATE.width + 0.2 && (i === gaps.length - 2 || gap < apart - 0.4), `${id} ${gap}`);
      const board = FURNITURE.find((thing) => thing.kind === "cabinet" && thing.hall === id);
      for (const { at: [x] } of plates) assert.ok(x - 0.45 > board.minX && x + 0.45 < board.maxX, id);
      assert.ok(Math.abs((board.minX + board.maxX) / 2 - (minX + maxX) / 2) < 1e-9);
      for (const thing of FURNITURE) if (thing !== board && thing.hall === id) assert.ok(thing.minX > board.maxX || thing.maxX < board.minX, `${id}: ${thing.kind}`);
    }
  });

  test("nothing at the back wall stands in a way through, and nobody can stay on it", () => {
    for (const { kind, minX, maxX, minZ, maxZ } of FURNITURE) {
      assert.ok(minZ > DOORWAY.maxZ, kind);
      assert.equal(hallAt(minX), hallAt(maxX), kind);
      assert.ok(maxZ - minZ < 2 * MOVE.radius, `${kind}: from close to the wall he must slide off to the front`);
    }
  });

  test("dummies and covers stand under the roof, the camera and the drones stay below it", () => {
    const [drones, range, bots] = HALLS;
    for (const { position: [x, , z] } of RANGE_DUMMIES) assert.ok(x > range.minX + 1 && x < range.maxX - 1 && z > range.minZ + 1);
    for (const { center, size } of BOT_ARENA_VOLUMES) {
      assert.ok(center[0] - size[0] / 2 > bots.minX && center[0] + size[0] / 2 < bots.maxX && center[2] - size[2] / 2 > bots.minZ);
    }
    assert.ok(DRONE_FIELD.flight.minX > drones.minX && DRONE_FIELD.flight.maxX < drones.maxX && DRONE_FIELD.flight.minZ > drones.minZ);
    for (const { id, place: [, y] } of PLAYGROUND_DRONES) assert.ok(y + 0.6 < LAMPS.y, `${id} flies under the lamps`);
    const roofs = PRACTICE_MAPS.range.blockingVolumes.filter(({ center, size }) => center[1] - size[1] / 2 >= HALL_HEIGHT - 1e-6);
    assert.ok(roofs.length >= 1, "the camera meets a roof");
  });

  test("steps: mats behind the line, concrete before it", () => {
    assert.equal(hallStepAt(0, 3), "rubber");
    assert.equal(hallStepAt(0, -3), "concrete");
    assert.equal(hallStepAt(1.1, -14), "default");
  });

  test("the lamps follow him through a way in 0.6 s, not on the sill, and not in a challenge", () => {
    const at60 = (levels, x, held, seconds) => { for (let i = 0; i < seconds * 60; i += 1) levels.step(x, held, 1 / 60); };
    const levels = new HallLevels();
    levels.place(0);
    assert.deepEqual([...levels.level], [0, 1, 0]);
    for (const x of [31, 32, 33.5, 33.9]) at60(levels, x, false, 0.5);
    assert.deepEqual([...levels.level], [0, 1, 0], "in the wall's thickness nothing changes");
    at60(levels, 34.4, false, 0.3);
    assert.ok(levels.level[2] > 0.4 && levels.level[2] < 0.6 && levels.level[1] > 0.4 && levels.level[1] < 0.6);
    at60(levels, 34.8, false, 0.35);
    assert.deepEqual([...levels.level], [0, 0, 1]);
    at60(levels, 33.2, true, 2);
    assert.deepEqual([...levels.level], [0, 0, 1], "held in a challenge");
    levels.step(-56, true, 1 / 60);
    assert.deepEqual([...levels.level], [1, 0, 0], "a start somewhere else is lit at once");
  });

  test("the drawn halls: whole triangles, light everywhere, and bullets meet every wall", () => {
    const halls = buildHalls(0.6);
    const { geometry, hits, light } = halls;
    const position = geometry.getAttribute("position");
    for (const value of position.array) if (!Number.isFinite(value)) assert.fail("a point that is no number");
    const triangles = (geometry.index?.count ?? position.count) / 3;
    assert.ok(triangles < 40_000, `${triangles} triangles`);
    assert.ok(light.image.height <= 1024, `light picture ${light.image.width} x ${light.image.height}`);
    hits.computeBoundingBox();
    const { min, max } = hits.boundingBox;
    assert.ok(min.x < HALLS[0].minX && max.x > HALLS[2].maxX && min.z < HALLS[1].minZ && max.z > HALL_BACK_Z && max.y > HALL_HEIGHT);
    assert.equal(hits.getAttribute("surface").count, hits.getAttribute("position").count);
    for (const hall of HALLS) assert.ok(lampLines(hall).length >= 3, hall.id);
    geometry.dispose();
    hits.dispose();
    light.dispose();
  });
});
