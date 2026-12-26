import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { compileAhead, readAhead } = await loadModule("/src/game/scene/runtime/compile-ahead.ts");

/** A canvas that counts who listens, and a renderer with one material per shader. */
const renderer = (...shaders) => {
  const domElement = new EventTarget();
  let listeners = 0;
  const { addEventListener, removeEventListener } = domElement;
  domElement.addEventListener = (...args) => { listeners += 1; addEventListener.apply(domElement, args); };
  domElement.removeEventListener = (...args) => { listeners -= 1; removeEventListener.apply(domElement, args); };
  // As three keeps them: what it knows of a material is empty once that was thrown away.
  const known = new Map(shaders.map((currentProgram) => [{}, { currentProgram }]));
  const properties = { get: (material) => known.get(material) ?? {} };
  return {
    gl: { domElement, properties, compile: () => new Set(known.keys()) },
    throwAway: () => {
      known.clear();
      for (const shader of shaders) shader.program = undefined;
    },
    listeners: () => listeners,
  };
};
const shader = (ready) => ({ program: {}, ready, isReady() { return this.ready; } });
const some = () => new Promise((resolve) => setTimeout(resolve, 40));

describe("compileAhead", () => {
  test("ends when all shaders are ready, and not before", async () => {
    const [quick, slow] = [shader(true), shader(false)];
    const { gl, listeners } = renderer(quick, slow);
    let ended = false;
    const compiling = compileAhead(gl).then(() => { ended = true; });
    await some();
    assert.equal(ended, false);
    slow.ready = true;
    await compiling;
    assert.equal(listeners(), 0);
  });

  test("ends when the materials are thrown away meanwhile", async () => {
    const { gl, throwAway, listeners } = renderer(shader(false), shader(false));
    const compiling = compileAhead(gl);
    throwAway();
    await compiling;
    assert.equal(listeners(), 0);
  });

  test("a shader somebody else still draws with is waited for", async () => {
    const shared = shader(false);
    const { gl } = renderer(shared);
    let ended = false;
    const compiling = compileAhead(gl).then(() => { ended = true; });
    // The material is gone, its shader is not.
    gl.properties.get = () => ({});
    await some();
    assert.equal(ended, false);
    shared.ready = true;
    await compiling;
  });

  test("ends when the context goes, though its shaders are never ready then", async () => {
    const { gl, listeners } = renderer(shader(false));
    let ended = false;
    const compiling = compileAhead(gl).then(() => { ended = true; });
    await some();
    assert.equal(ended, false);
    gl.domElement.dispatchEvent(new Event("webglcontextlost"));
    await compiling;
    assert.equal(listeners(), 0);
  });

  test("a failure reaches the caller, who draws without waiting", async () => {
    const { gl, listeners } = renderer();
    gl.compile = () => { throw new Error("no"); };
    await assert.rejects(compileAhead(gl), /no/);
    assert.equal(listeners(), 0);
  });
});

describe("readAhead", () => {
  const used = (ready, program = {}) => ({ program, reads: 0, isReady: () => ready, getUniforms() { this.reads += 1; } });

  test("uses every built shader once, and leaves out what is gone or still being built", async () => {
    const programs = [used(true), used(true, null), used(false), used(true)];
    let pauses = 0;
    await readAhead({ info: { programs } }, async () => { pauses += 1; }, () => false);
    assert.deepEqual(programs.map(({ reads }) => reads), [1, 0, 0, 1]);
    assert.ok(pauses >= 1, "it never starts in the middle of a frame");
  });

  test("stops when it is no longer wanted", async () => {
    const programs = [used(true)];
    await readAhead({ info: { programs } }, async () => {}, () => true);
    assert.equal(programs[0].reads, 0);
  });
});
