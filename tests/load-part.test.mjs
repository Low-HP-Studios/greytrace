// Files of the game that do not come: a second try, one load for all who ask, and a name for what is lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { getLostParts, loadPart, readImport, subscribeLostParts } = await loadModule("/src/parts/load-part.ts");

test("a file that comes at the second try is not lost, and it is asked for once for all", async () => {
  let asked = 0;
  const load = async () => {
    asked += 1;
    if (asked === 1) throw new Error("no line");
    return "here";
  };
  const [one, two] = await Promise.all([loadPart("pages", load, 1), loadPart("pages", load, 1)]);
  assert.deepEqual([one, two, asked], ["here", "here", 2]);
  assert.deepEqual(getLostParts(), []);
});

test("one that never comes is named, and is there again when a later try brings it", async () => {
  let works = false;
  let told = 0;
  const stop = subscribeLostParts(() => { told += 1; });
  const load = async () => {
    if (!works) throw new Error("no line");
    return 7;
  };
  await assert.rejects(loadPart("buttons", load, 1), /no line/);
  assert.deepEqual(getLostParts(), ["buttons"]);
  works = true;
  assert.equal(await loadPart("buttons", load, 1), 7);
  assert.deepEqual(getLostParts(), []);
  assert.equal(told, 2);
  stop();
});

test("the place of a file is read out of the bundled function", () => {
  assert.equal(readImport(() => import("./pages-1a2b.js"), "https://x.test/assets/App.js"), "https://x.test/assets/pages-1a2b.js");
  assert.equal(readImport(async () => 1, "https://x.test/"), null);
});
