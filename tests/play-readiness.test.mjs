import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

let holdPlay, isReadyForPlay, whenReadyForPlay;

/** Whether `promise` has ended by now. */
const hasEnded = async (promise) => {
  let ended = false;
  void promise.then(() => (ended = true));
  await new Promise((resolve) => setTimeout(resolve, 5));
  return ended;
};

describe("play waits for what was picked in the menu", () => {
  const hadWindow = "window" in globalThis;

  before(async () => {
    if (!hadWindow) globalThis.window = { setTimeout, clearTimeout };
    ({ holdPlay, isReadyForPlay, whenReadyForPlay } = await loadModule("/src/game/scene/play-readiness.ts"));
  });
  after(() => {
    if (!hadWindow) delete globalThis.window;
  });

  it("starts at once when nothing was picked", async () => {
    assert.equal(isReadyForPlay(), true);
    assert.equal(await hasEnded(whenReadyForPlay(60_000)), true);
  });

  it("waits for the last of several", async () => {
    const gun = holdPlay();
    const body = holdPlay();
    const wait = whenReadyForPlay(60_000);
    gun();
    gun();
    assert.equal(isReadyForPlay(), false, "a hold let go twice must not free another one");
    assert.equal(await hasEnded(wait), false);
    body();
    assert.equal(await hasEnded(wait), true);
    assert.equal(isReadyForPlay(), true);
  });

  it("goes on waiting when the end of one job is the start of the next", async () => {
    const loading = holdPlay();
    const wait = whenReadyForPlay(60_000);
    loading();
    const compiling = holdPlay();
    assert.equal(await hasEnded(wait), false);
    compiling();
    assert.equal(await hasEnded(wait), true);
  });

  it("keeps nobody out for longer than the limit", async () => {
    const slowDownload = holdPlay();
    const started = performance.now();
    await whenReadyForPlay(40);
    assert.ok(performance.now() - started >= 30);
    assert.equal(isReadyForPlay(), false);
    slowDownload();
  });
});
