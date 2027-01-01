// pnpm test [name]: runs tests/*.test.mjs with Node's own test runner, all in
// this process so they share one module loader.
// pnpm test --part=2/4: the second of four parts of about the same length, for
// several processes or machines side by side; together they are all files.
// A test that takes longer than TEST_LIMIT_MS fails; the whole run is stopped
// after RUN_LIMIT_MS, also when a test never gives the thread back.
// A beforeEach or afterEach outside a describe() runs for the tests of every file.
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { closeLoader } from "./load-module.mjs";

const TEST_LIMIT_MS = 20_000;
const RUN_LIMIT_MS = 240_000;

const [, part, parts] = process.argv[2]?.match(/^--part=(\d+)\/(\d+)$/) ?? [];
const filter = part ? "" : process.argv[2] ?? "";
/** These play whole runs of the body or the hands: about eight times as long for their size. */
const LONG = /claw|knife|trick|movement-lab|live-maps|map-walk|punch|parkour|footing|third-camera|moves/;
const folder = fileURLToPath(new URL("../tests/", import.meta.url));
let files = (await readdir(folder))
  .filter((name) => name.endsWith(".test.mjs") && name.includes(filter))
  .sort()
  .map((name) => path.join(folder, name));
if (part) files = await takePart(files, Number(part), Number(parts));
if (files.length === 0) throw new Error(`No tests match "${filter}"`);

/** The longest file goes to whoever has the least so far. */
async function takePart(all, wanted, count) {
  const sized = await Promise.all(all.map(async (file) => {
    const { size } = await stat(file);
    return { file, cost: LONG.test(path.basename(file)) ? size * 8 : size };
  }));
  sized.sort((a, b) => b.cost - a.cost);
  const bins = Array.from({ length: count }, () => ({ cost: 0, files: [] }));
  for (const { file, cost } of sized) {
    const bin = bins.reduce((best, next) => (next.cost < best.cost ? next : best));
    bin.cost += cost;
    bin.files.push(file);
  }
  return bins[wanted - 1]?.files.sort() ?? [];
}

new Worker(
  `setTimeout(() => {
    require("node:fs").writeSync(2, "\\nTests stopped: not done after ${RUN_LIMIT_MS / 1000} s\\n");
    process.kill(process.pid);
  }, ${RUN_LIMIT_MS})`,
  { eval: true },
).unref();

run({ files, isolation: "none", timeout: TEST_LIMIT_MS })
  .on("test:fail", () => { process.exitCode = 1; })
  .on("end", () => void closeLoader())
  .compose(spec)
  .pipe(process.stdout);
