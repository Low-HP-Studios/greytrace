import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { compileAhead } = await loadModule("/src/game/scene/gun-readiness.ts");

/** A canvas that counts who listens, and a renderer whose shaders are ready when `compiled` says so. */
const renderer = (compiled) => {
  const domElement = new EventTarget();
  let listeners = 0;
  const { addEventListener, removeEventListener } = domElement;
  domElement.addEventListener = (...args) => { listeners += 1; addEventListener.apply(domElement, args); };
  domElement.removeEventListener = (...args) => { listeners -= 1; removeEventListener.apply(domElement, args); };
  return { gl: { domElement, compileAsync: () => compiled }, listeners: () => listeners };
};

describe("compileAhead", () => {
  test("ends when the shaders are ready", async () => {
    const { gl, listeners } = renderer(Promise.resolve());
    await compileAhead(gl);
    assert.equal(listeners(), 0);
  });

  test("ends when the context goes, though three then never does", async () => {
    const { gl, listeners } = renderer(new Promise(() => {}));
    let ended = false;
    const compiling = compileAhead(gl).then(() => { ended = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(ended, false);
    gl.domElement.dispatchEvent(new Event("webglcontextlost"));
    await compiling;
    assert.equal(listeners(), 0);
  });

  test("a failure reaches the caller, who draws without waiting", async () => {
    const { gl, listeners } = renderer(Promise.reject(new Error("no")));
    await assert.rejects(compileAhead(gl), /no/);
    assert.equal(listeners(), 0);
  });
});
