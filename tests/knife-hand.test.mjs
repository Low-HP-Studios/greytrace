// The knife on a real body: in the hand, at the place of the hit, away without a trace, and nothing jumps.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES as FILES, loadBody } from "./real-body.mjs";

const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { PunchMotion } = await loadModule("/src/game/anim/punch.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { KnifeCount, KnifeState } = await loadModule("/src/game/melee/knife-state.ts");
const { createKnifeBody, KnifeHand } = await loadModule("/src/game/scene/runtime/knife-hand.ts");
const { KNIFE_TIMES } = await loadModule("/src/game/scene/runtime/knife-show.ts");
const { createStanceSkeleton } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");
const { getMeleeLook } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");
const { KNIFE_SOUNDS, KnifeSounds, knifeSoundUrls } = await loadModule("/src/game/audio/knife-sounds.ts");

const BODIES = { "m-noedge": FILES.male, "f-swat": FILES.female };
const EYE_BELOW_HEAD = 0.085;
const ON = { armed: false, free: true, inAir: false };
const look = getMeleeLook("rigger");

async function createFencer(id, own) {
  const model = await loadBody(BODIES[id]);
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  root.add(model);
  root.updateMatrixWorld(true);
  const motion = new HumanMotion(new HumanBody(model, null));
  const skeleton = createStanceSkeleton(model);
  const melee = new Melee();
  melee.inEmptyHand = "rigger";
  const trunk = new PunchMotion();
  const hand = new KnifeHand();
  const state = new KnifeState(KNIFE_TIMES, () => 0.5);
  const knife = { look, model: { root: new THREE.Group(), ring: new THREE.Group(), light() {} }, trail: { step() {} } };
  const body = Object.assign(createKnifeBody(), {
    holds: getMeleeHolds("rigger", id), rest: look.rest[id], doing: state.view, strike: melee.view, count: new KnifeCount(), firstPerson: own === 1, own,
  });
  body.eye.set(0, 1.6, 0);
  const input = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false,
    crouch: 0, lean: 0, sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: own, pistol: 0, empty: 1,
  };
  const frame = { far: 0, low: 0, inAir: false, empty: true, knife: true, dash: 0, sliding: false };
  const he = {
    melee, hand, state, knife, body, input, skeleton, has: true,
    aim: new THREE.Vector3(0, 1.4, -0.8),
    step(now, dt) {
      melee.shown.aim.copy(he.aim);
      melee.shown.meets = "target";
      melee.step({ ...ON, armed: !he.has, inAir: !input.grounded }, now, () => {
        melee.strike.kind = "target";
        return true;
      });
      state.step({ model: "there", empty: he.has, busy: false, strike: melee.view }, now);
      hand.undo();
      frame.inAir = !input.grounded;
      trunk.step(melee.view, melee.row, frame, dt);
      input.punch = trunk.idle ? null : trunk.cue;
      motion.update(input, dt);
      root.updateMatrixWorld(true);
      const { head } = motion.body;
      root.position.set(head.x, 1.6 + EYE_BELOW_HEAD - head.y - (own ? 0 : motion.bow), own ? head.z : 0);
      root.updateMatrixWorld(true);
      Object.assign(body, { row: melee.row, nowMs: now, dt });
      if (state.view.doing !== "away") hand.take(knife, body, skeleton, null);
      root.updateMatrixWorld(true);
      hand.draw(knife, body, state.view.doing !== "away");
    },
    tip: () => new THREE.Vector3().fromArray(look.sockets.tip.at).applyQuaternion(knife.model.root.quaternion).add(knife.model.root.position),
    /** The knife as the hand has it. */
    inHand() {
      const [at, turn, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
      skeleton.right.hand.matrixWorld.decompose(at, turn, size);
      return knife.model.root.position.clone().sub(at).applyQuaternion(turn.invert());
    },
  };
  return he;
}
/** Until it is drawn and rests. */
function draw(he, rate) {
  let now = 1000;
  for (; now < 2200; now += 1000 / rate) he.step(now, 1 / rate);
  return now;
}

describe("the knife on a body", () => {
  for (const id of Object.keys(BODIES)) {
    for (const own of [1, 0]) {
      const text = `${id}, ${own ? "his own eyes" : "from outside"}`;
      test(`is in the hand, and its tip is where the hit is: ${text}`, async () => {
        const he = await createFencer(id, own);
        let now = draw(he, 60);
        const held = he.inHand();
        assert.ok(held.length() < 0.16, `${held.length()} m from the wrist`);
        assert.ok(he.knife.model.root.visible);
        const blows = [];
        for (const flies of [false, false, false, true]) {
          he.input.grounded = !flies;
          he.melee.press(now);
          let gap = null;
          const { serial } = he.melee.view;
          for (const from = now; now < from + 700; now += 1000 / 60) {
            he.step(now, 1 / 60);
            assert.ok(he.inHand().distanceTo(held) < 0.002, "it stays in the hand as it is");
            if (gap !== null || he.melee.view.serial === serial || !he.melee.view.landed) continue;
            gap = he.tip().distanceTo(he.aim);
            blows.push(he.melee.view.blow);
            assert.ok(now - from <= MELEE[flies ? "flying" : "punch"].landMs + 35);
          }
          assert.ok(gap < (own ? 0.05 : 0.08), `${blows.at(-1)}: ${(gap * 100).toFixed(1)} cm from it`);
        }
        assert.deepEqual(blows, ["slash", "back", "stab", "flying"]);
      });
    }
  }

  test("nothing jumps when it comes, strikes, is looked at and goes, whenever that is cut", async () => {
    for (const own of [1, 0]) {
      for (const cutAt of [30, 90, 200, 420]) {
        const he = await createFencer("m-noedge", own);
        let now = 1000;
        let last = null;
        let wasVisible = false;
        const run = (ms, what) => {
          for (const from = now; now < from + ms; now += 5) {
            he.step(now, 1 / 200);
            const { root } = he.knife.model;
            const at = [root.position.clone(), new THREE.Vector3().setFromMatrixPosition(he.skeleton.right.hand.matrixWorld)];
            if (last && wasVisible && root.visible) {
              at.forEach((place, i) => assert.ok(place.distanceTo(last[i]) < 0.14, `${what}, own ${own}, cut at ${cutAt}: ${["knife", "hand"][i]} ${(place.distanceTo(last[i]) * 100).toFixed(1)} cm in one frame after ${now - from} ms`));
            }
            last = at;
            wasVisible = root.visible;
          }
        };
        run(cutAt, "coming");
        he.melee.press(now);
        run(cutAt, "a strike out of the draw");
        he.has = false;
        run(Math.min(cutAt, 160), "going");
        he.has = true;
        run(900, "back again");
        he.state.ask();
        run(cutAt, "a look");
        he.melee.press(now);
        run(700, "a strike out of the look");
        he.has = false;
        run(400, "a gun");
        assert.equal(he.knife.model.root.visible, false);
      }
    }
  });

  test("on Classic V in the middle of a spin and a gun move the knife no faster than itself", async () => {
    for (const at of [1780, 1880, 1980]) {
      const he = await createFencer("m-noedge", 1);
      he.body.softView = false;
      let now = draw(he, 60);
      let last = null;
      const step = (what) => {
        he.step(now, 1 / 60);
        const seen = he.knife.model.root.visible ? he.inHand() : null;
        const turn = he.knife.model.root.quaternion.clone();
        if (last && seen) {
          assert.ok(seen.distanceTo(last.seen) < 0.08, `${what}: ${(seen.distanceTo(last.seen) * 100).toFixed(1)} cm in the hand at ${now}`);
          assert.ok(turn.angleTo(last.turn) < 1.2, `${what}: ${turn.angleTo(last.turn).toFixed(2)} rad at ${now}`);
        }
        last = seen && { seen, turn };
        now += 1000 / 60;
      };
      he.state.ask();
      for (const from = now; now < from + at;) step("look");
      assert.equal(he.state.view.doing, "looking");
      // Seen by his own eyes all along: only the way it is mixed is looked at here.
      he.body.firstPerson = false;
      for (const from = now; now < from + 500;) step("V");
    }

    const he = await createFencer("m-noedge", 1);
    he.body.softView = false;
    let now = draw(he, 60);
    const before = he.knife.model.root.position.clone();
    he.has = false;
    const { upper } = he.skeleton.right;
    const jump = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.2);
    for (let last = before, n = 0; n < 9; n += 1, now += 1000 / 60) {
      he.step(now, 1 / 60);
      // The gun has the hand in one frame.
      upper.quaternion.multiply(jump);
      upper.updateMatrixWorld(true);
      he.hand.draw(he.knife, he.body, true);
      const at = he.knife.model.root.position.clone();
      assert.equal(he.state.view.doing, "going");
      assert.ok(at.distanceTo(last) < 0.14, `${n}: ${(at.distanceTo(last) * 100).toFixed(1)} cm`);
      last = at;
    }
  });

  test("a frame that stands changes nothing", async () => {
    const he = await createFencer("m-noedge", 1);
    const now = draw(he, 60);
    he.step(now, 1 / 60);
    const before = he.tip();
    for (let i = 0; i < 5; i += 1) he.step(now, 0);
    assert.ok(he.tip().distanceTo(before) < 1e-5);
  });
});

describe("the sounds of the knife", () => {
  test("every file is there and none too many", () => {
    const urls = KNIFE_SOUNDS.flatMap((sound) => knifeSoundUrls("rigger", sound));
    for (const url of urls) assert.ok(existsSync(`public${url}`), url);
    const folder = `public${urls[0].slice(0, urls[0].lastIndexOf("/"))}`;
    assert.equal(readdirSync(folder).filter((name) => name.endsWith(".flac")).length, urls.length);
  });
  test("a missing file is silence", () => {
    const bank = new KnifeSounds();
    bank.strike({ currentTime: 1 }, {}, "slash", 0);
    bank.land({ currentTime: 1 }, {}, "cut");
    bank.hand({ currentTime: 1 }, {}, "draw", 1, 1, 0);
    bank.stop({ currentTime: 1 }, "hand");
  });
});
