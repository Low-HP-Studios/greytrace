// The long check of the movement maps (src/sim/maps/moves/), for `pnpm lab --all`: whether a hand gets
// through them, how much a press may be off, whether a leg of Standpipe has an easier way, and whether
// anybody gets out of the hall. moves.test.mjs plays a short form of the same. Each says pass and what it counted.
import { loadModule } from "../scripts/load-module.mjs";
import { fillInput, HZ, playMap, worldOf } from "./moves-player.mjs";
import { INLET_ROUTE, STANDPIPE_ROUTE } from "./moves-routes.mjs";
import { searchLeg } from "./moves-search.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MovesRun } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { MOVEMENT_MAPS } = await loadModule("/src/sim/maps/moves/index.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { createState, createInput, placeState } = await loadModule("/src/sim/movement/state.ts");
const { stepMovement } = await loadModule("/src/sim/movement/step.ts");
const { gapTo } = await loadModule("/src/sim/movement/world.ts");

const [INLET, STANDPIPE] = MOVEMENT_MAPS;
const ROUTES = { inlet: INLET_ROUTE, standpipe: STANDPIPE_ROUTE };

/**
 * The move each leg of Standpipe is made of: without it nobody gets past. Leg 4 is ways of going on from a
 * post, and a slide does for a hop there; leg 6 climbs. near: the door of leg 5.
 */
export const OWN_MOVES = [
  { leg: 1, without: ["slide"] }, { leg: 2, without: ["boost"] }, { leg: 3, without: ["kick", "highKick"] },
  { leg: 5, without: ["turn"], near: { minX: -13.3, maxX: -13, minZ: 4.2, maxZ: 6.8 } },
  { leg: 7, without: ["slide"] },
  // The thin wall's back is left out: a slide-jump over it, round in the air and a high kick off it gets there
  // too, but that is harder than the boost and takes longer.
  { leg: 8, without: ["boost"], near: { minX: 14.9, maxX: 15.6, minZ: -2.8, maxZ: -0.5 }, first: ["kick", "highKick"], noKickAt: { minX: 3.5, maxX: 16, minZ: -9, maxZ: -8.2 } },
  { leg: 8, without: ["boost"], noKickAt: { minX: 3.5, maxX: 16, minZ: -9, maxZ: -8.2 } },
  { leg: 8, without: ["kick", "highKick"] },
];

/** Three hands: how far off a press is (s), a look (degrees), and how fast the view turns (degrees a second). */
export const HANDS = {
  inlet: {
    beginner: { jog: true, pause: 0.7, hand: { press: 0.12, look: 5, turn: 260 } },
    practised: { pause: 0.15, hand: { press: 0.05, look: 2.5, turn: 600 } },
    good: { hand: { press: 0.022, look: 1, turn: 1000 } },
  },
  standpipe: {
    beginner: { pause: 0.7, hand: { press: 0.075, look: 3.5, turn: 420 } },
    practised: { pause: 0.15, hand: { press: 0.05, look: 2.5, turn: 600 } },
    good: { hand: { press: 0.022, look: 1, turn: 1000 } },
  },
};

/** What he has in his hands after so many runs: everybody gets there, and how long it takes. */
export function playHands(map, name, runs) {
  const played = Array.from({ length: runs }, (_, seed) => playMap(map, ROUTES[map.id], { ...HANDS[map.id][name], seed: seed + 1, maxS: 400 }));
  const times = played.filter(({ done }) => done).map(({ timeS }) => timeS).sort((a, b) => a - b);
  const at = (share) => times[Math.floor(times.length * share)] ?? Infinity;
  return { done: times.length, half: at(0.5), best: at(0.1), worst: at(0.9), falls: played.reduce((sum, { falls }) => sum + falls, 0) / runs };
}

/** How much one press alone may come too early and too late (ms), for every press of a route. */
export function pressWindows(map) {
  const route = ROUTES[map.id];
  const found = [];
  let gate = 0;
  route.forEach((step, i) => {
    gate = step.gate ?? gate;
    if (!step.jump && !step.a && !step.d) return;
    const from = gate;
    const gets = (ms) => playMap(map, route, { from, to: from + 1, tries: 1, maxS: 12, shift: { [i - 1]: ms / 1000 } }).done;
    const limit = (by) => {
      let ms = 0;
      while (Math.abs(ms) < 300 && gets(ms + by)) ms += by;
      return gets(0) ? ms : NaN;
    };
    found.push({ leg: map.gates[from + 1].name, early: -limit(-1000 / 60), late: limit(1000 / 60) });
  });
  return found;
}

/** Keys at random from every checkpoint. What may never be: outside the hall, over its walls, under the water. */
export function playAtRandom(map, runs, seed = 1) {
  const random = createRandom(seed);
  const world = worldOf(map);
  const bad = [];
  let top = -Infinity;
  for (let i = 0; i < runs; i += 1) {
    const state = createState();
    const input = createInput();
    input.freeHands = true;
    const run = new MovesRun(map);
    run.gate = i % (map.gates.length - 1);
    run.phase = "running";
    const { back } = map.gates[run.gate];
    placeState(state, back.x, back.y, back.z);
    let { yaw } = back;
    let keys = {};
    let before = {};
    for (let tick = 0; tick < 10 * HZ; tick += 1) {
      if (tick % 6 === 0 && random() < 0.35) {
        keys = { w: random() < 0.9, a: random() < 0.2, d: random() < 0.2, shift: true, crouch: random() < 0.25 };
        if (random() < 0.5) yaw += (random() - 0.5) * 150;
      }
      const k = { ...keys, tap: random() < 0.03, wheel: random() < 0.02 };
      fillInput(input, state, k, before, yaw);
      before = k;
      state.events.count = 0;
      run.beforeTick(state, input);
      stepMovement(world, state, input, 1 / HZ);
      run.afterTick(state, 1 / HZ);
      top = Math.max(top, state.y);
      const where = `${state.x.toFixed(1)}, ${state.y.toFixed(1)}, ${state.z.toFixed(1)}`;
      if (!Number.isFinite(state.x + state.y + state.z)) bad.push("not a number");
      else if (gapTo(map.hall, state.x, state.z) > -MOVE.radius + 1e-6) bad.push(`out of the hall at ${where}`);
      else if (state.y + MOVE.stand > map.hall.roofY) bad.push(`through the roof at ${where}`);
      else if (state.y < map.waterY) bad.push(`under the water at ${where}`);
      if (run.phase === "finished") run.askBack();
    }
  }
  return { bad, top };
}

/** Least time a press may be off at Standpipe, either way, and in all (ms). */
export const FAIR_MS = { oneWay: 30, all: 100 };

const s = (value) => value.toFixed(1);
export const MOVES_SWEEPS = [
  ...MOVEMENT_MAPS.map((map) => ({
    name: `${map.name}: three hands, 200 runs each`,
    run() {
      const lines = [];
      let pass = true;
      for (const name of Object.keys(HANDS[map.id])) {
        const { done, best, half, worst, falls } = playHands(map, name, 200);
        pass &&= done === 200;
        lines.push(`${name}: ${done} of 200 get there, half of them in ${s(half)} s (${s(best)} to ${s(worst)}), ${s(falls)} falls`);
      }
      return { pass, lines };
    },
  })),
  ...MOVEMENT_MAPS.map((map) => ({
    name: `${map.name}: how much a press may be off`,
    run() {
      const found = pressWindows(map);
      const pass = found.every(({ early, late }) => early >= FAIR_MS.oneWay && late >= FAIR_MS.oneWay && early + late >= FAIR_MS.all);
      return { pass, lines: found.map(({ leg, early, late }) => `${leg}: ${Math.round(early)} ms early to ${Math.round(late)} ms late`) };
    },
  })),
  {
    name: "Standpipe: no leg without its own move, 4 x 23,000 runs each",
    run() {
      const lines = [];
      let pass = true;
      for (const { leg, ...how } of OWN_MOVES) {
        let runs = 0;
        let done = 0;
        let nearest = Infinity;
        for (let seed = 1; seed <= 4; seed += 1) {
          const found = searchLeg(STANDPIPE, leg - 1, { ...how, seed, tries: 3000, rounds: 20 });
          runs += found.runs;
          done += found.done;
          nearest = Math.min(nearest, found.nearest);
        }
        pass &&= done === 0;
        lines.push(`leg ${leg} without ${how.without.join(" or ")}: ${done} of ${runs} got there, the best one ${nearest.toFixed(1)} m short`);
      }
      return { pass, lines };
    },
  },
  ...[INLET, STANDPIPE].map((map) => ({
    name: `${map.name}: nobody gets out of the hall, 3,000 runs with keys at random`,
    run() {
      const { bad, top } = playAtRandom(map, 3000);
      return { pass: bad.length === 0, lines: [...bad.slice(0, 5), `highest feet ${top.toFixed(1)} m, the roof is at ${map.hall.roofY}`] };
    },
  })),
];
