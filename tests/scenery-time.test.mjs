import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";
import { createRoot } from "@react-three/fiber";
import { createElement as h, Fragment } from "react";
import { loadModule } from "../scripts/load-module.mjs";

const { SceneryClock, sceneryTime, stepScenery } = await loadModule("/src/game/scene/scenery-time.ts");
const { SceneFramePacer } = await loadModule("/src/game/scene/runtime/FrameRateControl.tsx");

test("a long gap, as after a hidden tab, does not throw the clouds across the sky", () => {
  const before = sceneryTime.value;
  stepScenery(600);
  stepScenery(-600);
  const went = sceneryTime.value - before;
  assert.ok(went > 0 && went <= 0.1, `${went} s`);
});

describe("the scenery in a pause", () => {
  let real, queue, had, root, store;
  const drawNowRef = { current: null };

  const realSleep = () => new Promise((resolve) => setImmediate(resolve));
  /** Screen refreshes at 60 Hz; returns how the scenery went on in each. */
  const refresh = async (times) => {
    const steps = [];
    for (let i = 0; i < times; i += 1) {
      real += 1000 / 60;
      const before = sceneryTime.value;
      const due = queue;
      queue = new Map();
      for (const callback of due.values()) callback(real);
      steps.push(sceneryTime.value - before);
      await realSleep();
    }
    return steps;
  };
  /** As SceneCanvas does it: 0 draws every refresh by itself, anything else is paced. */
  const setCap = async (fps) => {
    await root.configure({
      gl: renderer, frameloop: fps > 0 ? "never" : "always", size: { width: 8, height: 8, top: 0, left: 0 }, dpr: 1,
    });
    store = root.render(h(Fragment, null, h(SceneFramePacer, { enabled: fps > 0, fps, drawNowRef }), h(SceneryClock)));
    for (let i = 0; i < 20; i += 1) await realSleep();
  };
  const renderer = {
    render() {}, setPixelRatio() {}, setSize() {}, dispose() {}, forceContextLoss() {}, renderLists: { dispose() {} },
    shadowMap: {}, xr: { addEventListener() {}, removeEventListener() {} }, domElement: {},
  };

  beforeEach(() => {
    real = 100_000;
    queue = new Map();
    let id = 0;
    mock.method(performance, "now", () => real);
    had = { window: globalThis.window, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
    globalThis.requestAnimationFrame = (callback) => { queue.set(id += 1, callback); return id; };
    globalThis.cancelAnimationFrame = (handle) => queue.delete(handle);
    globalThis.window = globalThis;
    root = createRoot({ addEventListener() {}, removeEventListener() {} });
  });
  afterEach(async () => {
    root.unmount();
    // React takes it down a little later, and still needs the window then.
    for (let i = 0; i < 20; i += 1) await realSleep();
    mock.restoreAll();
    globalThis.window = had.window;
    globalThis.requestAnimationFrame = had.raf;
    globalThis.cancelAnimationFrame = had.caf;
  });

  test("it runs on evenly when the way frames are paced changes, where the renderer's clock starts again", async () => {
    await setCap(0);
    await refresh(300);
    const clock = store.getState().clock;
    const played = clock.elapsedTime;
    const before = sceneryTime.value;
    assert.ok(played > 4.5, `played ${played} s`);
    const steps = [];
    await setCap(30);
    steps.push(...await refresh(60));
    assert.ok(clock.elapsedTime < 2, "the renderer's clock went back, which is why nothing in the scenery may read it");
    await setCap(0);
    steps.push(...await refresh(60));
    assert.ok(steps.every((step) => step >= 0 && step < 0.07), `steps ${Math.min(...steps)} to ${Math.max(...steps)} s`);
    assert.ok(Math.abs(sceneryTime.value - before - 2) < 0.1, `${sceneryTime.value - before} s in 2 s`);
  });
});
