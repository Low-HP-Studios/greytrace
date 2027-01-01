// Customize without a browser: how the 3D view turns and zooms, what it keeps ready
// and gives back, that the newest pick wins, what the small pictures go by, and the order of the list of guns.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { ViewPoint } = await loadModule("/src/game/menu/inspector/view-point.ts");
const { Shelf } = await loadModule("/src/game/menu/inspector/shelf.ts");
const { Inspector } = await loadModule("/src/game/menu/inspector/inspector.ts");
const { createOwnCopies, letGoOfShadow } = await loadModule("/src/game/menu/inspector/menu-scene.ts");
const { findLookup, letGoOfLookup } = await loadModule("/src/game/menu/inspector/shared-lookup.ts");
const { describeClothCards, describeHairCards, describeOutfitCards } = await loadModule("/src/game/menu/suit-pictures.ts");
const { getMeleeFacts, MELEE_CHOICES, withLoadoutMelee } = await loadModule("/src/game/menu/melee-choice.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { DEFAULT_SUIT } = await loadModule("/src/game/suits/catalog.ts");
const { HAIR_STYLES } = await loadModule("/src/game/suits/hair-catalog.ts");
const { listGuns } = await loadModule("/src/game/menu/gun-list.ts");
const { RACK_BAYS } = await loadModule("/src/game/hud/rack/rack-places.ts");
const { WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");

const LIMITS = {
  box: new THREE.Box3(new THREE.Vector3(-0.1, -0.2, -0.5), new THREE.Vector3(0.1, 0.2, 0.7)),
  tilt: [-0.6, 1.4],
  maxZoom: 6,
};
const START = { yaw: 0.2, tilt: 0.1, zoom: 1 };
const SCALE = 800;

const settle = (view, seconds = 3) => {
  for (let i = 0; i < seconds * 60; i++) view.step(1 / 60);
};

const createView = (still = false) => {
  const view = new ViewPoint();
  view.still = still;
  view.setLimits(LIMITS);
  view.look(START, 0);
  return view;
};

/** The place in the model that is seen `x` right of and `y` below the middle, on the plane through the point looked at. */
function pointAt({ to }, x, y) {
  const turned = new THREE.Vector3(0, -y, x).divideScalar(SCALE * to.zoom);
  turned.applyAxisAngle(new THREE.Vector3(0, 0, 1), -to.tilt).applyAxisAngle(new THREE.Vector3(0, 1, 0), -to.yaw);
  return turned.add(to.focus);
}

describe("the 3D view of the menu", () => {
  test("a shadow that is not drawn any more gives back its picture and its depth, and the next one starts from nothing", () => {
    const sun = new THREE.DirectionalLight();
    const gone = [];
    const map = new THREE.WebGLRenderTarget(4, 4, { depthTexture: new THREE.DepthTexture(4, 4) });
    map.addEventListener("dispose", () => gone.push("map"));
    sun.shadow.map = map;
    letGoOfShadow(sun);
    assert.deepEqual(gone, ["map"]);
    // three makes a new one only where there is none.
    assert.equal(sun.shadow.map, null);
    letGoOfShadow(sun);
  });

  test("a view is reached the shorter way round", () => {
    const view = createView();
    view.turnBy(Math.PI * 2 * 3 + 0.4, 0);
    settle(view);
    const before = view.at.yaw;
    view.look({ yaw: Math.PI, tilt: 0, zoom: 1 });
    assert.ok(Math.abs(view.to.yaw - before) <= Math.PI + 1e-9);
    assert.ok(Math.abs(Math.cos(view.to.yaw) + 1) < 1e-9);
  });

  test("zooming keeps what is under the mouse in its place", () => {
    const view = createView();
    view.zoomBy(3, 0, 0, SCALE);
    const before = pointAt(view, 60, -30);
    view.zoomBy(1.4, 60, -30, SCALE);
    assert.ok(pointAt(view, 60, -30).distanceTo(before) < 1e-6);
  });

  test("tilt and zoom keep their limits, and the picture never leaves the model", () => {
    const view = createView();
    view.turnBy(0, 50);
    assert.equal(view.to.tilt, 1.4);
    view.turnBy(0, -50);
    assert.equal(view.to.tilt, -0.6);
    for (let i = 0; i < 40; i++) view.zoomBy(1.3, 700, 400, SCALE);
    assert.equal(view.to.zoom, 6);
    assert.ok(LIMITS.box.containsPoint(view.to.focus));
    for (let i = 0; i < 40; i++) view.zoomBy(1 / 1.3, -300, 0, SCALE);
    assert.equal(view.to.zoom, 1);
    assert.ok(view.to.focus.distanceTo(LIMITS.box.getCenter(new THREE.Vector3())) < 1e-9);
  });

  test("a flick runs out, and then it stands", () => {
    const view = createView();
    view.spin = 12;
    assert.equal(view.step(1 / 60), true);
    settle(view, 4);
    assert.equal(view.step(1 / 60), false);
    assert.ok(view.at.yaw > 0.2 + 1);
  });

  test("a glance at the head: seen already from any side when near, and the way back is kept", () => {
    const view = createView();
    const head = { yaw: 1, tilt: 0, zoom: 4, focus: [0, 0.15, 0.6] };
    assert.equal(view.sees(head), false);
    view.turnBy(0.4, 0.2);
    const before = view.save();
    view.look(head);
    settle(view);
    view.turnBy(2.5, 0);
    assert.equal(view.sees(head), true);
    view.look(before);
    settle(view);
    assert.deepEqual(view.save(), before);
    assert.equal(view.sees(head), false);
  });

  test("with reduced motion it goes to its place at once", () => {
    const view = createView(true);
    view.look({ yaw: 2, tilt: 0.5, zoom: 2 });
    assert.equal(view.at.yaw, view.to.yaw);
    assert.equal(view.at.zoom, 2);
    view.spin = 12;
    view.turnBy(0.3, 0);
    assert.equal(view.step(1 / 60), false);
    assert.equal(view.at.yaw, view.to.yaw);
  });
});

/** A promise that is settled from outside. */
const createWait = () => {
  let done;
  const promise = new Promise((resolve) => (done = resolve));
  return { promise, done };
};
const pass = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("what the menu keeps ready", () => {
  const createItem = (name, log) => ({ name, dispose: () => log.push(name) });

  test("what was used longest ago leaves first, never what is seen", async () => {
    const gone = [];
    const shelf = new Shelf(2, ({ name }) => name === "a");
    for (const name of ["a", "b", "c", "d"]) await shelf.get(name, async () => createItem(name, gone));
    assert.deepEqual(gone, ["b", "c"]);
    assert.deepEqual(shelf.items().map(({ name }) => name), ["a", "d"]);
  });

  test("it can keep less for a while", async () => {
    const gone = [];
    const shelf = new Shelf(3, ({ name }) => name === "b");
    for (const name of ["a", "b", "c"]) await shelf.get(name, async () => createItem(name, gone));
    shelf.keep(1);
    assert.deepEqual(gone, ["a", "c"]);
    shelf.keep(3);
    await shelf.get("d", async () => createItem("d", gone));
    assert.deepEqual(shelf.items().map(({ name }) => name), ["b", "d"]);
  });

  test("what came after the tidying goes, too, once it is there", async () => {
    const gone = [];
    const shelf = new Shelf(3, () => false);
    const late = createWait();
    void shelf.get("a", () => late.promise);
    shelf.keep(0);
    const settled = shelf.settled().then(() => shelf.keep(0));
    late.done(createItem("a", gone));
    await settled;
    assert.deepEqual(gone, ["a"]);
  });

  test("what was missing is asked for again", async () => {
    const shelf = new Shelf(2, () => false);
    assert.equal(await shelf.get("a", async () => null), null);
    assert.equal((await shelf.get("a", async () => createItem("a", []))).name, "a");
  });

  test("clear also gets what is still on its way", async () => {
    const gone = [];
    const shelf = new Shelf(2, () => false);
    await shelf.get("a", async () => createItem("a", gone));
    const late = createWait();
    const asked = shelf.get("b", () => late.promise);
    const cleared = shelf.clear();
    late.done(createItem("b", gone));
    await cleared;
    assert.equal(await asked, null);
    assert.deepEqual(gone, ["a", "b"]);
  });
});

test("two guns with the same sight share its points, but no buffer on the graphics card", () => {
  const sight = new THREE.BufferGeometry();
  const rows = new THREE.InterleavedBuffer(new Float32Array(3 * 8), 8);
  sight.setAttribute("position", new THREE.InterleavedBufferAttribute(rows, 3, 0));
  sight.setAttribute("normal", new THREE.InterleavedBufferAttribute(rows, 3, 3));
  sight.setAttribute("uv", new THREE.BufferAttribute(new Uint16Array(6), 2, true));
  sight.setIndex([0, 1, 2]);
  const material = new THREE.MeshStandardMaterial();
  const wear = (own) => {
    const mesh = new THREE.Mesh(sight, material);
    own.adopt(mesh);
    return mesh.geometry;
  };
  /** What three.js deletes with a geometry. */
  const buffersOf = ({ index, attributes }) => [index, ...Object.values(attributes).map((one) => one.data ?? one)];
  const [first, second] = [createOwnCopies(), createOwnCopies()];
  const [one, two] = [wear(first), wear(second)];
  assert.equal(wear(first), one, "the same part twice in one gun is one geometry");
  for (const kept of [sight, two]) assert.ok(buffersOf(one).every((buffer) => !buffersOf(kept).includes(buffer)));
  assert.equal(one.attributes.position.data, one.attributes.normal.data);
  assert.equal(one.attributes.normal.offset, 3);
  assert.equal(one.attributes.uv.normalized, true);
  assert.equal(one.attributes.uv.array, sight.attributes.uv.array);
  assert.equal(one.attributes.position.data.array, rows.array);
});

test("a closed view stops listening to the texture all renderers share, and the game's goes on", () => {
  // As three's WebGLTextures: one listener per renderer, added when a texture is first used, taken back on dispose.
  const createRenderer = () => {
    const uses = new Set();
    const onDispose = ({ target }) => {
      target.removeEventListener("dispose", onDispose);
      uses.delete(target);
    };
    const known = new Map();
    return {
      uses,
      properties: { get: (material) => known.get(material) ?? {} },
      initTexture(texture) {
        if (uses.has(texture)) return;
        uses.add(texture);
        texture.addEventListener("dispose", onDispose);
      },
      draw(material, lookup) {
        known.set(material, { uniforms: { dfgLUT: { value: lookup } } });
        this.initTexture(lookup);
      },
    };
  };
  const lookup = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const [game, view] = [createRenderer(), createRenderer()];
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
  const scene = new THREE.Group().add(new THREE.Group(), mesh);
  assert.equal(findLookup(view, scene), null);
  game.draw(mesh.material, lookup);
  view.draw(mesh.material, lookup);
  assert.equal(findLookup(view, scene), lookup);
  letGoOfLookup(view, lookup);
  assert.equal(view.uses.size, 0);
  assert.ok(game.uses.has(lookup));
  lookup.dispose();
  assert.ok(!game.uses.has(lookup), "it still hears of it");
});

/** An inspector whose view and models only write down what happens to them. */
function createInspector() {
  const log = [];
  const waits = new Map();
  const view = {
    current: null,
    show(subject) {
      this.current = subject;
      log.push(`show ${subject.key}`);
    },
    clear() {
      this.current = null;
    },
    attach() {},
    lookAgain() {},
    dispose: () => log.push("view gone"),
  };
  const make = (key, more) => {
    const wait = createWait();
    waits.set(key, () => wait.done({ subject: { key }, dispose: () => log.push(`${key} gone`), ...more }));
    return wait.promise;
  };
  const inspector = new Inspector({
    createView: () => view,
    createGun: ({ id }) => make(id, { dress: async () => {}, layDown() {}, takeUp() {}, work() {} }),
    createKnife: (id) => make(id, { look: { id }, layDown() {}, takeUp() {}, work: () => log.push(`work ${id}`) }),
    createBody: ({ characterId }) => make(`body|${characterId}`, {
      fists: { key: `fists|${characterId}` },
      held: null,
      strapped: null,
      strap(knife) {
        this.strapped = knife;
      },
      wear: async () => {},
      hold(gun) {
        this.held = gun;
      },
    }),
  });
  return { inspector, log, arrive: (key) => waits.get(key)() };
}

const gun = (id) => ({ id, finish: "factory", sight: "irons" });

describe("the inspector", () => {
  test("the newest pick wins, however late the ones before it come", async () => {
    const { inspector, log, arrive } = createInspector();
    const first = inspector.showGun(gun("viper"));
    const second = inspector.showGun(gun("forge"));
    arrive("forge");
    assert.equal(await second, "shown");
    arrive("viper");
    assert.equal(await first, "outdated");
    assert.deepEqual(log, ["show forge"]);
  });

  test("a gun is in one place: the page takes it out of the hands", async () => {
    const { inspector, arrive } = createInspector();
    const shown = inspector.showBody({ characterId: "m", suit: {} }, gun("wren"));
    arrive("body|m");
    arrive("wren");
    assert.equal(await shown, "shown");
    const body = inspector.view.current;
    assert.equal(body.key, "body|m");
    assert.equal(await inspector.showGun(gun("wren")), "shown");
    assert.equal(inspector.view.current.key, "wren");
  });

  test("a knife lies in the page like a gun, and goes into the hand of the body", async () => {
    const { inspector, log, arrive } = createInspector();
    const late = inspector.showGun(gun("viper"));
    const knife = inspector.showKnife("fantail");
    arrive("fantail");
    assert.equal(await knife, "shown");
    arrive("viper");
    assert.equal(await late, "outdated");
    inspector.workKnife("fantail");
    const held = inspector.showBody({ characterId: "m", suit: {} }, "fantail");
    arrive("body|m");
    assert.equal(await held, "shown");
    inspector.workKnife("fantail");
    assert.deepEqual(log, ["show fantail", "work fantail", "show body|m"], "it shows a kill only where it lies alone");
    assert.equal(await inspector.showKnife("fantail"), "shown");
    assert.equal(await inspector.showBody({ characterId: "m", suit: {} }, "fists"), "shown");
    assert.equal(inspector.view.current.key, "fists|m");
    assert.equal(await inspector.showBody({ characterId: "m", suit: {} }, null), "shown");
    assert.equal(inspector.view.current.key, "body|m");
    await inspector.close();
    assert.deepEqual(log.slice(-3), ["viper gone", "fantail gone", "view gone"]);
  });

  test("closing while something loads leaves nothing behind", async () => {
    const { inspector, log, arrive } = createInspector();
    const ready = inspector.showGun(gun("viper"));
    arrive("viper");
    await ready;
    const late = inspector.showGun(gun("forge"));
    const closed = inspector.close();
    await pass();
    assert.ok(!log.includes("view gone"), "the renderer waits for what still needs it");
    arrive("forge");
    await closed;
    assert.equal(await late, "outdated");
    assert.deepEqual(log, ["show viper", "viper gone", "forge gone", "view gone"]);
  });
});

describe("the small pictures of the character", () => {
  const key = (describeCards, suit = {}, characterId = "m") => describeCards({ characterId, suit: { ...DEFAULT_SUIT, ...suit } }).key;
  const changes = (describeCards, suit) => key(describeCards, suit) !== key(describeCards);

  test("are drawn anew when what is on them changes, and only then", () => {
    for (const suit of [{ hair: "bob" }, { hairColor: "lime" }]) {
      assert.ok(changes(describeOutfitCards, suit));
      assert.ok(!changes(describeClothCards, suit), "no head on a cloth");
    }
    assert.ok(changes(describeHairCards, { hairColor: "lime" }));
    for (const suit of [{ hair: "bob" }, { outfit: "squall" }, { hat: false }, { color: "chalk" }]) assert.ok(!changes(describeHairCards, suit));
    for (const cards of [describeOutfitCards, describeClothCards, describeHairCards]) assert.notEqual(key(cards), key(cards, {}, "f"));
  });

  test("one head per style in his color, never under a hat, and no hair is loaded for cloths", () => {
    const look = { characterId: "m", suit: { ...DEFAULT_SUIT, outfit: "marshal", hairColor: "teal" } };
    const { looks } = describeHairCards(look);
    assert.deepEqual(looks.map(({ suit }) => suit.hair), HAIR_STYLES.map(({ id }) => id));
    assert.ok(looks.every(({ suit }) => suit.hairColor === "teal" && suit.outfit === "none"));
    assert.ok(describeClothCards(look).looks.every(({ suit }) => suit.hair === "none"));
  });
});

describe("what is in the hands without a gun", () => {
  test("the fists leave no entry, and the rest of what he carries stays", () => {
    const before = { primary: "arc", sidearm: "wren", finishes: { arc: "strake" }, sights: { arc: "irons" } };
    const knife = withLoadoutMelee(before, "fantail");
    assert.deepEqual(knife, { ...before, melee: "fantail" });
    assert.deepEqual(withLoadoutMelee(knife, "fists"), before);
    assert.deepEqual(withLoadoutMelee(knife, "spoon"), before);
    assert.ok(!("melee" in before));
    assert.equal(MELEE_CHOICES[0].id, "fists");
  });

  test("what the page says are the numbers of the punch, as they are at that moment", () => {
    const read = () => Object.fromEntries(getMeleeFacts().map(({ name, value }) => [name, value]));
    const { punch, heavy, flying, flyingHeavy } = MELEE;
    const { head, body } = punch;
    assert.deepEqual(read(), {
      Quick: `${body} body, ${head} head, ${punch.leg} leg`,
      Heavy: `${heavy.body} body, ${heavy.head} head, ${heavy.leg} leg`,
      "In a jump": `quick ${flying.body}, heavy ${flyingHeavy.body} body`,
      "Hits to kill": `quick ${Math.ceil(100 / body)}, heavy ${Math.ceil(100 / heavy.body)} body`,
    });
    punch.body = 100;
    try {
      assert.match(read()["Hits to kill"], /^quick 1, /);
    } finally {
      punch.body = body;
    }
  });
});

test("the list has every gun once, one kind after the other, in the order of the rack", () => {
  const [primaries, sidearms] = RACK_BAYS.map(listGuns);
  assert.deepEqual([...primaries, ...sidearms].sort(), [...WEAPON_IDS].sort());
  assert.deepEqual(primaries, ["viper", "hush", "breach", "arc", "forge", "tally", "pike", "kestrel", "grinder"]);
  assert.equal(sidearms.length, 4);
});
