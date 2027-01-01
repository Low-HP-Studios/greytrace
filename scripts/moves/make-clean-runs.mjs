// node scripts/moves/make-clean-runs.mjs: plays each movement map once, cleanly and as a good hand
// would, and writes the run down for the ghost "Maker" and the split bar (src/sim/maps/moves/clean-runs.json).
// Run it again when a map, its version, MOVES_RULES or a number of the movement changes; tests/moves-ghost.test.mjs says so.
import { writeFile } from "node:fs/promises";
import { closeLoader, loadModule } from "../load-module.mjs";
import { playMap } from "../../tests/moves-player.mjs";
import { INLET_FAST, STANDPIPE_ROUTE } from "../../tests/moves-routes.mjs";

const { MOVEMENT_MAPS } = await loadModule("/src/sim/maps/moves/index.ts");
const { MOVES_RULES } = await loadModule("/src/sim/maps/moves/moves-run.ts");

const ROUTES = { inlet: INLET_FAST, standpipe: STANDPIPE_ROUTE };
/** Presses a little early or late, a look a little off, and a view that turns as fast as a wrist. */
const HAND = { press: 0.012, look: 0.8, turn: 420 };
const TRIES = 40;

const runs = {};
for (const map of MOVEMENT_MAPS) {
  let best = null;
  for (let seed = 1; seed <= TRIES; seed += 1) {
    const run = playMap(map, ROUTES[map.id], { seed, hand: HAND, maxS: 60, tries: 1 });
    if (run.done && run.falls === 0 && (!best || run.timeS < best.timeS)) best = run;
  }
  if (!best) throw new Error(`${map.name}: no clean run in ${TRIES} tries`);
  const splitsS = best.splits.map((s) => Math.round(s * 1000) / 1000);
  runs[map.id] = { map: map.version, rules: MOVES_RULES, splitsS, path: best.path.encode() };
  console.log(`${map.name}: ${splitsS.at(-1)} s, ${runs[map.id].path.length} letters`);
}
const file = new URL("../../src/sim/maps/moves/clean-runs.json", import.meta.url);
await writeFile(file, `${JSON.stringify(runs, null, 1)}\n`);
await closeLoader();
