// How the player puts an outfit on, with a made-up body and made-up files: no GLB, no browser.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadModule } from "../scripts/load-module.mjs";
import { ARM, CLOTHES, createBody, createOutfit, PARTS, ZONES } from "./made-body.mjs";

const { createFirstPersonBody, disposeFirstPersonBody } = await loadModule("/src/game/scene/runtime/fp-body.ts");
const { setBackRoom } = await loadModule("/src/game/scene/runtime/weapon-visuals.ts");
const { loadGlbAsset } = await loadModule("/src/game/AssetLoader.ts");
const { getOutfit } = await loadModule("/src/game/suits/catalog.ts");
const { SUIT_PARTS } = await loadModule("/src/game/suits/suit-shader.ts");

const suitOf = (outfit, more) => ({ outfit, pattern: "drill", color: "graphite", hat: true, ...more });
/** What is hidden under every outfit, and what never is. */
const UNDER = ["cloth_base_top", "cloth_base_bottom", "skin_legs", "skin_feet"];
const BARE = ["skin_head", "skin_arms", "skin_hands"];

describe("putting an outfit on", () => {
  const { load } = GLTFLoader.prototype;
  const { loadAsync } = THREE.ImageBitmapLoader.prototype;
  const { warn } = console;
  /** Files that fail, by a part of their name, and files that wait until they are let go. */
  let missing;
  let waiting;
  let asked;
  let body;
  let made;
  const clothes = () => made.model.getObjectByName("gt-clothes");
  const hat = () => made.model.getObjectByName("gt-hat");

  beforeEach(() => {
    missing = new Set();
    waiting = new Map();
    asked = [];
    console.warn = () => {};
    const answer = (url) => {
      asked.push(url.split("/").pop());
      const name = url.includes("watch") ? "watch" : "marshal";
      return [...missing].some((part) => url.includes(part)) ? Promise.reject(new Error("404")) : waiting.get(name)?.promise ?? Promise.resolve();
    };
    GLTFLoader.prototype.load = (url, done, _progress, fail) => {
      answer(url).then(() => done({ scene: createOutfit(), animations: [] }), fail);
    };
    THREE.ImageBitmapLoader.prototype.loadAsync = (url) => answer(url).then(() => ({ width: 1, height: 1, close() {} }));
    made = createBody();
    body = createFirstPersonBody(made.model);
  });
  afterEach(() => {
    disposeFirstPersonBody(body);
    GLTFLoader.prototype.load = load;
    THREE.ImageBitmapLoader.prototype.loadAsync = loadAsync;
    console.warn = warn;
  });

  // This one comes first, and the watch loads in the next: what has loaded once stays, for every body.
  test("a missing file gives the fitted suit, and the next pick tries again", async () => {
    for (const files of [["marshal.webp", "outfit_marshal.glb"], ["marshal.webp"]]) {
      missing = new Set(files);
      assert.equal(await body.suit.wear(suitOf("marshal")), false);
      assert.ok(made.meshes.skin_feet.visible && !hat().visible, "nothing is hidden");
      assert.equal(body.suit.backRoom, 0);
      assert.equal(body.suit.uniformsFor(made.meshes.skin_arms.material).gtSuitPattern.value, 0, "the fitted suit is painted on");
    }
    missing = new Set();
    asked = [];
    assert.equal(await body.suit.wear(suitOf("marshal")), true);
    assert.deepEqual(asked, ["marshal.webp"], "only what had failed last is loaded once more");
    assert.ok(!made.meshes.skin_feet.visible && hat().visible);
  });

  test("the newest pick wins, however late an older one has loaded", async () => {
    let letGo;
    waiting.set("watch", { promise: new Promise((resolve) => { letGo = resolve; }) });
    const older = body.suit.wear(suitOf("watch", { color: "oilskin" }));
    await body.suit.wear(suitOf("marshal", { hat: false }));
    const worn = clothes().geometry;
    const colours = () => body.suit.uniformsFor(clothes().material).gtSuitColor.value.map((colour) => colour.getHexString());
    const painted = colours();
    letGo();
    await older;
    assert.equal(clothes().geometry, worn, "still the clothes of the newer pick");
    assert.equal(hat().visible, false);
    assert.deepEqual(colours(), painted);

    // And back to the T-shirt while one is loading.
    const late = body.suit.wear(suitOf("watch"));
    await body.suit.wear(suitOf("none"));
    await late;
    assert.ok(made.meshes.cloth_base_top.visible && clothes().geometry !== worn);
    assert.equal(body.suit.backRoom, 0);
  });

  test("another model file that failed is asked for again, one that is there is not", async () => {
    missing = new Set(["some_gun"]);
    assert.equal(await loadGlbAsset("/some_gun.glb"), null);
    missing = new Set();
    const scene = await loadGlbAsset("/some_gun.glb");
    assert.ok(scene);
    assert.equal(await loadGlbAsset("/some_gun.glb"), scene);
    assert.deepEqual(asked, ["some_gun.glb", "some_gun.glb"]);
  });

  test("it hides what it covers, bare feet too, and gives it back", async () => {
    const seen = () => Object.keys(PARTS).filter((name) => made.meshes[name].visible);
    for (const outfit of ["watch", "marshal"]) {
      await body.suit.wear(suitOf(outfit));
      assert.deepEqual(seen(), BARE, outfit);
      assert.ok(clothes().visible && hat().visible);
      await body.suit.wear(suitOf(outfit, { hat: false }));
      assert.ok(clothes().visible && !hat().visible);
      for (const without of ["none", "fitted"]) {
        await body.suit.wear(suitOf(without));
        assert.deepEqual(seen().sort(), [...BARE, ...UNDER].sort(), without);
        assert.equal(hat().visible, false);
      }
    }
  });

  test("the arms under the sleeves are left out for this body only", async () => {
    // A bot of the same body draws the same geometry.
    const shared = made.meshes.skin_arms.geometry;
    const bot = createBody({ skin_arms: shared });
    const whole = { index: Array.from(shared.index.array), position: Array.from(shared.getAttribute("position").array) };
    await body.suit.wear(suitOf("watch"));
    const cut = made.meshes.skin_arms.geometry;
    assert.notEqual(cut, shared);
    assert.equal(bot.meshes.skin_arms.geometry, shared);
    assert.deepEqual(Array.from(shared.index.array), whole.index);
    assert.deepEqual(Array.from(shared.getAttribute("position").array), whole.position);
    assert.equal(cut.getAttribute("position"), shared.getAttribute("position"), "the points are shared, not copied");
    // The elbow is at 0.45 m; the sleeve ends `coversTo` before it.
    const end = 0.45 - getOutfit("watch").coversTo;
    const across = Array.from(cut.index.array, (i) => Math.abs(shared.getAttribute("position").getX(i)));
    assert.ok(Math.min(...across) > end - 0.02, `${Math.min(...across)}`);
    assert.equal(across.length, ARM.filter(([, x]) => Math.abs(x) >= end).length * 3, "everything past the sleeve is still there, on both sides");

    await body.suit.wear(suitOf("none"));
    assert.equal(made.meshes.skin_arms.geometry, shared);
    disposeFirstPersonBody(body);
    assert.ok(shared.getAttribute("position") && shared.index, "taking the outfits away leaves the shared arms alone");
  });

  test("each point keeps its zone and hangs on the same bone, whatever the order in the file", async () => {
    await body.suit.wear(suitOf("watch"));
    const { geometry, skeleton } = clothes();
    const zone = geometry.getAttribute("gtZone");
    const bones = geometry.getAttribute("skinIndex");
    CLOTHES.forEach(([bone], i) => {
      for (let k = i * 3; k < i * 3 + 3; k += 1) {
        assert.equal(zone.getX(k), ZONES[i]);
        assert.equal(skeleton.bones[bones.getX(k)].name, `mixamorig:${bone}`);
      }
    });
    assert.equal(geometry.getAttribute("color"), undefined, "the zones are not drawn as a colour");
    assert.equal(hat().geometry.getAttribute("gtZone").getX(0), 1);
    assert.equal(body.suit.uniformsFor(clothes().material).gtSuitPart.value, SUIT_PARTS.outfit);
  });

  test("the gun on the back makes room for the outfit, and for nothing else", async () => {
    const slot = (outwards) => ({ bare: new THREE.Vector3(1, 2, 3), outwards, position: new THREE.Vector3() });
    const attach = { slotA: slot(new THREE.Vector3(0, 0, -1)), slotB: slot(new THREE.Vector3(0, 1, 0)) };
    for (const outfit of ["watch", "fitted", "marshal", "marram", "squall", "none"]) {
      await body.suit.wear(suitOf(outfit));
      const wanted = { watch: 0.03, marshal: 0.03, marram: 0.03, squall: 0.042 }[outfit] ?? 0;
      assert.equal(body.suit.backRoom, wanted, outfit);
      assert.equal(body.suit.shaped, wanted > 0, outfit);
      setBackRoom(attach, body.suit.backRoom);
      assert.ok(attach.slotA.position.distanceTo(new THREE.Vector3(1, 2, 3 - wanted)) < 1e-9, outfit);
      assert.ok(attach.slotB.position.distanceTo(new THREE.Vector3(1, 2 + wanted, 3)) < 1e-9, outfit);
    }
  });
});
