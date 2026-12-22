// pnpm test [name]: runs tests/*.test.mjs with Node's own test runner, all in
// this process so they share one module loader.
// A test that takes longer than TEST_LIMIT_MS fails; the whole run is stopped
// after RUN_LIMIT_MS, also when a test never gives the thread back.
// A beforeEach or afterEach outside a describe() runs for the tests of every file.
import { readdir } from "node:fs/promises";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { closeLoader } from "./load-module.mjs";

const TEST_LIMIT_MS = 20_000;
const RUN_LIMIT_MS = 120_000;

const filter = process.argv[2] ?? "";
const folder = fileURLToPath(new URL("../tests/", import.meta.url));
const files = (await readdir(folder))
  .filter((name) => name.endsWith(".test.mjs") && name.includes(filter))
  .sort()
  .map((name) => path.join(folder, name));
if (files.length === 0) throw new Error(`No tests match "${filter}"`);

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
