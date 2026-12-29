// What a phone's own pages go by: which words stand there, the tabs of its settings, and a file that does not come.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { loadForPhone } = await loadModule("/src/game/phone/load-for-phone.ts");
const { closeByBack, closeOnBack, hasWindows, watchWindows } = await loadModule("/src/game/phone/close-on-back.ts");
const { getPhoneTabs } = await loadModule("/src/game/settings/settings-constants.ts");
const { LAB_STOPS, LAB_TOUCH_WORDS } = await loadModule("/src/game/scene/lab/lab-layout.ts");

const GUN = "/assets/weapons/gt_wpn_arc.glb";
const SMALL = "/assets/phone/weapons/gt_wpn_arc.glb";

/** A line on which these files cannot be had. */
function makeLine(...missing) {
  const asked = [];
  let told = 0;
  return {
    asked,
    get told() { return told; },
    say: () => { told += 1; },
    load: async (url) => {
      asked.push(url);
      if (missing.includes(url)) throw new Error("gone");
      return url;
    },
  };
}

describe("a file on a phone", () => {
  test("is the small one, asked for once", async () => {
    const line = makeLine();
    assert.equal(await loadForPhone(GUN, line.load, true, line.say), SMALL);
    assert.deepEqual(line.asked, [SMALL]);
    assert.equal(line.told, 0);
  });
  test("is the PC's when the small one does not come, without a word", async () => {
    const line = makeLine(SMALL);
    assert.equal(await loadForPhone(GUN, line.load, true, line.say), GUN);
    assert.equal(line.told, 0);
  });
  test("that cannot be had at all is said once, after one try each", async () => {
    const line = makeLine(SMALL, GUN);
    assert.equal(await loadForPhone(GUN, line.load, true, line.say), null);
    assert.deepEqual(line.asked, [SMALL, GUN]);
    assert.equal(line.told, 1);
    const other = makeLine("/assets/unknown.glb");
    await loadForPhone("/assets/unknown.glb", other.load, true, other.say);
    assert.equal(other.asked.length, 1);
  });
  test("on a PC is one try, and fails as it always did", async () => {
    const line = makeLine(GUN);
    await assert.rejects(loadForPhone(GUN, line.load, false, line.say), /gone/);
    assert.deepEqual(line.asked, [GUN]);
    assert.equal(line.told, 0);
  });
});

test("a back closes the window over the pause, once and only while it is there", () => {
  let closed = 0;
  assert.equal(closeByBack(), false);
  const gone = closeOnBack(() => { closed += 1; });
  assert.equal(closeByBack(), true);
  assert.equal(closed, 1);
  gone();
  assert.equal(closeByBack(), false);
  // An older window that goes late takes nothing away from the newer one.
  const first = closeOnBack(() => {});
  const second = closeOnBack(() => {});
  first();
  assert.equal(closeByBack(), true);
  second();
});

test("windows over each other close from the top, and the last one says that it went", async () => {
  const told = [];
  watchWindows({ opened: () => told.push("opened"), lastClosed: () => told.push("closed") });
  const settle = () => new Promise((resolve) => { setImmediate(resolve); });
  const order = [];
  const settings = closeOnBack(() => order.push("settings"));
  let editor = closeOnBack(() => order.push("editor"));
  closeByBack();
  editor();
  await settle();
  assert.deepEqual([told.splice(0), order, hasWindows()], [["opened", "opened"], ["editor"], true]);
  // An effect that runs anew is no end.
  editor = closeOnBack(() => {});
  editor();
  settings();
  const anew = closeOnBack(() => {});
  await settle();
  assert.ok(!told.includes("closed"));
  anew();
  await settle();
  assert.deepEqual([told.at(-1), told.filter((what) => what === "closed").length, hasWindows()], ["closed", 1, false]);
  watchWindows(null);
});

test("the tabs of a phone: mouse speed is there only with a mouse", () => {
  const ids = (hasKeys) => getPhoneTabs(hasKeys).map(({ id }) => id);
  // Touch stands before it while play by touch is open; here it is closed.
  assert.equal(ids(false)[0], "audio");
  assert.ok(!ids(false).includes("sensitivity"));
  assert.ok(ids(true).includes("sensitivity"));
  assert.equal(new Set(ids(true)).size, ids(true).length);
});

test("a sign for fingers names no key and only buttons that are on the glass", () => {
  for (const { number, lines, touchLines } of LAB_STOPS) {
    const shown = touchLines ?? lines;
    for (const line of shown) {
      assert.doesNotMatch(line, /\b(key|wheel|mouse|click|esc)\b/i, `sign ${number}: ${line}`);
      for (const [, action] of line.matchAll(/\[(\w+)\]/g)) assert.ok(LAB_TOUCH_WORDS[action], `sign ${number}: ${action}`);
    }
    assert.ok(shown.length <= 3, `sign ${number}`);
  }
});
