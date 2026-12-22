// pnpm test [name]: runs tests/*.test.mjs with Node's own test runner, all in
// this process so they share one module loader.
// A beforeEach or afterEach outside a describe() runs for the tests of every file.
import { readdir } from "node:fs/promises";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";
import { closeLoader } from "./load-module.mjs";

const filter = process.argv[2] ?? "";
const folder = fileURLToPath(new URL("../tests/", import.meta.url));
const files = (await readdir(folder))
  .filter((name) => name.endsWith(".test.mjs") && name.includes(filter))
  .sort()
  .map((name) => path.join(folder, name));
if (files.length === 0) throw new Error(`No tests match "${filter}"`);

run({ files, isolation: "none" })
  .on("test:fail", () => { process.exitCode = 1; })
  .on("end", () => void closeLoader())
  .compose(spec)
  .pipe(process.stdout);
