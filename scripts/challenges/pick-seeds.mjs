// node scripts/challenges/pick-seeds.mjs
// Works out how hard a challenge is with each of 200 seeds, by a player who is always
// equally quick, and names the 12 that lie nearest the middle: so a score says something
// about the player and not about the seed. Put them into src/game/challenges/challenges.ts,
// and run it again when the order of First shot, the bots, the drones or the cover change.
// A changed list changes the runs: raise `rules` of that challenge if it is by much.
import { pathToFileURL } from "node:url";
import { closeLoader, loadModule } from "../load-module.mjs";

const { CHALLENGES, RUN_SECONDS, RUN_RESPAWN_MS } = await loadModule("/src/game/challenges/challenges.ts");
const { FirstShotOrder } = await loadModule("/src/game/challenges/first-shot.ts");
const { createRandom, hashSeed } = await loadModule("/src/sim/random.ts");
const brain = await loadModule("/src/game/scene/playground/bot-brain.ts");
const drones = await loadModule("/src/game/scene/playground/drone-flight.ts");
const { BOT_ARENA, BOT_ARENA_COVER, BOT_PAD, DRONE_PAD, PLAYGROUND_BOTS, PLAYGROUND_DRONES } =
  await loadModule("/src/game/scene/playground/layout.ts");
const { BOT_DIFFICULTIES } = await loadModule("/src/game/scene/playground/playground-store.ts");

const TRIED = 200;
const PICKED = 12;
const FPS = 60;
const EYE = 1.6;

/** First shot: how far the view turns for how small a target, in bits, over the first 25. */
function firstShot(seed) {
  const order = new FirstShotOrder(seed);
  let last = order.next();
  let bits = 0;
  for (let i = 0; i < 24; i += 1) {
    const next = order.next();
    const width = ((0.45 / next.metres) * 180) / Math.PI;
    bits += Math.log2(1 + Math.abs(next.degrees - last.degrees) / width);
    last = next;
  }
  return { hard: bits / 24 };
}

const boxes = BOT_ARENA_COVER.flatMap(({ volumes }) => volumes)
  .map(({ center, size }) => center.map((middle, axis) => [middle - size[axis] / 2, middle + size[axis] / 2]));

/** Whether nothing stands between the player and this place. */
function isSeen(eye, to) {
  return !boxes.some((box) => {
    let from = 0;
    let until = 1;
    for (let axis = 0; axis < 3; axis += 1) {
      const way = to[axis] - eye[axis];
      if (Math.abs(way) < 1e-9) {
        if (eye[axis] < box[axis][0] || eye[axis] > box[axis][1]) return false;
        continue;
      }
      const a = (box[axis][0] - eye[axis]) / way;
      const b = (box[axis][1] - eye[axis]) / way;
      from = Math.max(from, Math.min(a, b));
      until = Math.min(until, Math.max(a, b));
    }
    return from <= until;
  });
}

/** Bots: kills of a player who needs 0.9 s of clear sight for one, more for quicker and further ones. */
function bots({ cast, pattern }, seed) {
  const eye = [BOT_PAD[0], EYE, BOT_PAD[1]];
  const indexes = cast.map((id) => PLAYGROUND_BOTS.findIndex((bot) => bot.id === id));
  const lives = cast.map(() => 0);
  const back = cast.map(() => 0);
  const sims = [];
  const randoms = indexes.map((index) => createRandom(hashSeed(seed, index, 0)));
  for (const random of randoms) {
    const at = brain.pickBotSpawn(BOT_ARENA.roam, sims, 5, { x: 0, z: 0 }, random);
    const sim = brain.createBotSim(pattern, at.x, at.z, 0, createRandom(0));
    brain.resetBotSimForRun(sim, at.x, at.z, random);
    sims.push(sim);
  }
  let work = 0;
  let kills = 0;
  let aimedAt = 0;
  for (let frame = 0; frame < RUN_SECONDS * FPS; frame += 1) {
    const clear = sims.map((sim, i) => {
      if (back[i] > 0) {
        back[i] -= 1 / FPS;
        if (back[i] > 0) return false;
        lives[i] += 1;
        randoms[i] = createRandom(hashSeed(seed, indexes[i], lives[i]));
        const others = sims.filter((other) => other !== sim);
        const at = brain.pickBotSpawn(BOT_ARENA.roam, others, 5, { x: 0, z: 0 }, randoms[i]);
        brain.resetBotSimForRun(sim, at.x, at.z, randoms[i]);
        return false;
      }
      brain.stepBotSim(sim, 1 / FPS, ...BOT_PAD, 1, BOT_ARENA.roam, BOT_DIFFICULTIES.normal.tuning, sims, randoms[i]);
      return isSeen(eye, [sim.x, sim.crouch ? 1 : 1.45, sim.z]);
    });
    if (!clear[aimedAt]) {
      const next = clear.indexOf(true);
      if (next < 0) continue;
      aimedAt = next;
      work = -0.25;
    }
    const sim = sims[aimedAt];
    const metres = Math.hypot(sim.x - eye[0], sim.z - eye[2]);
    const across = Math.abs(sim.vx * (sim.z - eye[2]) - sim.vz * (sim.x - eye[0])) / metres;
    work += 1 / FPS / ((0.35 + across * 0.1) * (metres / 22));
    if (work < 1) continue;
    work = -0.25;
    kills += 1;
    back[aimedAt] = RUN_RESPAWN_MS / 1000;
  }
  return { hard: -kills - Math.max(0, work) };
}

/**
 * Drones: kills of a player who always goes to the nearest one there is, turns to it
 * (longer for a further turn and a smaller drone) and sprays until it falls (longer
 * the further away and the quicker it goes across).
 */
function hunt({ cast, respawnMs }, seed) {
  const indexes = cast.map((id) => PLAYGROUND_DRONES.findIndex((drone) => drone.id === id));
  const flights = indexes.map((index) => {
    const random = createRandom(hashSeed(seed, index, 0));
    const sim = drones.createDroneSim(PLAYGROUND_DRONES[index], DRONE_PAD, random);
    drones.respawnDroneSim(sim, createRandom(hashSeed(seed, index, 0)));
    return { index, sim, life: 0, back: 0 };
  });
  const look = ({ sim }) => {
    const way = [sim.x - DRONE_PAD[0], sim.y - EYE, sim.z - DRONE_PAD[1]];
    const metres = Math.hypot(...way);
    return { metres, way: way.map((part) => part / metres) };
  };
  let view = [0, 0, -1];
  let on = null;
  let turning = 0;
  let work = 0;
  let kills = 0;
  for (let frame = 0; frame < RUN_SECONDS * FPS; frame += 1) {
    for (const drone of flights) {
      if (drone.back > 0) {
        drone.back -= 1 / FPS;
        if (drone.back > 0) continue;
        drone.life += 1;
        drones.respawnDroneSim(drone.sim, createRandom(hashSeed(seed, drone.index, drone.life)));
      }
      drones.stepDroneSim(drone.sim, 1 / FPS);
    }
    if (!on) {
      let turn = Infinity;
      for (const drone of flights) {
        if (drone.back > 0) continue;
        const { way } = look(drone);
        const angle = Math.acos(Math.min(1, way.reduce((sum, part, axis) => sum + part * view[axis], 0)));
        if (angle < turn) [on, turn] = [drone, angle];
      }
      if (!on) continue;
      turning = 0.12 + 0.09 * Math.log2(1 + turn / (0.3 / look(on).metres));
      work = 0;
    }
    const { metres, way } = look(on);
    view = way;
    if (turning > 0) {
      turning -= 1 / FPS;
      continue;
    }
    work += 1 / FPS / (0.32 * (0.6 + metres / 40 + Math.hypot(on.sim.vx, on.sim.vz) * 0.08));
    if (work < 1) continue;
    kills += 1;
    on.back = respawnMs / 1000;
    on = null;
  }
  return { hard: -kills - work };
}

/** Every tried seed with how hard it is, the ones nearest the middle first. */
export function rankSeeds(challenge) {
  const tried = Array.from({ length: TRIED }, (_, i) => {
    const seed = i + 1;
    if (challenge.cast.length === 0) return { seed, ...firstShot(seed) };
    return { seed, ...(challenge.area === "bots" ? bots(challenge, seed) : hunt(challenge, seed)) };
  });
  const sorted = tried.map(({ hard }) => hard).sort((a, b) => a - b);
  const middle = sorted[sorted.length >> 1];
  return tried
    .map((entry) => ({ ...entry, off: Math.abs(entry.hard - middle) / Math.abs(middle) }))
    .sort((a, b) => a.off - b.off || a.seed - b.seed);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const challenge of CHALLENGES) {
    const ranked = rankSeeds(challenge);
    const share = (value) => `${(value * 100).toFixed(1)}%`;
    console.log(`${challenge.id}: [${ranked.slice(0, PICKED).map(({ seed }) => seed).join(", ")}]`);
    console.log(
      `  off the middle: these at most ${share(ranked[PICKED - 1].off)}, half of all ${share(ranked[TRIED >> 1].off)}, all ${share(ranked.at(-1).off)}`,
    );
  }
  await closeLoader();
}
