// What the player gets must hold a player who climbs and bounces. A small part of
// the runs of live-maps-sweeps.mjs; `pnpm lab --all` plays all of them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { LIVE_SWEEPS, LIVE_WORLD, MOVEMENT_WORLD, SALTERN_WORLD } from "./live-maps-sweeps.mjs";
import { at, worldOf } from "./movement-lab-sweeps.mjs";

const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { findEvent, last, play } = await loadModule("/src/sim/movement/lab-run.ts");
const { createMoveWorld, gapTo, groundAt, isFree } = await loadModule("/src/sim/movement/world.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");

const { BOT_ARENA_COVER } = await loadModule("/src/game/scene/playground/layout.ts");

const RUN = { w: true, shift: true };
const DEG = 180 / Math.PI;

for (const { name, run } of LIVE_SWEEPS) {
  test(name, () => {
    // The wheel is on top of the same keys: fewer of them do.
    const { pass, lines } = run(name.includes("wheel") ? 0.03 : 0.08);
    assert.ok(pass, lines.join("\n"));
  });
}

test("every spawn is free ground, and he can run, slide and jump off it", () => {
  for (const id of ["range", "bots", "drones", "lab", "saltern"]) {
    const world = id === "lab" ? MOVEMENT_WORLD : id === "saltern" ? SALTERN_WORLD : LIVE_WORLD;
    const { position: [x, y, z] } = PRACTICE_MAPS[id].playerSpawn;
    assert.ok(Math.abs(groundAt(world, x, z, y, 0.1) - y) < 1e-6 && isFree(world, x, z, y, MOVE.stand, -1), id);
    const { rows, events } = play(world, {
      start: { x, y, z, yaw: 0 }, maxS: 2.2, drive: (_, t) => ({ ...RUN, crouch: t > 1.2, jump: t > 1.6 && t < 1.7 }),
    });
    assert.ok(z - last(rows).z > 12, `${id}: ${z - last(rows).z} m`);
    for (const type of ["slideStarted", "jumped"]) assert.ok(findEvent({ rows, events }, type), `${id}: ${type}`);
  }
});

test("out to sea he wades until the edge of the movement map, and gets back", () => {
  const world = MOVEMENT_WORLD;
  const { bounds } = world;
  const middle = { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
  let wet = 0;
  for (let x = bounds.minX + 1; x < bounds.maxX; x += 7) {
    for (const z of [bounds.minZ + 0.6, bounds.maxZ - 0.6]) {
      const y = groundAt(world, x, z, 0, 0);
      if (y === -Infinity || !isFree(world, x, z, y, MOVE.stand, -1)) continue;
      const away = z < middle.z ? 0 : 180;
      const { rows, events } = play(world, {
        start: { x, y, z, yaw: 0 }, maxS: 5, drive: (_, t) => ({ ...RUN, yaw: t < 2 ? away : away + 180, jump: Math.floor(t * 2) % 2 === 0 }),
      });
      assert.equal(findEvent({ rows, events }, "fellOut"), undefined, `${x}, ${z}`);
      assert.ok(rows.every((row) => gapTo(bounds, row.x, row.z) <= -MOVE.radius + 1e-6), `${x}, ${z}`);
      assert.ok(Math.abs(last(rows).z - z) > 3, `gets back from ${x}, ${z}`);
      if (y < -0.1) wet += 1;
    }
  }
  assert.ok(wet > 10, `${wet} places in the water`);
});

test("the halls are closed: only through the ways behind the line one gets from one to the next", () => {
  const { minX, maxX, minZ, maxZ } = LIVE_WORLD.bounds;
  const runTo = (x, z, yaw) => last(play(LIVE_WORLD, { start: { x, y: 0, z, yaw }, maxS: 4, drive: (_, t) => ({ ...RUN, yaw, jump: Math.floor(t * 2) % 2 === 0 }) }).rows);
  for (let z = minZ + 1.3; z < maxZ - 1; z += 4.1) {
    for (const [from, yaw] of [[-30, 90], [30, -90]]) {
      const { x } = runTo(from, z, yaw);
      const isWay = z > 2 + MOVE.radius && z < 7 - MOVE.radius;
      assert.equal(Math.abs(x) > 34, isWay, `from ${from}, ${z} he gets to ${x}`);
    }
  }
  for (let x = minX + 2; x < maxX; x += 5.3) {
    const far = runTo(x, -30, 0);
    assert.ok(far.z >= minZ + MOVE.radius - 1e-6 && far.y >= -1e-6, `${x}: ${far.z}`);
    const back = runTo(x, 3, 180);
    assert.ok(back.z <= maxZ - MOVE.radius + 1e-6, `${x}: ${back.z}`);
  }
});

test("every closed wall is higher than kicks off closed walls lift the feet", () => {
  // The covers between the bots are lower: they hold because one kick alone does not reach their tops.
  const highestCover = Math.max(...BOT_ARENA_COVER.flatMap(({ volumes }) => volumes.map(({ center, size }) => center[1] + size[1] / 2)));
  const walls = LIVE_WORLD.boxes.filter((box) => box.noClimb && box.maxY > highestCover + 1e-6);
  assert.ok(walls.length > 3 && highestCover < MOVE.closedFeet, `${walls.length} walls, covers up to ${highestCover} m`);
  for (const { minX, minZ, maxY } of walls) {
    assert.ok(maxY >= MOVE.closedFeet + 0.1 - 1e-6, `the wall at ${minX}, ${minZ} is ${maxY} m high: MOVE.closedFeet lets feet up to ${MOVE.closedFeet} m`);
  }
});

test("flown against floors that go up in steps, he lands on the next one", () => {
  // The shelf of the shore at its corners: slabs 7.5 cm apart.
  const slab = (i) => ({ kind: "slab", minX: -20, maxX: 20, minZ: -20 + i, maxZ: i === 9 ? 20 : -19 + i, y: -0.6 + i * 0.075 });
  const world = createMoveWorld({ walkableSurfaces: Array.from({ length: 10 }, (_, i) => slab(i)) });
  for (let jump = 0; jump < 0.5; jump += 0.013) {
    const run = play(world, { start: { ...at(0, -19.5), y: -0.6 }, maxS: 3, drive: (_, t) => ({ ...RUN, yaw: 180, jump: t > jump && t < jump + 0.05 }) });
    assert.equal(findEvent(run, "fellOut"), undefined, `jump after ${jump} s`);
    assert.ok(Math.abs(last(run.rows).y - 0.075) < 1e-6, `jump after ${jump} s: ends at ${last(run.rows).y}`);
  }
});

test("a thin wall is gone over across, not ridden along", () => {
  // The walkway's wall from its end, 1.1 m high.
  const world = worldOf([{ minX: -0.25, maxX: 0.25, minY: 0, maxY: 1.1, minZ: -40, maxZ: 0 }]);
  for (const slant of [0, 5, 15, 25]) {
    for (let from = 1; from < 5; from += 0.25) {
      const start = { x: Math.sin(slant / DEG) * from, y: 0, z: Math.cos(slant / DEG) * from + 0.4, yaw: slant };
      const { rows } = play(world, { start: { ...start, run: 1, vz: -MOVE.sprint }, maxS: 3, drive: (_, t) => ({ ...RUN, yaw: slant, jump: t > 0.05 && t < 0.1 }) });
      const over = rows.filter(({ mode }) => mode === "over").length / 120;
      assert.ok(over < 1, `${slant} degrees, from ${from} m: ${over.toFixed(2)} s on the way over`);
      assert.equal(last(rows).mode, "ground");
    }
  }
  const across = play(world, { start: { x: 3, y: 0, z: -20, yaw: 90 }, maxS: 1.5, drive: (state) => ({ ...RUN, yaw: 90, jump: state.x < 1.6 && state.x > 1 }) });
  assert.ok(findEvent(across, "overStarted") && last(across.rows).x < -1);
});
