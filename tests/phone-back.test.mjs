// The page around the game on a phone: going back by accident, and the light of the screen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { answerBack, BackSteps, SAME_BACK_MS, STEPS } = await loadModule("/src/game/phone/back-steps.ts");
const { ScreenLight } = await loadModule("/src/game/phone/wake-lock.ts");
const { MENU_SESSION } = await loadModule("/src/game/session.ts");

/** A browser's history on the site; `go` arrives later, as in a browser. */
function makeBrowser(state = null) {
  const entries = [state];
  let at = 0;
  let onPop = () => {};
  const waiting = [];
  return {
    get state() { return entries[at]; },
    get at() { return at; },
    get length() { return entries.length; },
    pushState(next) { entries.splice(at + 1); entries.push(next); at += 1; },
    go(by) { waiting.push(by); },
    listen(listener) { onPop = listener; },
    /** The player goes back. Out of the site: null. */
    back(by = 1) {
      if (at - by < 0) return null;
      at -= by;
      onPop(entries[at]);
      return at;
    },
    arrive() { for (const by of waiting.splice(0)) { at += by; onPop(entries[at]); } },
  };
}

const playing = (overlay, by = "touch") => ({ ...MENU_SESSION, phase: "playing", overlay, by });

test("what a back means", () => {
  assert.equal(answerBack(MENU_SESSION), "none");
  assert.equal(answerBack(playing("none")), "pause");
  assert.equal(answerBack(playing("needsMouse", "mouse")), "pause");
  assert.equal(answerBack(playing("guns")), "resume");
  assert.equal(answerBack(playing("guns", "pad")), "resume");
  assert.equal(answerBack(playing("guns", "mouse")), "none");
  assert.equal(answerBack(playing("pause")), "menu");
});

test("the first back pauses, the second leads to the menu, and the page never leaves the site before", () => {
  const browser = makeBrowser();
  let backs = 0;
  const steps = new BackSteps(browser, () => { backs += 1; });
  browser.listen((state) => steps.popped(state));
  steps.fill();
  steps.fill();
  assert.equal(browser.at, STEPS, "no more steps, however often he taps");
  assert.equal(browser.back(), STEPS - 1);
  assert.equal(browser.back(), STEPS - 2);
  assert.equal(backs, 2);
  // In the menu again: nothing of ours is left.
  steps.clear();
  browser.arrive();
  assert.equal(browser.back(), null);
  // The next Play.
  steps.fill();
  assert.deepEqual([browser.at, browser.length], [STEPS, STEPS + 1]);
});

test("two swipes at once in the pause do not end the run", () => {
  assert.equal(answerBack(playing("pause"), 80), "none");
  assert.equal(answerBack(playing("pause"), SAME_BACK_MS), "menu");
  // They may still pause or close the rack.
  assert.equal(answerBack(playing("none"), 80), "pause");
  assert.equal(answerBack(playing("guns"), 80), "resume");
  // Settings over the pause and four swipes: he is still on the page.
  const browser = makeBrowser();
  const steps = new BackSteps(browser, () => {});
  browser.listen((state) => steps.popped(state));
  steps.fill();
  for (let swipe = 0; swipe < 4; swipe += 1) assert.notEqual(browser.back(), null);
});

test("a window over the menu has steps for as long as it is there, and Play goes on with them", () => {
  const browser = makeBrowser();
  let isOpen = true;
  const steps = new BackSteps(browser, () => {
    isOpen = false;
    steps.clear();
  });
  browser.listen((state) => steps.popped(state));
  steps.fill();
  browser.back();
  assert.equal(isOpen, false);
  browser.arrive();
  assert.equal(browser.at, 0, "the next back leaves the site");
  steps.fill();
  steps.fill();
  assert.equal(browser.at, STEPS);
});

test("a touch after a back puts the step back", () => {
  const browser = makeBrowser();
  const steps = new BackSteps(browser, () => {});
  browser.listen((state) => steps.popped(state));
  steps.fill();
  for (let round = 0; round < 5; round += 1) {
    browser.back();
    steps.fill();
    assert.equal(browser.at, STEPS);
  }
  assert.equal(browser.length, STEPS + 1, "the history does not grow");
});

test("back to the menu by a button takes the steps away without an answer, also when Play follows at once", () => {
  const browser = makeBrowser();
  let backs = 0;
  const steps = new BackSteps(browser, () => { backs += 1; });
  browser.listen((state) => steps.popped(state));
  steps.fill();
  steps.clear();
  steps.fill();
  assert.equal(browser.at, STEPS, "the browser is still on its way");
  browser.arrive();
  assert.equal(browser.at, STEPS);
  assert.equal(backs, 0);
  steps.clear();
  browser.arrive();
  assert.equal(browser.at, 0);
});

test("after a reload the steps of before still count", () => {
  const browser = makeBrowser({ greytraceStep: STEPS });
  const steps = new BackSteps(browser, () => {});
  steps.fill();
  assert.equal(browser.length, 1);
  for (const strange of [undefined, "2", { greytraceStep: "x" }, { greytraceStep: -1 }]) {
    const other = makeBrowser(strange);
    new BackSteps(other, () => {}).fill();
    assert.equal(other.at, STEPS);
  }
});

test("the screen stays on while he plays, and a lock that comes too late is let go", async () => {
  const locks = [];
  let answer;
  const light = new ScreenLight(() => new Promise((resolve) => {
    const lock = { released: false, release: async () => { lock.released = true; } };
    answer = () => { locks.push(lock); resolve(lock); };
  }));
  const settle = () => new Promise((resolve) => { setImmediate(resolve); });
  light.want(true);
  light.want(true);
  answer();
  await settle();
  assert.equal(locks.length, 1);
  light.want(true);
  assert.equal(locks[0].released, false);
  light.want(false);
  assert.equal(locks[0].released, true);
  light.want(true);
  light.want(false);
  answer();
  await settle();
  assert.equal(locks[1].released, true);
  // The browser took it away with the page.
  light.want(true);
  answer();
  await settle();
  locks[2].released = true;
  light.want(true);
  answer();
  await settle();
  assert.equal(locks.length, 4);
  // None at all, or a no: nothing breaks.
  for (const none of [() => undefined, () => Promise.reject(new Error("no"))]) {
    const dark = new ScreenLight(none);
    dark.want(true);
    await settle();
    dark.want(false);
  }
});
