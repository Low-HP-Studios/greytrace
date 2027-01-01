// Which sounds a gun speaks with: those of what it wears from the first shot on, and one set until it is put away.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { GunSoundPlayer } = await loadModule("/src/game/audio/gun-sounds.ts");
const { HitSounds } = await loadModule("/src/game/audio/hit-sounds.ts");
const { getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
const STRAKE = getGunLook("arc", "strake").sounds;

const settle = async () => { for (let i = 0; i < 40; i += 1) await new Promise((resolve) => { setImmediate(resolve); }); };

/** An audio context whose sounds are named by their file. `rate` keeps the tests out of each other's cache. */
let rate = 1000;
function makeContext(heard) {
  const node = () => ({ gain: { value: 1, cancelScheduledValues() {}, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect: (to) => to });
  const context = {
    sampleRate: rate += 1, currentTime: 0, createGain: node, createBiquadFilter: () => ({ ...node(), frequency: { value: 0 } }),
    createBufferSource: () => {
      const source = { ...node(), context, playbackRate: { value: 1 }, start: () => heard.push(source.buffer.file), stop() {} };
      return source;
    },
    decodeAudioData: async (bytes) => ({ file: Buffer.from(bytes).toString(), duration: 0.1 }),
  };
  return context;
}

describe("one gun, one sound", () => {
  const plain = globalThis.fetch;
  let missing;
  let asked;
  let gates;
  beforeEach(() => {
    missing = () => false;
    asked = [];
    gates = new Map();
    globalThis.fetch = async (url) => {
      asked.push(url);
      for (const [part, gate] of gates) if (url.includes(part)) await gate;
      if (missing(url)) return new Response("", { status: 404 });
      return url.endsWith(".json") ? new Response(url.includes("weapons.json") ? "{}" : "{\"bolt\":null}") : new Response(url.replace("/assets/audio/weapons/", ""));
    };
  });
  afterEach(() => { globalThis.fetch = plain; });

  const make = () => {
    const heard = [];
    const player = new GunSoundPlayer(makeContext(heard), {});
    /** The folder of the shot that was heard; null: none of its own. */
    const shoot = (gun = "arc") => {
      heard.length = 0;
      return player.playShot(gun) ? heard.find((file) => file.includes("shot")).split("/")[0] : null;
    };
    return { player, shoot };
  };

  test("a collection loads its own sounds and not those of the plain gun", async () => {
    const { player, shoot } = make();
    await player.preload("arc", STRAKE);
    player.setLook("arc", STRAKE);
    assert.equal(shoot(), "arc-strake");
    assert.deepEqual(asked.filter((url) => url.includes("/arc/")), []);
  });

  test("sounds that come too late are heard only once the gun was put away", async () => {
    const { player, shoot } = make();
    let come = () => {};
    gates.set("arc-strake", new Promise((resolve) => { come = resolve; }));
    await player.preload("arc", null);
    player.setLook("arc", STRAKE);
    const loading = player.preload("arc", STRAKE);
    assert.equal(shoot(), "arc");
    come();
    await loading;
    assert.equal(shoot(), "arc", "the same one until he puts it away");
    player.letGo();
    assert.equal(shoot(), "arc-strake");
  });

  test("the same for a gun that had no sounds at all", async () => {
    const { player, shoot } = make();
    assert.equal(shoot(), null);
    await player.preload("arc", null);
    assert.equal(shoot(), null);
    assert.equal(player.playReloadCue("arc", "magIn"), false);
    player.letGo();
    assert.equal(shoot(), "arc");
  });

  test("another look changes the sound at once, and there and back too", async () => {
    const { player, shoot } = make();
    await Promise.all([player.preload("arc", null), player.preload("arc", STRAKE)]);
    player.setLook("arc", null);
    assert.equal(shoot(), "arc");
    player.setLook("arc", STRAKE);
    assert.equal(shoot(), "arc-strake");
    player.setLook("arc", null);
    assert.equal(shoot(), "arc");
  });

  test("a collection whose files are missing speaks like the plain gun, and is asked for again later", async () => {
    const { player, shoot } = make();
    missing = (url) => url.includes("arc-strake/shot");
    player.setLook("arc", STRAKE);
    await player.preload("arc", STRAKE);
    assert.equal(shoot(), "arc");
    await settle();
    asked.length = 0;
    await player.preload("arc", STRAKE);
    assert.ok(asked.some((url) => url.includes("arc-strake/info.json")));
  });

  test("the hits of a skin whose file did not come are the common ones, and it is asked for again", async () => {
    const hits = new HitSounds();
    const heard = [];
    const context = makeContext(heard);
    missing = (url) => url.includes("hits-squash");
    await hits.load(context);
    assert.equal(await hits.loadSkin(context, "squash"), false);
    hits.hit(context, {}, "body", "squash");
    assert.ok(heard[0].includes("hits.flac"), heard[0]);
    await settle();
    missing = () => false;
    const later = makeContext(heard);
    assert.equal(await hits.loadSkin(later, "squash"), true);
    hits.forget();
    hits.hit(later, {}, "head", "squash");
    assert.ok(heard[1].includes("hits-squash.flac"), heard[1]);
  });
});
