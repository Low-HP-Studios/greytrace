// The timer of the graphics card's work, with a made-up card that is as strict with its queries as a browser.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { GpuFrameTimer } = await loadModule("/src/game/scene/runtime/gpu-frame-timer.ts");

function makeCard() {
  const card = { open: null, errors: [], begun: 0, drawn: 0 };
  const gl = {
    QUERY_RESULT_AVAILABLE: 1,
    QUERY_RESULT: 2,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }),
    createQuery: () => ({}),
    deleteQuery: () => undefined,
    beginQuery: (_target, query) => {
      if (card.open) card.errors.push("beginQuery: a query is already active");
      else card.open = query;
      card.begun += 1;
    },
    endQuery: () => {
      if (!card.open) card.errors.push("endQuery: no query is active");
      card.open = null;
    },
    getQueryParameter: (_query, what) => what === 1 ? true : 250_000,
    getParameter: () => false,
  };
  const renderer = { getContext: () => gl, renderBufferDirect: () => { card.drawn += 1; } };
  return { card, renderer, timer: new GpuFrameTimer(renderer) };
}

const draw = (renderer, times) => {
  for (let i = 0; i < times; i += 1) renderer.renderBufferDirect();
};

describe("the timer of the graphics card", () => {
  test("a sample of whole frames gives the work, piece by piece", () => {
    const { card, renderer, timer } = makeCard();
    for (let frame = 0; frame < 4; frame += 1) {
      timer.beginFrame(1000 + frame * 16);
      draw(renderer, 10);
      timer.endFrame();
    }
    assert.equal(timer.read(), 2.5);
    assert.deepEqual(card.errors, []);
    assert.equal(card.open, null);
  });

  test("what is drawn unseen between two frames of a sample leaves no query open", () => {
    const { card, renderer, timer } = makeCard();
    for (let frame = 0; frame < 40; frame += 1) {
      timer.beginFrame(1000 + frame * 16);
      draw(renderer, 10);
      timer.endFrame();
      assert.equal(card.open, null);
      // A gun or a map is made ready.
      draw(renderer, 3);
      assert.equal(card.open, null, `after frame ${frame}`);
      timer.read();
    }
    assert.deepEqual(card.errors, []);
    assert.ok(card.begun > 0);
    assert.equal(card.drawn, 40 * 13);
  });
});
