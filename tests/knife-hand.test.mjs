// The knife on a real body: in the hand, clear of him, away without a trace, and with its streak and its sounds.
// (Its strikes are in claw-strikes.test.mjs, its tricks in knife-tricks.test.mjs.)
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";
import { BLOWS, createClawFencer, FIGHTERS, THREE } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";

const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { KnifeTrail } = await loadModule("/src/game/scene/runtime/knife-trail.ts");
const { getKnifeSounds, KnifeSounds, knifeSoundUrls } = await loadModule("/src/game/audio/knife-sounds.ts");

const ON = { armed: false, free: true, inAir: false };
/** The place of the claw that meets him, on the knife. */
const CLAW = [0, -0.0688, 0.1115];

/** The knife as the hand has it. */
function inHand({ skeleton, knife }) {
  const [at, turn, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  skeleton.right.hand.matrixWorld.decompose(at, turn, size);
  return knife.model.root.position.clone().sub(at).applyQuaternion(turn.invert());
}

describe("the knife on a body", () => {
  test("is in the hand at rest, on both bodies and for every pair of eyes", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        const he = await createClawFencer(id, own);
        he.draw(60);
        assert.ok(he.knife.model.root.visible);
        assert.ok(inHand(he).length() < 0.16, `${id}, own ${own}: ${inHand(he).length()} m from the wrist`);
      }
    }
  });

  test("from outside a knee that comes up stays clear of it", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const he = await createClawFencer(id, 0);
      const names = new Map();
      he.skeleton.model.traverse((one) => names.set(one.name.replace(/^mixamorig:?/, ""), one));
      const at = (name) => new THREE.Vector3().setFromMatrixPosition(names.get(name).matrixWorld).sub(he.body.eye);
      let now = he.draw(60);
      let deepest = 1;
      let last = null;
      for (const [ms, speed, crouch] of [
        [1500, 7.5, 0], [500, 0, 0], [500, 0, 1], [900, 2.5, 1], [500, 0, 0], [900, 7.5, 0],
        [60, 0, 0], [500, 0, 1], [300, 0, 0], [1300, 7.5, 0], [100, 0, 1], [500, 0, 1],
        [300, 0, 0], [1000, -4.5, 0], [400, 0, 1], [700, 7.5, 0],
      ]) {
        for (const from = now; now < from + ms; now += 1000 / 60) {
          he.input.velocityForward += (speed - he.input.velocityForward) * 0.12;
          he.input.sprint += (Number(speed > 6) - he.input.sprint) * 0.15;
          he.input.crouch += (crouch - he.input.crouch) * 0.15;
          he.body.speed = he.input.velocityForward;
          he.step(now, 1 / 60);
          for (const side of ["Right", "Left"]) {
            const thigh = new THREE.Line3(at(`${side}UpLeg`), at(`${side}Leg`));
            for (const place of [he.on([0, 0, 0.05]), he.on(CLAW)]) {
              deepest = Math.min(deepest, thigh.closestPointToPoint(place, true, new THREE.Vector3()).distanceTo(place) - 0.085);
            }
          }
          const hand = he.joint("hand");
          if (last) assert.ok(hand.distanceTo(last) < 0.13, `${id}: ${hand.distanceTo(last)} m in a frame`);
          last = hand;
        }
      }
      assert.ok(deepest > 0.005, `${id}: ${(deepest * 100).toFixed(1)} cm in his thigh`);
    }
  });

  test("on Classic V in the middle of a trick and a gun move the knife no faster than itself", async () => {
    for (const at of [80, 160, 240]) {
      const he = await createClawFencer("m-noedge", 1);
      he.body.softView = false;
      let now = he.draw(60);
      let last = null;
      const step = (what) => {
        he.step(now, 1 / 60);
        const seen = he.knife.model.root.visible ? inHand(he) : null;
        if (last && seen) assert.ok(seen.distanceTo(last) < 0.08, `${what}: ${(seen.distanceTo(last) * 100).toFixed(1)} cm in the hand at ${now}`);
        last = seen;
        now += 1000 / 60;
      };
      he.state.ask();
      for (const from = now; now < from + at;) step("a trick");
      assert.equal(he.state.view.doing, "looking");
      // Seen by his own eyes all along: only the way it is mixed is looked at here.
      he.body.firstPerson = false;
      for (const from = now; now < from + 500;) step("V");
    }
  });

  test("on Classic a gun takes hand and knife out of a strike, and gives them back, without a jump", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        for (const [weight, at] of [["light", 60], ["light", 130], ["heavy", 250], ["heavy", 400]]) {
          const he = await createClawFencer(id, own);
          Object.assign(he, { clips: true, meets: "none" });
          he.body.softView = false;
          let now = he.draw(144);
          let last = null;
          let most = 0;
          const step = () => {
            he.step(now, 1 / 144);
            now += 1000 / 144;
            const at = { hand: he.joint("hand"), elbow: he.joint("fore"), ...(he.knife.model.root.visible ? { knife: he.on([0, 0, 0]) } : {}) };
            for (const [key, place] of Object.entries(at)) if (last?.[key]) most = Math.max(most, place.distanceTo(last[key]) * 144);
            last = at;
          };
          he.melee.press(now, weight);
          for (const from = now; now < from + at;) step();
          he.has = false;
          for (const from = now; now < from + 500;) step();
          he.has = true;
          for (const from = now; now < from + 700;) step();
          assert.ok(most < 28, `${id}, own ${own}, ${weight} after ${at} ms: ${most.toFixed(1)} m/s`);
        }
      }
    }
  });

  test("a frame that stands changes nothing", async () => {
    const he = await createClawFencer("m-noedge", 1);
    const now = he.draw(60);
    he.step(now, 1 / 60);
    const before = he.tip();
    for (let i = 0; i < 5; i += 1) he.step(now, 0);
    assert.ok(he.tip().distanceTo(before) < 1e-5);
  });
});

describe("a strike of the knife", () => {
  test("stays clear of his eye and never goes out of his far side", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        for (const [blow, weight, before, air] of BLOWS) {
          const he = await createClawFencer(id, own);
          let now = he.draw(144);
          if (air) he.input.grounded = false;
          for (let i = 0; i < before; i += 1) now = he.strike("light", now, 144, MELEE.knife.nextMs);
          const aim = he.aim.clone().sub(he.body.eye);
          he.strike(weight, now, 144, 1100, (ms) => {
            const what = `${id}, own ${own}, ${blow} after ${Math.round(ms)} ms`;
            const blade = new THREE.Line3(he.on([0, 0, 0.03]), he.on(CLAW));
            const eye = new THREE.Vector3();
            assert.ok(blade.closestPointToPoint(eye, true, new THREE.Vector3()).length() > 0.12, `${what}: ${blade.closestPointToPoint(eye, true, new THREE.Vector3()).length().toFixed(3)} m from his eye`);
            assert.ok(he.tip().z > aim.z - 0.13, `${what}: ${((aim.z - he.tip().z) * 100).toFixed(0)} cm into him`);
          });
        }
      }
    }
  });

  test("the same one twice is not a copy", async () => {
    const he = await createClawFencer("m-noedge", 1);
    let now = he.draw(60);
    const ways = [];
    for (let i = 0; i < 4; i += 1) {
      const way = [];
      now = he.strike("light", now, 60, MELEE.knife.nextMs, () => way.push(he.tip()));
      ways.push([he.melee.view.blow, way]);
    }
    assert.equal(ways[0][0], ways[3][0]);
    assert.ok(Math.max(...ways[0][1].map((place, i) => place.distanceTo(ways[3][1][i]))) > 0.01);
  });

  test("somebody he runs into late: the hand goes there, and does not jump", async () => {
    const he = await createClawFencer("m-noedge", 0);
    let now = he.draw(60);
    he.meets = "none";
    he.melee.press(now);
    let last = he.joint("hand");
    const from = now;
    let gap = 1;
    for (; now < from + 350; now += 5) {
      if (now - from >= MELEE.knife.landMs + 15) {
        he.meets = "target";
        he.aim.set(0.05, 1.7, -0.75);
      }
      he.step(now, 1 / 200);
      const way = he.joint("hand").distanceTo(last);
      assert.ok(way < 0.14, `${way} m after ${now - from} ms`);
      last = he.joint("hand");
      gap = Math.min(gap, he.on(CLAW).distanceTo(he.aim.clone().sub(he.body.eye)));
    }
    assert.ok(he.melee.view.landed);
    assert.ok(gap < 0.15, `${gap} m from it`);
  });
});

describe("the streak of the edge", () => {
  const createModel = () => {
    const model = { root: new THREE.Group(), sockets: { edgeHeel: new THREE.Object3D(), edgeEnd: new THREE.Object3D() } };
    model.sockets.edgeEnd.position.set(0, 0, 0.12);
    model.root.add(model.sockets.edgeHeel, model.sockets.edgeEnd);
    return model;
  };
  const model = createModel();
  const drawn = (trail) => trail.root.children[0].geometry.drawRange.count;

  test("comes with every strike, is gone soon after it, and never needs another buffer", () => {
    // (Of a heavy one the claw tears on after the stop.)
    for (const [weight, air, untilMs] of [["light", false, 90], ["light", true, 130], ["heavy", false, 190], ["heavy", true, 150]]) {
      const melee = new Melee();
      melee.inEmptyHand = "fantail";
      const trail = new KnifeTrail();
      const { geometry } = trail.root.children[0];
      const arrays = () => [geometry.attributes.position.array, geometry.attributes.trail.array, geometry.index.array];
      const before = arrays();
      assert.equal(drawn(trail), Infinity, "whole at first, so that it is built before play");
      melee.press(1000, weight);
      let first = null;
      let lastOf = null;
      let landed = null;
      for (let now = 1000; now < 2200; now += 5) {
        melee.step({ ...ON, inAir: air }, now, () => false);
        model.root.position.set(Math.sin(now / 60) * 0.4, 1.4, -0.5);
        model.root.updateMatrixWorld(true);
        trail.step(melee.view, model, true, now);
        if (melee.view.landed) landed ??= now;
        if (drawn(trail) > 0 && Number.isFinite(drawn(trail))) {
          first ??= now;
          lastOf = now;
          assert.ok(geometry.attributes.position.array.every(Number.isFinite));
        }
      }
      assert.ok(first > 1000 && landed !== null);
      assert.ok(lastOf - landed <= untilMs + 150, `${melee.view.blow}: ${lastOf - landed} ms after the landing`);
      assert.ok(arrays().every((array, i) => array === before[i]));
      trail.dispose();
    }
  });

  test("ends by the clock of the game also without the knife in the picture, and is gone in the menu", async () => {
    for (const leaves of ["the picture", "for the menu"]) {
      const he = await createClawFencer("m-noedge", 1);
      const { root, sockets } = createModel();
      Object.assign(he.knife.model, { root, sockets });
      const trail = (he.knife.trail = new KnifeTrail());
      trail.clear();
      let now = he.strike("light", he.draw(200), 200, MELEE.knife.landMs + 10);
      assert.ok(drawn(trail) > 0);
      if (leaves === "for the menu") he.hand.reset();
      else {
        for (const from = now; now < from + 155; now += 5) {
          he.body.nowMs = now;
          he.hand.draw(he.knife, he.body, false);
        }
      }
      assert.equal(drawn(trail), 0, leaves);
    }
  });

  test("a frame that stands draws the same one, and bare fists have none", () => {
    const melee = new Melee();
    melee.inEmptyHand = "fantail";
    const trail = new KnifeTrail();
    trail.clear();
    const { geometry } = trail.root.children[0];
    melee.press(1000);
    let now = 1000;
    for (; now < 1000 + MELEE.knife.landMs + 5; now += 5) {
      melee.step(ON, now, () => false);
      model.root.position.set((now - 1000) / 200, 1.4, -0.5);
      model.root.updateMatrixWorld(true);
      trail.step(melee.view, model, true, now);
    }
    assert.ok(drawn(trail) > 0);
    const before = geometry.attributes.position.array.slice();
    for (let i = 0; i < 4; i += 1) trail.step(melee.view, model, true, now - 5);
    assert.deepEqual(geometry.attributes.position.array, before);
    const fists = new Melee();
    const none = new KnifeTrail();
    none.clear();
    fists.press(1000);
    for (now = 1000; now < 1300; now += 5) {
      fists.step(ON, now, () => false);
      model.root.position.x += 0.05;
      model.root.updateMatrixWorld(true);
      none.step(fists.view, model, true, now);
      assert.equal(drawn(none), 0);
    }
  });
});

describe("the sounds of the knife", () => {
  test("every file is there and none too many", () => {
    const urls = getKnifeSounds("fantail").flatMap((sound) => knifeSoundUrls("fantail", sound));
    for (const url of urls) assert.ok(existsSync(`public${url}`), url);
    const folder = `public${urls[0].slice(0, urls[0].lastIndexOf("/"))}`;
    assert.equal(readdirSync(folder).filter((name) => name.endsWith(".flac")).length, urls.length);
  });
  test("a missing file is silence", () => {
    const bank = new KnifeSounds();
    bank.strike({ currentTime: 1 }, {}, "slash", 0);
    bank.land({ currentTime: 1 }, {}, "cut");
    bank.hand({ currentTime: 1 }, {}, "tick", 1, 1);
    bank.stop({ currentTime: 1 }, "hand");
  });
});
