// Bots on a whole map (src/sim/nav): the grid of places they can stand at, and how they walk it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { createSalternWorld, SALTERN_GOALS, SALTERN_SPAWNS } = await loadModule("/src/sim/maps/saltern.ts");
const { distancesTo, nodeIn, nodeNear } = await loadModule("/src/sim/nav/nav-grid.ts");
const { createWalkArena, createWalkMind, isInSight, notifyWalkerHit, pickWalkSpawn, placeWalker, stepWalker } = await loadModule("/src/sim/nav/map-walk.ts");
const { WALK_TUNING } = await loadModule("/src/game/scene/saltern/saltern-bots.ts");

const world = createSalternWorld();
const arena = createWalkArena(world, SALTERN_GOALS, SALTERN_SPAWNS);
const { nav } = arena;

test("every way of the grid goes both ways and is no higher than a step", () => {
  const opposite = [1, 0, 3, 2, 7, 6, 5, 4];
  for (let link = 0; link < nav.links.length; link += 1) {
    const from = Math.floor(link / 8);
    const to = nav.links[link];
    if (to < 0) continue;
    assert.equal(nav.links[to * 8 + opposite[link % 8]], from);
    assert.ok(Math.abs(nav.y[to] - nav.y[from]) < 0.33);
  }
});

test("deck and tunnel lie over each other and are far apart on foot", () => {
  const deck = nodeIn(nav, 0.25, 2.4, 3.25);
  const tunnel = nodeIn(nav, 0.25, 0, 3.25);
  assert.ok(deck >= 0 && tunnel >= 0 && deck !== tunnel);
  const metres = distancesTo(nav, deck)[tunnel];
  assert.ok(metres > 20 && metres < 40, `${metres} m`);
});

const makeCrowd = (count, random) => {
  const crowd = [];
  for (let i = 0; i < count; i += 1) {
    const walker = { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, crouch: false, faceMove: false, speed: 0, mind: createWalkMind() };
    const { x, y, z, yaw } = SALTERN_SPAWNS[i];
    placeWalker(arena, walker, x, y, z, yaw, crowd, random);
    crowd.push(walker);
  }
  return crowd;
};

/** A body in a block: on none of the bots' places. */
const isInBlock = ({ x, y, z }) => world.boxes.some((box) =>
  x > box.minX && x < box.maxX && z > box.minZ && z < box.maxZ && y < box.maxY - 0.3 && y + 1.7 > box.minY);

for (const [level, fps] of [["easy", 144], ["normal", 60], ["hard", 30]]) {
  test(`8 bots walk for 5 minutes, ${level}, ${fps} frames a second: all lanes, nobody stuck, nobody in a wall`, () => {
    const random = createRandom(11);
    const tuning = WALK_TUNING[level];
    const crowd = makeCrowd(8, random);
    const still = crowd.map(() => 0);
    const seen = { pans: 0, yard: 0, sheds: 0, deck: 0, west: 0, east: 0 };
    let nearest = Infinity;
    for (let frame = 0; frame < 300 * fps; frame += 1) {
      crowd.forEach((walker, i) => {
        const before = { ...walker };
        if (frame % (7 * fps) === i * 13) notifyWalkerHit(walker, tuning);
        stepWalker(arena, walker, 1 / fps, -20, 1.6, 0, tuning, crowd, random);
        const say = `${level} bot ${i} at ${walker.x.toFixed(2)}, ${walker.y.toFixed(2)}, ${walker.z.toFixed(2)}, second ${(frame / fps).toFixed(1)}`;
        const way = Math.hypot(walker.x - before.x, walker.z - before.z);
        assert.ok(way < (8 * 1.05) / fps + 0.02, `${say}: jumped ${way} m`);
        assert.ok(Math.abs(walker.y - before.y) < 3.1 / fps, `${say}: ${(walker.y - before.y).toFixed(2)} m up in one frame`);
        assert.ok(!isInBlock(walker), `${say}: in a block`);
        assert.ok(nodeNear(nav, walker.x, walker.y, walker.z) >= 0, `${say}: off the map`);
        still[i] = walker.faceMove && walker.speed < 0.5 ? still[i] + 1 / fps : 0;
        assert.ok(still[i] < 3, `${say}: stands for ${still[i]} s and wants to walk`);
        for (const other of crowd) if (other !== walker && Math.abs(other.y - walker.y) < 1) nearest = Math.min(nearest, Math.hypot(other.x - walker.x, other.z - walker.z));
        if (walker.y > 2) seen.deck += 1;
        seen[walker.z < -10 ? "pans" : walker.z < 11 ? "yard" : "sheds"] += 1;
        seen[walker.x < 0 ? "west" : "east"] += 1;
      });
    }
    assert.ok(nearest > 0.35, `two bots ${nearest} m apart`);
    for (const [where, count] of Object.entries(seen)) assert.ok(count > 300 * fps * 8 * 0.02, `${where}: ${JSON.stringify(seen)}`);
  });
}

test("the same random numbers give the same walk", () => {
  const run = () => {
    const random = createRandom(5);
    const crowd = makeCrowd(4, random);
    for (let i = 0; i < 3000; i += 1) for (const walker of crowd) stepWalker(arena, walker, 1 / 60, 10, 1.6, 0, WALK_TUNING.normal, crowd, random);
    return crowd.map(({ x, y, z }) => [x, y, z]);
  };
  assert.deepEqual(run(), run());
});

test("a fallen bot comes back out of the player's sight and far away", () => {
  const random = createRandom(2);
  for (let i = 0; i < 400; i += 1) {
    const node = Math.floor(random() * nav.count);
    const [x, y, z] = [nav.x[node], nav.y[node] + 1.6, nav.z[node]];
    const hidden = SALTERN_SPAWNS.filter((spawn) => !isInSight(world, x, y, z, spawn.x, spawn.y + 1.3, spawn.z));
    const spawn = SALTERN_SPAWNS[pickWalkSpawn(arena, [], x, y, z, random)];
    if (hidden.length > 0) assert.ok(hidden.includes(spawn), `seen from ${x}, ${y}, ${z}: ${spawn.id}`);
    if (hidden.some((other) => Math.hypot(other.x - x, other.z - z) > 30)) assert.ok(Math.hypot(spawn.x - x, spawn.z - z) > 20, `${spawn.id} is near ${x}, ${z}`);
  }
});
