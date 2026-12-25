// Saltern as data (src/sim/maps/saltern.ts): fair for both teams, and everything can be reached.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const map = await loadModule("/src/sim/maps/saltern.ts");
const { SALTERN_BLOCKS, SALTERN_BOUNDS, SALTERN_GOALS, SALTERN_PANS, SALTERN_PLACES, SALTERN_SPAWNS } = map;
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { groundAt, isFree } = await loadModule("/src/sim/movement/world.ts");
const { distancesTo, nodeIn, buildNavGrid } = await loadModule("/src/sim/nav/nav-grid.ts");
const { isInSight } = await loadModule("/src/sim/nav/map-walk.ts");
const { MAX_PANS } = await loadModule("/src/game/scene/beach/land.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");

const world = map.createSalternWorld();
const nav = buildNavGrid(world);
const round = (value) => Math.round(value * 1000) / 1000 + 0;
const nameOf = ({ minX, maxX, minZ, maxZ, minY = 0, maxY = 0, kind = "" }) => [kind, minX, maxX, minZ, maxZ, minY, maxY].map((it) => (typeof it === "number" ? round(it) : it)).join(" ");
const mirrored = (rect) => ({ ...rect, minX: -rect.maxX, maxX: -rect.minX });

test("both halves are the same: blocks, pans and spawns", () => {
  for (const list of [SALTERN_BLOCKS, SALTERN_PANS]) {
    const names = new Set(list.map(nameOf));
    for (const it of list) assert.ok(names.has(nameOf(mirrored(it))), nameOf(it));
  }
  const at = SALTERN_SPAWNS.map(({ team, x, z, yaw }) => [team, x, z, round(yaw)].join());
  for (const { team, x, z, yaw } of SALTERN_SPAWNS) assert.ok(at.includes([1 - team, -x, z, round(-yaw)].join()));
  assert.equal(new Set(SALTERN_SPAWNS.map(({ id }) => id)).size, SALTERN_SPAWNS.length);
});

test("every spawn and goal is free ground of its own height, and all of them can be reached from all", () => {
  const places = [...SALTERN_SPAWNS.map(({ x, y, z }) => [x, y, z]), ...SALTERN_GOALS];
  for (const [x, y, z] of places) {
    assert.ok(Math.abs(groundAt(world, x, z, y, 0.1) - y) < 1e-6 && isFree(world, x, z, y, MOVE.stand, -1), `${x}, ${y}, ${z}`);
    const node = nodeIn(nav, x, y, z);
    assert.ok(node >= 0, `no place for a bot at ${x}, ${y}, ${z}`);
    const field = distancesTo(nav, node);
    for (const [toX, toY, toZ] of places) assert.ok(field[nodeIn(nav, toX, toY, toZ)] < 120, `${toX}, ${toZ} to ${x}, ${z}`);
  }
});

test("nobody sees the other team where it starts, standing or jumping", () => {
  for (const from of SALTERN_SPAWNS) {
    for (const to of SALTERN_SPAWNS) {
      if (from.team === to.team) continue;
      for (const eye of [1.2, 1.6, 2.8]) {
        for (const at of [0.3, 1.2, 1.75, 2.8]) {
          assert.ok(!isInSight(world, from.x, eye, from.z, to.x, at, to.z), `${from.id} at ${eye} m sees ${to.id} at ${at} m`);
        }
      }
    }
  }
});

test("both teams are equally far from the middle", () => {
  for (const [x, y, z] of [[0, 0, 0], [0, 0, 12.5], [0, 0, -22.5]]) {
    const field = distancesTo(nav, nodeIn(nav, x, y, z));
    const nearest = [0, 1].map((team) => Math.min(...SALTERN_SPAWNS.filter((spawn) => spawn.team === team).map((spawn) => field[nodeIn(nav, spawn.x, 0, spawn.z)])));
    assert.ok(Math.abs(nearest[0] - nearest[1]) < 1.1, `${x}, ${z}: ${nearest}`);
  }
});

test("steps can be stood on, and only what lies free of them is drawn", () => {
  const steps = SALTERN_BLOCKS.filter(({ kind }) => kind === "step");
  assert.equal(steps.length, 24);
  for (const { minX, maxX, minZ, maxZ, maxY, shown } of steps) {
    assert.ok(Math.min(maxX - minX, maxZ - minZ) >= 0.7, nameOf({ minX, maxX, minZ, maxZ, maxY }));
    assert.ok(shown.minX >= minX && shown.maxX <= maxX && shown.maxX - shown.minX < 0.8);
  }
  for (const [x, z, up] of [[-17.4, 2.5, 1], [17.4, 2.5, 1]]) {
    // Someone who only walks on: every height is a step above the last.
    let y = groundAt(world, x, z, 0, 0);
    for (let i = 0; i < 100; i += 1) {
      const next = groundAt(world, x - Math.sign(x) * i * 0.1, z, y, 0.35);
      assert.ok(next - y < 0.21, `a step of ${next - y} m`);
      y = next;
    }
    assert.ok(Math.abs(y - 2.4 * up) < 1e-6, `${y}`);
  }
});

test("the shaders know every pan, no block hides one, and the floor has no hole", () => {
  assert.ok(SALTERN_PANS.length <= MAX_PANS);
  for (let x = SALTERN_BOUNDS.minX + 0.25; x < SALTERN_BOUNDS.maxX; x += 0.5) {
    for (let z = SALTERN_BOUNDS.minZ + 0.25; z < SALTERN_BOUNDS.maxZ; z += 0.5) {
      const inPan = SALTERN_PANS.some((pan) => x > pan.minX && x < pan.maxX && z > pan.minZ && z < pan.maxZ);
      assert.equal(Math.max(...world.floors.filter((it) => x >= it.minX && x <= it.maxX && z >= it.minZ && z <= it.maxZ).map((it) => it.y)), inPan ? map.PAN_Y : 0);
    }
  }
});

test("every place one can get to has one name", () => {
  const [x, y, z] = SALTERN_GOALS[0];
  const metres = distancesTo(nav, nodeIn(nav, x, y, z));
  for (let node = 0; node < nav.count; node += 1) if (Number.isFinite(metres[node])) assert.ok(map.placeAt(nav.x[node], nav.y[node], nav.z[node]), `${nav.x[node]}, ${nav.z[node]}`);
  assert.equal(map.placeAt(0, 2.4, 3)?.name, "Deck");
  assert.equal(map.placeAt(0, 0, 3)?.name, "Tunnel");
  assert.equal(new Set(SALTERN_PLACES.map(({ name }) => name)).size, SALTERN_PLACES.length);
});

test("the game plays on the same numbers", () => {
  const { blockingVolumes, playerBounds, targets } = PRACTICE_MAPS.saltern;
  assert.equal(blockingVolumes.length, SALTERN_BLOCKS.length);
  assert.deepEqual(playerBounds, SALTERN_BOUNDS);
  blockingVolumes.forEach(({ center, size, noClimb }, i) => {
    const it = SALTERN_BLOCKS[i];
    assert.equal(nameOf({ minX: center[0] - size[0] / 2, maxX: center[0] + size[0] / 2, minY: center[1] - size[1] / 2, maxY: center[1] + size[1] / 2, minZ: center[2] - size[2] / 2, maxZ: center[2] + size[2] / 2, kind: it.kind }), nameOf(it));
    assert.equal(noClimb, it.noClimb);
  });
  assert.equal(targets.filter(({ kind }) => kind === "bot").length, 8);
});
