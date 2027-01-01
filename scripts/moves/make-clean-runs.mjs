// node scripts/moves/make-clean-runs.mjs: plays each movement map once, cleanly and as a good hand
// would, and writes the run down (src/sim/maps/moves/clean-runs.json): the ghost "Clean run", the line of the
// way on the page, and what "Most time is left in" goes by. Run it again when a map, its version, MOVES_RULES or a
// number of the movement changes; tests/moves-ghost.test.mjs says so.
import { writeFile } from "node:fs/promises";
import { closeLoader, loadModule } from "../load-module.mjs";
import { playCleanly, roundSplits } from "./clean-run.mjs";

const { MOVEMENT_MAPS } = await loadModule("/src/sim/maps/moves/index.ts");
const { MOVES_RULES } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const TRIES = 40;

const runs = {};
for (const map of MOVEMENT_MAPS) {
  let best = null;
  for (let seed = 1; seed <= TRIES; seed += 1) {
    const run = playCleanly(map, seed);
    if (run.done && run.falls === 0 && (!best || run.timeS < best.run.timeS)) best = { seed, run };
  }
  if (!best) throw new Error(`${map.name}: no clean run in ${TRIES} tries`);
  const splitsS = roundSplits(best.run.splits);
  runs[map.id] = { map: map.version, rules: MOVES_RULES, seed: best.seed, splitsS, path: best.run.path.encode() };
  console.log(`${map.name}: ${splitsS.at(-1)} s, ${runs[map.id].path.length} letters`);
}
const file = new URL("../../src/sim/maps/moves/clean-runs.json", import.meta.url);
await writeFile(file, `${JSON.stringify(runs, null, 1)}\n`);
await closeLoader();
