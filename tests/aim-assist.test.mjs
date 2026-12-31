// The aim assist joined to the game: who is on its list, and what goes back to the view.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { assist, assistWorld, strengthOf } = await loadModule("/src/game/input/aim-assist.ts");
const { HelpTargets } = await loadModule("/src/game/scene/runtime/help-targets.ts");
const { handSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { ASSIST_STRENGTHS, DEFAULT_PAD_SETTINGS } = await loadModule("/src/game/input/pad/pad-settings.ts");
const { getWeapon } = await loadModule("/src/game/weapons/catalog.ts");

const FRAME = 1000 / 60;
const forge = getWeapon("forge");

/** A target without a body: its middle, and how it moves in a frame. */
function makeTarget(id, x, y, z, moved = new THREE.Vector3()) {
  const root = new THREE.Group();
  return { id, disabled: false, handle: { targetId: id, root, middle: new THREE.Vector3(x, y, z), halfSize: { width: 0.3, height: 0.3 }, moved, aliveFrom: 1 } };
}

function makeWorld(targets, walls = []) {
  const meshes = walls.map(([x, y, z, wide, high]) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(wide, high, 0.4));
    mesh.position.set(x, y, z);
    mesh.updateMatrixWorld(true);
    return mesh;
  });
  return {
    getMeshes: () => meshes,
    getStore: () => ({ getShootable: () => targets }),
    getHandles: () => new Map(targets.map(({ id, handle }) => [id, handle])),
  };
}

const ask = (change = {}) => ({
  dt: FRAME / 1000, nowMs: 1000, device: "pad", eye: new THREE.Vector3(0, 1.6, 0), velocityX: 0, velocityY: 0, velocityZ: 0,
  yaw: 0, pitch: 0, handYaw: 0, handPitch: 0, tiltYaw: 0, tiltPitch: 0, push: 0, zoom: 1, sightZoom: 1.5, raise: 0,
  raising: false, gun: forge, sight: "irons", lastShotMs: Number.NEGATIVE_INFINITY, ...change,
});
const out = { yaw: 0, pitch: 0, ownYaw: 0, ownPitch: 0 };

/** Plays the same hand for so many frames; every answer, copied. */
function play(change, frames = 30) {
  assist.reset();
  return Array.from({ length: frames }, (_, i) => {
    assist.step(ask({ nowMs: 1000 + i * FRAME, ...change }), out);
    return { ...out };
  });
}
const setAssist = (word) => { handSettings.pad = { ...DEFAULT_PAD_SETTINGS, assist: word }; };

/** Who is on the list after so many frames. */
function whoIsSeen(world, frames = 6, change = {}, each = () => undefined) {
  const list = new HelpTargets();
  for (let i = 0; i < frames; i += 1) {
    list.find(world, ask({ nowMs: 1000 + i * FRAME, ...change }), 56);
    each(list, i);
  }
  return list.list.slice(0, list.count).map(({ id }) => id);
}

describe("aim assist in the game", () => {
  afterEach(() => {
    handSettings.pad = DEFAULT_PAD_SETTINGS;
    assistWorld.current = null;
    assist.reset();
  });

  const runner = () => makeTarget("a", 0.2, 1.6, -15, new THREE.Vector3(0.07, 0, 0));
  const turning = { handYaw: -0.004, handPitch: 0.001 };

  test("Off: the turn is the hand's to the last digit, and nobody is looked for", () => {
    setAssist("off");
    assistWorld.current = { getMeshes: assert.fail, getStore: assert.fail, getHandles: assert.fail };
    for (const answer of play({ ...turning, tiltYaw: 0.0003, tiltPitch: 1e-5 })) {
      assert.deepEqual(answer, { yaw: -0.004 + 0.0003, pitch: 0.001 + 1e-5, ownYaw: -0.004 + 0.0003, ownPitch: 0.001 + 1e-5 });
    }
    setAssist("strong");
    for (const answer of play({ ...turning, gun: null })) assert.equal(answer.yaw, -0.004);
  });

  test("the more the setting says, the more it follows; only the hand's own part pays recoil off", () => {
    assistWorld.current = makeWorld([runner()]);
    const turns = ASSIST_STRENGTHS.map((word) => {
      setAssist(word);
      return play(turning).at(-1);
    });
    assert.deepEqual(ASSIST_STRENGTHS.map(strengthOf), [0, 0.35, 0.65, 1]);
    for (let i = 1; i < turns.length; i += 1) assert.ok(turns[i].yaw < turns[i - 1].yaw, `${i}`);
    // Slowed the more it says, and along the hand's own way.
    for (let i = 0; i < turns.length; i += 1) {
      const { ownYaw, ownPitch } = turns[i];
      assert.ok(ownYaw >= -0.004 && ownYaw < 0 && Math.abs(ownYaw / ownPitch + 4) < 1e-9);
      if (i > 0) assert.ok(ownYaw > turns[i - 1].ownYaw);
    }
  });

  test("a stick at rest: the view stays, also while the player walks past somebody", () => {
    setAssist("strong");
    assistWorld.current = makeWorld([runner()]);
    for (const answer of play({ push: 1, velocityX: 5 }, 120)) assert.deepEqual(answer, { yaw: 0, pitch: 0, ownYaw: 0, ownPitch: 0 });
  });

  test("a thumb that is heard of in every third frame gets as much as one in all of them", () => {
    setAssist("strong");
    const run = (every) => {
      assist.reset();
      assistWorld.current = makeWorld([runner()]);
      let yaw = 0;
      for (let i = 0; i < 90; i += every) {
        assist.step(ask({ nowMs: 1000 + i * FRAME, handYaw: -0.004 * every }), out);
        yaw += out.yaw;
      }
      return yaw;
    };
    assert.ok(run(1) < -0.004 * 90 * 1.1);
    assert.ok(Math.abs(run(3) / run(1) - 1) < 0.08, `${run(3)} and ${run(1)}`);
  });

  test("on the list: alive, up for a frame, near, within reach and in sight", () => {
    assert.deepEqual(whoIsSeen(makeWorld([runner()])), ["a"]);
    assert.deepEqual(whoIsSeen(makeWorld([{ ...runner(), disabled: true }])), []);
    assert.deepEqual(whoIsSeen(makeWorld([makeTarget("side", 6, 1.6, -15)])), []);
    assert.deepEqual(whoIsSeen(makeWorld([makeTarget("behind", 0, 1.6, 15)])), []);
    assert.deepEqual(whoIsSeen(makeWorld([makeTarget("far", 0, 1.6, -60)])), []);
    assert.deepEqual(whoIsSeen(makeWorld([runner()], [[0, 1, -7, 4, 4]])), []);
    // What stands behind him hides nobody.
    assert.deepEqual(whoIsSeen(makeWorld([runner()], [[0, 1, -16, 4, 4]])), ["a"]);
    const fallen = runner();
    fallen.handle.aliveFrom = undefined;
    assert.deepEqual(whoIsSeen(makeWorld([fallen])), []);
    // One that has just come back is there from the second frame on.
    const seen = [];
    whoIsSeen(makeWorld([runner()]), 3, {}, (list) => seen.push(list.count));
    assert.deepEqual(seen, [0, 1, 1]);
  });

  test("a wall that comes between takes him off the list within 50 ms", () => {
    const target = runner();
    const open = makeWorld([target]);
    const closed = makeWorld([target], [[0, 1, -7, 4, 4]]);
    const list = new HelpTargets();
    const counts = Array.from({ length: 20 }, (_, i) => {
      list.find(i < 10 ? open : closed, ask({ nowMs: 1000 + i * FRAME }), 56);
      return list.count;
    });
    assert.equal(counts[9], 1);
    assert.deepEqual(counts.slice(13), [0, 0, 0, 0, 0, 0, 0]);
  });

  test("a crowd: two rays a frame at most, and the nearest to the crosshair is always known", () => {
    const crowd = Array.from({ length: 30 }, (_, i) => makeTarget(`t${i}`, (i - 15) * 0.1 + 0.02, 1.6, -20));
    const list = new HelpTargets();
    for (let i = 0; i < 60; i += 1) {
      list.find(makeWorld(crowd), ask({ nowMs: 1000 + i * FRAME }), 56);
      assert.ok(list.rays <= 2);
      if (i > 0) assert.equal(list.list[0].id, "t15", `frame ${i}`);
    }
  });

  test("the speed is the way of this frame", () => {
    const list = new HelpTargets();
    const world = makeWorld([runner()]);
    for (let i = 0; i < 3; i += 1) list.find(world, ask({ nowMs: 1000 + i * FRAME }), 56);
    assert.ok(Math.abs(list.list[0].vx - 4.2) < 1e-9);
  });
});
