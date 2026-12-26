// How the player puts hair on: the real files of the hair on a made-up body, without a browser.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadModule } from "../scripts/load-module.mjs";
import { createBody, createOutfit } from "./made-body.mjs";

const { createFirstPersonBody, disposeFirstPersonBody } = await loadModule("/src/game/scene/runtime/fp-body.ts");
const { HAIR_COLORS, HAIR_STYLES } = await loadModule("/src/game/suits/hair-catalog.ts");

const suitOf = (hair, more) => ({ outfit: "none", pattern: "drill", color: "graphite", hat: true, hair, hairColor: "brown", ...more });
const parse = (url) => {
  const { buffer, byteOffset, length } = readFileSync(new URL(`../public${url}`, import.meta.url));
  return new GLTFLoader().parseAsync(buffer.slice(byteOffset, byteOffset + length), "");
};

describe("putting hair on", () => {
  const { load } = GLTFLoader.prototype;
  const { loadAsync } = THREE.ImageBitmapLoader.prototype;
  const { warn } = console;
  let missing;
  let waiting;
  let body;
  let made;
  const mesh = () => made.model.getObjectByName("gt-hair");
  const uniforms = () => body.suit.hair.uniforms;

  beforeEach(() => {
    missing = new Set();
    waiting = new Map();
    console.warn = () => {};
    GLTFLoader.prototype.load = (url, done, _progress, fail) => {
      const name = /_([a-z]+)\.glb$/.exec(url)[1];
      if (missing.has(name)) fail(new Error("404"));
      else Promise.resolve(waiting.get(name)?.promise).then(() => url.includes("/hair/") ? parse(url) : { scene: createOutfit() }).then(done, fail);
    };
    THREE.ImageBitmapLoader.prototype.loadAsync = async () => ({ width: 1, height: 1, close() {} });
    made = createBody();
    body = createFirstPersonBody(made.model);
  });
  afterEach(() => {
    disposeFirstPersonBody(body);
    GLTFLoader.prototype.load = load;
    THREE.ImageBitmapLoader.prototype.loadAsync = loadAsync;
    console.warn = warn;
  });

  // First, because what has loaded once stays, in every test file: wearing-outfits.test.mjs has the other two outfits.
  test("without its file hair is only the paint, and the next pick tries again", async () => {
    missing.add("swept");
    assert.equal(await body.suit.wear(suitOf("swept", { hairColor: "teal" })), false);
    assert.equal(mesh().geometry.index.count, 3, "no locks");
    assert.equal(uniforms().gtScalpOn.value, 1);
    missing.clear();
    assert.equal(await body.suit.wear(suitOf("swept")), true);
    assert.ok(mesh().geometry.index.count > 3000);
  });

  test("a missing outfit leaves the hair as it is without a hat", async () => {
    await body.suit.wear(suitOf("bob"));
    const free = mesh().geometry;
    missing.add("squall");
    assert.equal(await body.suit.wear(suitOf("bob", { outfit: "squall" })), false);
    assert.equal(mesh().geometry, free);
  });

  test("every style and color goes on and comes off, in one mesh and one material", async () => {
    const { material } = mesh();
    const nothing = mesh().geometry;
    for (const { id, file } of HAIR_STYLES) {
      assert.equal(await body.suit.wear(suitOf(id)), true, id);
      assert.equal(mesh().geometry === nothing, file === null, id);
      assert.equal(uniforms().gtScalpOn.value, id === "none" ? 0 : 1);
      assert.equal(mesh().material, material);
      const { skinIndex, skinWeight } = mesh().geometry.attributes;
      const bone = made.skeleton.bones.findIndex(({ name }) => /head$/i.test(name));
      for (const i of [0, skinIndex.count - 1]) assert.deepEqual([skinIndex.getX(i), skinWeight.getX(i)], [bone, 1], "all on the head");
    }
    for (const { id, main } of HAIR_COLORS) {
      await body.suit.wear(suitOf("crop", { hairColor: id }));
      assert.equal(`#${uniforms().gtHairMain.value.getHexString()}`, main);
    }
  });

  test("a hat presses the hair flat, and off it springs back", async () => {
    await body.suit.wear(suitOf("swept", { outfit: "marram", hat: false }));
    const free = mesh().geometry;
    await body.suit.wear(suitOf("swept", { outfit: "marram" }));
    const under = mesh().geometry;
    assert.notEqual(under, free);
    assert.equal(under.getAttribute("gtHairUv"), free.getAttribute("gtHairUv"), "only the places are its own");
    const highest = (geometry) => Math.max(...Array.from({ length: geometry.getAttribute("position").count }, (_, i) => geometry.getAttribute("position").getY(i)));
    assert.ok(highest(free) - highest(under) > 0.005, `${highest(free)} ${highest(under)}`);
    await body.suit.wear(suitOf("swept", { outfit: "squall" }));
    assert.notEqual(mesh().geometry, under, "each hat has its own");
    await body.suit.wear(suitOf("swept", { outfit: "marram" }));
    assert.equal(mesh().geometry, under, "worked out once");
    await body.suit.wear(suitOf("swept"));
    assert.equal(mesh().geometry, free, "the T-shirt has no hat");
  });

  test("of ten quick picks the last one is on", async () => {
    let letGo;
    waiting.set("curls", { promise: new Promise((resolve) => { letGo = resolve; }) });
    const picks = ["curls", "crop", "swept", "none", "bob", "curls", "knot", "buzz", "curls"].map((hair, i) => body.suit.wear(suitOf(hair, { outfit: i % 2 ? "marram" : "none" })));
    await body.suit.wear(suitOf("crop", { hairColor: "lime", outfit: "marram", hat: false }));
    const worn = mesh().geometry;
    letGo();
    await Promise.all(picks);
    assert.equal(mesh().geometry, worn);
    await body.suit.wear(suitOf("crop"));
    assert.equal(mesh().geometry, worn, "it was the crop, without a hat");
    assert.equal(uniforms().gtHairMain.value.getHexString(), "392a20");
  });

  test("clothes and hair do not wait for each other", async () => {
    // Styles no test before this one has loaded are there at once too, so both are held back by hand.
    const { outfits, hair } = body.suit;
    const held = (of) => {
      const { load: real } = of;
      let letGo;
      const gate = new Promise((resolve) => { letGo = resolve; });
      of.load = async (...args) => { await gate; return real.apply(of, args); };
      return () => { delete of.load; letGo(); };
    };
    const soon = () => new Promise((resolve) => setTimeout(resolve, 50));
    const dressed = () => !made.meshes.skin_feet.visible;
    const nothing = mesh().geometry;

    // Hair comes late: the clothes are on, and the head has the paint, not bare skin.
    const hairComes = held(hair);
    let whole = null;
    const { clothes, hair: locks } = body.suit.wearApart(suitOf("swept", { outfit: "marram", hairColor: "lime" }));
    const first = locks.then((all) => { whole = all; });
    assert.equal(uniforms().gtScalpOn.value, 1);
    assert.equal(await clothes, true, "the menu shows the body from here on");
    assert.ok(dressed());
    assert.equal(mesh().geometry, nothing);
    assert.equal(whole, null);
    hairComes();
    await first;
    assert.equal(whole, true);
    const under = mesh().geometry;
    assert.notEqual(under, nothing);

    // The clothes come late: the new hair is on, still under the old hat.
    const clothesCome = held(outfits);
    let done = false;
    const second = body.suit.wear(suitOf("bob", { outfit: "squall" })).then(() => { done = true; });
    await soon();
    assert.equal(done, false, "`wear` is done only when both are on");
    const bob = mesh().geometry;
    assert.ok(bob !== under && bob !== nothing);
    // And a newer pick is not undone by them.
    await body.suit.wear(suitOf("crop"));
    const crop = mesh().geometry;
    clothesCome();
    await second;
    assert.ok(!dressed());
    assert.equal(mesh().geometry, crop);
    assert.equal(uniforms().gtHairMain.value.getHexString(), "392a20");
  });

  test("the head the bots share is left alone", async () => {
    disposeFirstPersonBody(body);
    const shared = made.meshes.skin_head.geometry;
    const names = Object.keys(shared.attributes);
    const other = createBody({ skin_head: shared });
    body = createFirstPersonBody(made.model);
    assert.notEqual(made.meshes.skin_head.geometry, shared);
    assert.equal(other.meshes.skin_head.geometry, shared);
    assert.ok(!shared.getAttribute("gtScalp"));
    await body.suit.wear(suitOf("knot"));
    disposeFirstPersonBody(body);
    assert.equal(made.meshes.skin_head.geometry, shared);
    assert.deepEqual(Object.keys(shared.attributes), names);
    assert.ok(shared.index);
  });

  test("two bodies wear different colors at the same time", async () => {
    const second = createFirstPersonBody(createBody().model);
    await body.suit.wear(suitOf("crop", { hairColor: "black" }));
    await second.suit.wear(suitOf("crop", { hairColor: "lime" }));
    assert.notEqual(uniforms().gtHairMain.value.getHexString(), second.suit.hair.uniforms.gtHairMain.value.getHexString());
    disposeFirstPersonBody(second);
    // What the first one has on is not freed with the second.
    assert.ok(mesh().geometry.index.count > 3000);
  });
});
