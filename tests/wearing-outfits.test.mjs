// How the player puts an outfit on, with a made-up body and made-up files: no GLB, no browser.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { loadModule } from "../scripts/load-module.mjs";

const { createFirstPersonBody, disposeFirstPersonBody } = await loadModule("/src/game/scene/runtime/fp-body.ts");
const { setBackRoom } = await loadModule("/src/game/scene/runtime/weapon-visuals.ts");
const { loadGlbAsset } = await loadModule("/src/game/AssetLoader.ts");
const { getOutfit } = await loadModule("/src/game/suits/catalog.ts");
const { SUIT_PARTS } = await loadModule("/src/game/suits/suit-shader.ts");

/** Bone, the one it hangs on, and where it is; the left side is mirrored. */
const JOINTS = [
  ["Hips", null, 0, 1], ["Spine", "Hips", 0, 1.1], ["Spine1", "Spine", 0, 1.2], ["Spine2", "Spine1", 0, 1.3],
  ["Neck", "Spine2", 0, 1.45], ["Head", "Neck", 0, 1.55],
  ["LeftShoulder", "Spine2", 0.05, 1.4], ["LeftArm", "LeftShoulder", 0.2, 1.4],
  ["LeftForeArm", "LeftArm", 0.45, 1.4], ["LeftHand", "LeftForeArm", 0.7, 1.4],
  ["LeftUpLeg", "Hips", 0.1, 0.95], ["LeftLeg", "LeftUpLeg", 0.1, 0.5], ["LeftFoot", "LeftLeg", 0.1, 0.08], ["LeftToeBase", "LeftFoot", 0.1, 0.02, 0.12],
];

/** `order`: the file of an outfit may list the same bones in another way. */
function createSkeleton(order = (bones) => bones) {
  const bones = new Map();
  const place = new Map();
  const add = (name, parent, x, y, z) => {
    const bone = new THREE.Bone();
    bone.name = `mixamorig:${name}`;
    const from = place.get(parent) ?? new THREE.Vector3();
    place.set(name, new THREE.Vector3(x, y, z));
    bone.position.copy(place.get(name)).sub(from);
    bones.get(parent)?.add(bone);
    bones.set(name, bone);
  };
  for (const [name, parent, x, y, z = 0] of JOINTS) {
    add(name, parent, x, y, z);
    if (name.startsWith("Left")) add(name.replace("Left", "Right"), parent.replace("Left", "Right"), -x, y, z);
  }
  const root = bones.get("Hips");
  root.updateMatrixWorld(true);
  return { root, skeleton: new THREE.Skeleton(order([...bones.values()])) };
}

/** Small triangles, one at each point, held by the bone of the same number. */
function createGeometry(skeleton, points, zones) {
  const position = [];
  const index = [];
  const color = [];
  points.forEach(([bone, x, y, z = 0], i) => {
    for (const [dx, dz] of [[0, 0], [0.01, 0], [0, 0.01]]) {
      position.push(x + dx, y, z + dz);
      index.push(skeleton.bones.findIndex(({ name }) => name === `mixamorig:${bone}`), 0, 0, 0);
      // As in the files: a byte, eight steps of it for each zone.
      if (zones) color.push(Math.round((zones[i] / 8) * 255), 0, 0, 255);
    }
  });
  const count = position.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [0, 1, 0]).flat(), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  if (zones) geometry.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(color), 4, true));
  geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  return geometry;
}

const ARM = [0.22, 0.3, 0.38, 0.42, 0.5, 0.6].flatMap((x) => [["LeftArm", x, 1.4], ["RightArm", -x, 1.4]]);
const PARTS = {
  skin_head: [["Head", 0, 1.6]],
  cloth_base_top: [["Spine2", 0, 1.42], ["Spine", 0, 1]],
  skin_arms: ARM,
  skin_hands: [["LeftHand", 0.75, 1.4], ["RightHand", -0.75, 1.4]],
  cloth_base_bottom: [["Hips", 0, 0.9]],
  skin_legs: [["LeftLeg", 0.1, 0.4], ["RightLeg", -0.1, 0.4]],
  skin_feet: [[0.06, 0.08], [0.14, 0.08], [0.06, 0.2], [0.14, 0.2]].flatMap(([x, z]) => [["LeftFoot", x, 0.02, z], ["RightFoot", -x, 0.02, z]]),
};

function createBody(geometries) {
  const model = new THREE.Group();
  const { root, skeleton } = createSkeleton();
  model.add(root);
  const meshes = {};
  for (const [name, points] of Object.entries(PARTS)) {
    const material = new THREE.MeshStandardMaterial();
    material.name = name;
    const mesh = new THREE.SkinnedMesh(geometries?.[name] ?? createGeometry(skeleton, points), material);
    mesh.name = `gt_m_${name}`;
    model.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    meshes[name] = mesh;
  }
  return { model, meshes, skeleton };
}

/** Zone 0 on the hips, 2 on the chest, 7 on the left arm. */
const CLOTHES = [["Hips", 0, 1], ["Spine2", 0, 1.3], ["LeftArm", 0.25, 1.4]];
const ZONES = [0, 2, 7];

function createFile() {
  const scene = new THREE.Group();
  // The other way round than in the body.
  const { root, skeleton } = createSkeleton((bones) => bones.reverse());
  scene.add(root);
  for (const [name, points, zones] of [["clothes", CLOTHES, ZONES], ["hat", [["Head", 0, 1.7]], [1]]]) {
    const mesh = new THREE.SkinnedMesh(createGeometry(skeleton, points, zones), new THREE.MeshStandardMaterial());
    mesh.name = name;
    scene.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  }
  return scene;
}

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
      answer(url).then(() => done({ scene: createFile(), animations: [] }), fail);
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
