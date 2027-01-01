// pnpm lab [id] [--json] [--hz n] [--all]: plays the movement lab in Node with
// the game's own movement core. Exit code 1 when a station fails.
// With an id it also prints what happened in the run, as events.
// --all adds the sweeps of tests/movement-lab-sweeps.mjs, thousands of runs at
// every obstacle, late bounces, key presses, other speeds, and those of
// tests/live-maps-sweeps.mjs, which try to get out of the maps of the game, and
// of tests/moves-sweeps.mjs, which play the movement maps and look for easier ways.
import { closeLoader, loadModule } from "./load-module.mjs";

const args = process.argv.slice(2);
const hzAt = args.indexOf("--hz");
const hz = hzAt >= 0 ? Number(args.splice(hzAt, 2)[1]) : undefined;
const id = args.find((arg) => !arg.startsWith("--"));
const json = args.includes("--json");

const { LAB_STATIONS, LAB_WORLD, getLabStation } = await loadModule("/src/sim/movement/lab.ts");
const { play } = await loadModule("/src/sim/movement/lab-run.ts");

const stations = id ? [getLabStation(id)] : LAB_STATIONS;
if (!stations[0]) {
  console.error(`No station "${id}". There are: ${LAB_STATIONS.map((station) => station.id).join(" ")}`);
  await closeLoader();
  process.exit(2);
}

const results = [];
for (const station of stations) {
  const runs = station.tries.map((entry) => play(LAB_WORLD, entry, { hz }));
  const { pass, text } = station.check(runs);
  results.push({ id: station.id, label: station.label, pass, text });
  if (json) continue;
  console.log(pass ? "pass" : "FAIL", station.id.padEnd(4), station.label.padEnd(50), text);
  if (!id) continue;
  for (const [i, run] of runs.entries()) {
    if (runs.length > 1) console.log(`  run ${i + 1}`);
    for (const { t, type, speed, y, z, ...more } of run.events) {
      const said = Object.entries(more)
        .filter(([key, value]) => value && !["atMs", "x"].includes(key) && !(key === "cause" && type !== "overStarted") && value !== -1)
        .map(([key, value]) => `${key} ${typeof value === "number" ? +value.toFixed(2) : value}`);
      console.log(`  ${t.toFixed(3)} s  ${type.padEnd(13)} speed ${speed.toFixed(1)}  y ${y.toFixed(2)}  z ${z.toFixed(2)}  ${said.join(", ")}`);
    }
  }
}
if (args.includes("--all")) {
  const { SWEEPS } = await import("../tests/movement-lab-sweeps.mjs");
  const { LIVE_SWEEPS } = await import("../tests/live-maps-sweeps.mjs");
  const { MOVES_SWEEPS } = await import("../tests/moves-sweeps.mjs");
  for (const { name, run } of [...SWEEPS, ...LIVE_SWEEPS, ...MOVES_SWEEPS]) {
    const { pass, lines } = run();
    results.push({ id: "sweep", label: name, pass, text: lines.at(-1) });
    if (!json) console.log(`${pass ? "pass" : "FAIL"} ${name}\n${lines.map((line) => `  ${line}`).join("\n")}`);
  }
}
const failed = results.filter(({ pass }) => !pass).length;
if (json) console.log(JSON.stringify(results, null, 1));
else console.log(`${results.length - failed} of ${results.length} pass`);
process.exitCode = failed ? 1 : 0;
await closeLoader();
