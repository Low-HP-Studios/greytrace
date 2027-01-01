// What Customize says about skins, paints, sights and clothes, and what is heard and seen when something is tried there.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const words = await loadModule("/src/game/menu/customize/describe.ts");
const { PreviewSounds, getTriedShots } = await loadModule("/src/game/audio/preview-sounds.ts");
const { LiveView } = await loadModule("/src/game/menu/inspector/live-view.ts");
const { WEAPON_IDS, getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { isCollection } = await loadModule("/src/game/weapons/collections/index.ts");
const { OUTFITS } = await loadModule("/src/game/suits/catalog.ts");

const BODY = { characterId: "m-noedge", outfit: "none", pattern: "drill", color: "graphite", hat: true, hair: "crop", hairColor: "brown" };

describe("the words of Customize", () => {
  test("a skin is never in the list of paints, and every gun has both", () => {
    for (const gun of WEAPON_IDS) {
      assert.ok(words.getSkins(gun).length > 0 && words.getSkins(gun).every(({ id }) => isCollection(id)), gun);
      assert.equal(words.getPaints(gun)[0].id, "factory");
      assert.ok(words.getPaints(gun).every(({ id }) => !isCollection(id)), gun);
      assert.match(words.describeKind(gun), /\. .+\.$/, gun);
    }
  });

  test("the standard tile keeps the paint he saw last while a skin is on", () => {
    assert.equal(words.getStandardPaint("strake", "regatta", "factory"), "regatta");
    assert.equal(words.getStandardPaint("strake", undefined, "strake"), "factory");
  });

  test("the sentence names what he wears, and of what he looks at only what is new", () => {
    assert.equal(words.describeGunWear("forge", { finish: "factory", sight: "dot" }), "Factory, dot sight");
    assert.equal(words.describeGunLook({ finish: "strake" }), "Strake");
    assert.equal(words.describeGunLook({ finish: "strake", sight: "holo" }), "Strake and holo sight");
    assert.equal(words.describeGunLook({ sight: "irons" }), "Iron sights");
  });

  test("nothing on him changes without being named", () => {
    const changes = { characterId: "f-swat", outfit: "marshal", pattern: "pennant", color: "bottle", hair: "layers", hairColor: "teal", hat: false };
    for (const [what, value] of Object.entries(changes)) {
      assert.ok(words.describeBodyLook(BODY, { ...BODY, [what]: value }).length > 2, what);
    }
    assert.equal(words.describeBodyLook(BODY, { ...BODY, outfit: "marshal", hair: "layers" }), "Marshal and Layers hair");
    assert.equal(words.describeBodyLook(BODY, { ...BODY, ...changes }).split(/, | and /).length, Object.keys(changes).length);
  });

  test("every outfit has its words, and only a hat that is on covers his hair", () => {
    for (const { id } of OUTFITS) assert.ok(words.nameOutfit(id) && words.noteOutfit(id), id);
    assert.equal(words.getHairCover({ outfit: "squall", hat: true, hair: "crop" }), "hood");
    assert.equal(words.getHairCover({ outfit: "squall", hat: false, hair: "crop" }), null);
    assert.equal(words.getHairCover({ outfit: "none", hat: true, hair: "crop" }), null);
  });
});

describe("trying things under Customize", () => {
  test("one pull of the trigger: a burst is its burst, and a bolt gun fires once", () => {
    for (const gun of WEAPON_IDS) {
      const { shots, apartMs } = getTriedShots(gun);
      const { fireMode, burst } = getWeapon(gun);
      assert.equal(shots, burst?.count ?? (fireMode === "auto" ? 5 : 1), gun);
      assert.ok(apartMs > 0, gun);
    }
  });

  test("of two sounds asked for the newest is heard, however late the other comes", async () => {
    const previews = new PreviewSounds({ preview: (_, sound) => sound({}, {}) });
    const heard = [];
    let first;
    previews.hits = { load: () => new Promise((done) => { first = done; }), play: (...[, , kind]) => heard.push(kind) };
    previews.hit("body", null);
    const late = first;
    previews.hit("head", null);
    first(true);
    await new Promise(setImmediate);
    late(true);
    await new Promise(setImmediate);
    assert.deepEqual(heard, ["head"]);
  });

  test("a skin whose sound is missing has the common one", async () => {
    const previews = new PreviewSounds({ preview: (_, sound) => sound({}, {}) });
    const heard = [];
    const sheet = (name, isThere) => ({ load: async () => isThere, play: () => heard.push(name) });
    previews.hits = sheet("common", true);
    previews.skins = { squash: sheet("squash", false) };
    previews.hit("body", "squash");
    await new Promise(setImmediate);
    previews.skins.squash = sheet("squash", true);
    previews.hit("body", "squash");
    await new Promise(setImmediate);
    assert.deepEqual(heard, ["common", "squash"]);
  });

  test("Inspect goes from view to view at its times, and a hand on the model ends it", () => {
    const seen = [];
    const live = Object.assign(Object.create(LiveView.prototype), {
      subject: { start: "right", views: { right: { yaw: 0, tilt: 0, zoom: 1 }, left: { yaw: 3, tilt: 0, zoom: 1 }, close: { yaw: 0, tilt: 0, zoom: 3 } } },
      view: { look: () => {}, turnBy: () => {}, to: { zoom: 1 } },
      stops: [],
      onView: (name) => seen.push(name),
    });
    const { window } = globalThis;
    globalThis.window = { matchMedia: () => ({ matches: false }) };
    try {
      live.tour([[0, "left"], [1000, "close"], [2000, "right"]]);
      for (let i = 0; i < 90; i += 1) live.goOn(1 / 60);
      assert.deepEqual(seen, ["left", "close"]);
      live.turnBy(0.1, 0);
      for (let i = 0; i < 90; i += 1) live.goOn(1 / 60);
      assert.deepEqual(seen, ["left", "close", null]);
    } finally {
      if (window === undefined) delete globalThis.window;
      else globalThis.window = window;
    }
  });
});
