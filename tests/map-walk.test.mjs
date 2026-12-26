// Bots on a whole map (src/sim/nav): the grid of places they can stand at, and how they walk it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { createSalternWorld, PAN_Y, SALTERN_GOALS, SALTERN_SPAWNS } = await loadModule("/src/sim/maps/saltern.ts");
const { distancesTo, isStraight, nodeIn, nodeNear } = await loadModule("/src/sim/nav/nav-grid.ts");
const { createWalkArena, createWalkMind, isInSight, notifyWalkerHit, pickWalkSpawn, placeWalker, stepWalker } = await loadModule("/src/sim/nav/map-walk.ts");
const { createSalternBots, createSalternTargets, SALTERN_RETURNS, WALK_TUNING } = await loadModule("/src/game/scene/saltern/saltern-bots.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");

const world = createSalternWorld();
const arena = createWalkArena(world, SALTERN_GOALS, SALTERN_RETURNS);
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

const playerAt = (x, y, z) => ({ x, y, z, eyeY: y + 1.6, vx: 0, vz: 0 });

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
    const player = playerAt(-20, 0, 0);
    const still = crowd.map(() => 0);
    const seen = { pans: 0, yard: 0, sheds: 0, deck: 0, west: 0, east: 0 };
    let nearest = Infinity;
    for (let frame = 0; frame < 300 * fps; frame += 1) {
      crowd.forEach((walker, i) => {
        const before = { ...walker };
        if (frame % (7 * fps) === i * 13) notifyWalkerHit(walker, tuning);
        stepWalker(arena, walker, 1 / fps, player, tuning, crowd, random);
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

// A fast screen draws many small steps: a bot that a corner stops must not rock there, at any speed or level.
for (const level of ["easy", "normal", "hard"]) {
  test(`nobody rocks on one spot at 144, 200 or 240 frames a second, ${level}`, () => {
    for (const fps of [144, 200, 240]) {
      for (const seed of [3, 8, 21]) {
        const random = createRandom(seed);
        const crowd = makeCrowd(8, random);
        const from = crowd.map(({ x, z }) => ({ x, z, since: 0 }));
        for (let frame = 0; frame < 300 * fps; frame += 1) {
          crowd.forEach((walker, i) => {
            stepWalker(arena, walker, 1 / fps, playerAt(-38, 0, 0), WALK_TUNING[level], crowd, random);
            if (walker.mind.wait > 0 || Math.hypot(walker.x - from[i].x, walker.z - from[i].z) > 1) from[i] = { x: walker.x, z: walker.z, since: frame };
            assert.ok(frame - from[i].since < 3 * fps, `seed ${seed}, ${fps}: bot ${i} is held at ${walker.x.toFixed(2)}, ${walker.y.toFixed(2)}, ${walker.z.toFixed(2)}`);
          });
        }
      }
    }
  });
}

test("a way that counts as straight touches no closed cell, not even at a corner", () => {
  const random = createRandom(4);
  let straight = 0;
  for (let i = 0; i < 20000; i += 1) {
    const node = Math.floor(random() * nav.count);
    const x = nav.x[node] + (random() - 0.5) * 0.49;
    const z = nav.z[node] + (random() - 0.5) * 0.49;
    const toX = x + (random() - 0.5) * 12;
    const toZ = z + (random() - 0.5) * 12;
    if (!isStraight(nav, x, nav.y[node], z, toX, toZ)) continue;
    straight += 1;
    let height = nav.y[node];
    for (let step = 1; step <= 3000; step += 1) {
      const at = nodeIn(nav, x + ((toX - x) * step) / 3000, height, z + ((toZ - z) * step) / 3000, 0.32);
      assert.ok(at >= 0, `${x}, ${z} to ${toX}, ${toZ}`);
      height = nav.y[at];
    }
  }
  assert.ok(straight > 2000, `${straight}`);
});

test("the same random numbers give the same walk", () => {
  const run = () => {
    const random = createRandom(5);
    const crowd = makeCrowd(4, random);
    for (let i = 0; i < 3000; i += 1) for (const walker of crowd) stepWalker(arena, walker, 1 / 60, playerAt(10, 0, 0), WALK_TUNING.normal, crowd, random);
    return crowd.map(({ x, y, z }) => [x, y, z]);
  };
  assert.deepEqual(run(), run());
});

test("a fallen bot comes back out of the player's sight and far away", () => {
  const random = createRandom(2);
  for (let i = 0; i < 400; i += 1) {
    const node = Math.floor(random() * nav.count);
    const [x, y, z] = [nav.x[node], nav.y[node] + 1.6, nav.z[node]];
    const hidden = SALTERN_RETURNS.filter((spawn) => [1.3, 1.7].every((h) => !isInSight(world, x, y, z, spawn.x, spawn.y + h, spawn.z)));
    const spawn = SALTERN_RETURNS[pickWalkSpawn(arena, [], x, y, z, random)];
    if (hidden.length > 0) assert.ok(hidden.includes(spawn), `seen from ${x}, ${y}, ${z}: ${spawn.x}, ${spawn.z}`);
    if (hidden.some((other) => Math.hypot(other.x - x, other.z - z) > 30)) assert.ok(Math.hypot(spawn.x - x, spawn.z - z) > 20, `${spawn.x}, ${spawn.z} is near ${x}, ${z}`);
  }
});

/** Walks the crowd past a player and says how it went; `move` steers him. */
function walkPast(player, seconds, move = () => {}, level = "normal") {
  const random = createRandom(23);
  const crowd = makeCrowd(8, random);
  const out = { nearest: Infinity, close: 0, passed: 0, stuck: 0, jump: 0 };
  const still = crowd.map(() => 0);
  const near = crowd.map(() => false);
  for (let frame = 0; frame < seconds * 60; frame += 1) {
    move(player, crowd, frame);
    crowd.forEach((walker, i) => {
      const { x, z } = walker;
      stepWalker(arena, walker, 1 / 60, player, WALK_TUNING[level], crowd, random);
      out.jump = Math.max(out.jump, Math.hypot(walker.x - x, walker.z - z));
      assert.ok(!isInBlock(walker) && nodeNear(nav, walker.x, walker.y, walker.z) >= 0, `bot ${i} in a block at ${walker.x}, ${walker.z}`);
      still[i] = walker.faceMove && walker.speed < 0.5 ? still[i] + 1 / 60 : 0;
      out.stuck = Math.max(out.stuck, still[i]);
      if (Math.abs(walker.y - player.y) > 1.7) return;
      const gap = Math.hypot(walker.x - player.x, walker.z - player.z);
      out.nearest = Math.min(out.nearest, gap);
      if (gap < 0.5) out.close += 1 / 60;
      if (gap < 2 && !near[i]) out.passed += 1;
      near[i] = gap < (near[i] ? 3 : 2);
    });
  }
  return out;
}

for (const [where, ...at] of [
  ["the tunnel", 0, 0, 0], ["its mouth, beside the middle", 0.5, 0, 5], ["before the court", 0, 0, 12.5], ["the west yard", -20, 0, 1],
  ["the door of the west shed", -27.8, 0, 16.5], ["the deck beside the pumps", 0, 2.4, -3], ["the steps", -12, 1.2, 2.5], ["a pan", -10, PAN_Y, -16],
]) {
  test(`bots go round a player who stands in ${where}`, () => {
    for (const level of ["easy", "hard"]) {
      const out = walkPast(playerAt(...at), 240, undefined, level);
      const say = `${where}, ${level}: ${JSON.stringify(out)}`;
      assert.ok(out.nearest > 0.68, say);
      assert.ok(out.passed > 1, say);
      assert.ok(out.stuck < 3, say);
      assert.ok(out.jump < 8.5 / 60, say);
    }
  });
}

test("a player who steps from side to side in the tunnel does not hold a bot beside him", () => {
  for (const level of ["normal", "hard"]) {
    const from = [];
    let longest = 0;
    walkPast(playerAt(0, 0, 0), 900, (player, crowd, frame) => {
      player.x = 0.72 * Math.sin(frame / 15);
      player.vx = 2.88 * Math.cos(frame / 15);
      crowd.forEach(({ x, z, mind }, i) => {
        if (!from[i] || mind.wait > 0 || Math.hypot(x - from[i].x, z - from[i].z) > 1.5) from[i] = { x, z, since: frame };
        longest = Math.max(longest, (frame - from[i].since) / 60);
      });
    }, level);
    assert.ok(longest < 5, `${level}: ${longest} s`);
  }
});

test("bots make way for a player who runs at them", () => {
  const PACE = 8.6;
  let after = 0;
  const out = walkPast(playerAt(-20, 0, 0), 240, (player, crowd, frame) => {
    if (frame % 240 === 0) after = (after + 1) % crowd.length;
    const { x, z } = crowd[after];
    const way = Math.hypot(x - player.x, z - player.z);
    player.vx = player.vz = 0;
    if (way < 0.4) return;
    const toX = player.x + ((x - player.x) / way) * 0.5;
    const toZ = player.z + ((z - player.z) / way) * 0.5;
    if (!isStraight(nav, player.x, player.y, player.z, toX, toZ)) {
      // He is held up by a wall: over to the next one.
      const next = nodeNear(nav, crowd[after].x + 6, crowd[after].y, crowd[after].z);
      if (next >= 0) Object.assign(player, { x: nav.x[next], y: nav.y[next], z: nav.z[next] });
      return;
    }
    player.vx = ((x - player.x) / way) * PACE;
    player.vz = ((z - player.z) / way) * PACE;
    player.x += player.vx / 60;
    player.z += player.vz / 60;
    player.y = nav.y[nodeNear(nav, player.x, player.y, player.z)];
  });
  const say = JSON.stringify(out);
  assert.ok(out.jump < 9.6 / 60, say);
  assert.ok(out.stuck < 3, say);
  // A bot with its back to a wall has nowhere to go: he may run into that one.
  assert.ok(out.close < 240 * 0.04, say);
});

test("a run on Saltern starts with the bots spread over the map, out of the player's sight, and they fall and come back apart", () => {
  const bots = createSalternBots();
  const targets = createSalternTargets(PRACTICE_MAPS.range.targets).filter(({ kind }) => kind === "bot");
  assert.equal(targets.length, 8);
  assert.deepEqual([...new Set(targets.map(({ respawnMs }) => respawnMs))], [2500], "all of them are away as long");
  // The last ones first: neither the order nor an empty crowd may matter.
  const made = targets.toReversed().map((target) => bots.make(target));
  const [px, py, pz] = PRACTICE_MAPS.saltern.playerSpawn.position;
  const check = (when, apart) => made.forEach((bot, i) => {
    assert.ok(!isInBlock(bot) && nodeIn(nav, bot.x, bot.y, bot.z, 0.05) >= 0, `${when}: ${bot.x}, ${bot.z} is no place`);
    for (const h of [0.3, 1.3, 1.7]) assert.ok(!isInSight(world, px, py + 1.6, pz, bot.x, bot.y + h, bot.z), `${when}: ${bot.x}, ${bot.z} is seen`);
    for (const other of made.slice(i + 1)) assert.ok(Math.hypot(bot.x - other.x, bot.z - other.z) > apart, `${when}: ${bot.x}, ${bot.z} and ${other.x}, ${other.z}`);
  });
  check("made", 8);
  bots.crowd.push(...made);
  bots.restart();
  check("started", 8);
  // All shot down at once.
  for (const bot of made) bots.respawn(bot, { x: px, y: py + 1.6, z: pz }, null);
  check("back", 1.5);
});
