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
const { BLOWS, KnifeTrail } = await loadModule("/src/game/scene/runtime/knife-strikes.ts");
const { KNIFE_TIMES } = await loadModule("/src/game/scene/runtime/knife-show.ts");
const { Parkour } = await loadModule("/src/game/scene/runtime/parkour.ts");
const { ViewChange } = await loadModule("/src/game/scene/runtime/view-change.ts");
const { solveArmIK } = await loadModule("/src/game/scene/runtime/arm-ik.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { createStanceSkeleton } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");
const { getMeleeLook } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");
const { getKnifeSounds, KnifeSounds, knifeSoundUrls } = await loadModule("/src/game/audio/knife-sounds.ts");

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
    melee, hand, state, knife, body, input, skeleton, has: true, free: true, meets: "target",
    aim: new THREE.Vector3(0, 1.4, -0.8),
    step(now, dt) {
      melee.shown.aim.copy(he.aim);
      melee.shown.meets = he.meets;
      melee.step({ ...ON, free: he.free, armed: !he.has, inAir: !input.grounded }, now, () => {
        if (he.meets !== "none") melee.strike.kind = he.meets;
        return he.meets !== "none";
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
      he.arms?.(dt);
      root.updateMatrixWorld(true);
      hand.draw(knife, body, state.view.doing !== "away");
    },
    tip: () => new THREE.Vector3().fromArray(look.sockets.tip.at).applyQuaternion(knife.model.root.quaternion).add(knife.model.root.position),
    /** A place on the edge, so far from the middle of the grip. */
    edge: (z) => new THREE.Vector3(0, -0.015, z).applyQuaternion(knife.model.root.quaternion).add(knife.model.root.position),
    joint: (name) => new THREE.Vector3().setFromMatrixPosition(skeleton.right[name].matrixWorld),
    /** The knife as the hand has it. */
    inHand() {
      const [at, turn, size] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
      skeleton.right.hand.matrixWorld.decompose(at, turn, size);
      return knife.model.root.position.clone().sub(at).applyQuaternion(turn.invert());
    },
  };
  return he;
}
/** A gun takes the hand over as in the game: the arm goes to its hold, and `Parkour.keepHands` brings the hand there. */
function withGun(he) {
  const { hand, skeleton, knife, body } = he;
  const parkour = new Parkour();
  const elbows = new ViewChange();
  const sim = new MovementSim(LAB_WORLD);
  sim.reset(0, 0, 0, 0);
  const stands = sim.advance(1000, 0);
  const [gun, feet, hold, down] = [{}, new THREE.Vector3(), new THREE.Vector3(0.14, 1.36, -0.22), new THREE.Vector3(0.3, -1, 0)];
  const turn = new THREE.Quaternion();
  const { take } = hand;
  he.arms = (dt) => {
    const armed = !he.has;
    parkour.step(stands, feet, 0, 0, 0, false, dt);
    if (armed) {
      hand.leave(skeleton, body);
      solveArmIK(skeleton.right, hold, turn, down, 1);
    } else {
      take.call(hand, knife, body, skeleton, null);
      // Any turn will do for the gun, so the one the hand has.
      skeleton.right.hand.getWorldQuaternion(turn);
    }
    parkour.keepHands(skeleton, armed ? gun : null, body.firstPerson ? body.eye : null);
    elbows.keepElbows(skeleton, 0, dt, armed);
    if (armed && he.state.view.doing !== "away") hand.pose(knife, body, skeleton);
  };
  hand.take = () => {};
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
            assert.ok(he.inHand().distanceTo(held) < (flies ? 0.05 : 0.002), "it stays in the hand as it is, and turns over about its middle");
            if (gap !== null || he.melee.view.serial === serial || !he.melee.view.landed) continue;
            // A slash is on its way through him in that frame: it is the outer half of the edge that has to be there.
            gap = new THREE.Line3(he.edge(0.1), he.tip()).closestPointToPoint(he.aim, true, new THREE.Vector3()).distanceTo(he.aim);
            blows.push(he.melee.view.blow);
            assert.ok(now - from <= MELEE[flies ? "flying" : "punch"].landMs + 35);
          }
          assert.ok(gap < (own ? 0.05 : 0.08), `${blows.at(-1)}: ${(gap * 100).toFixed(1)} cm from it`);
        }
        assert.deepEqual(blows, ["slash", "back", "stab", "flying"]);
      });
    }
  }

  test("from outside a knee that comes up pushes it ahead of it", async () => {
    for (const id of Object.keys(BODIES)) {
      const he = await createFencer(id, 0);
      const bones = new Map();
      he.skeleton.model.traverse((one) => bones.set(one.name.replace(/^mixamorig:?/, ""), new THREE.Vector3()));
      const at = (name) => bones.get(name).setFromMatrixPosition(he.skeleton.model.getObjectByProperty("name", names.get(name)).matrixWorld);
      const names = new Map();
      he.skeleton.model.traverse((one) => names.set(one.name.replace(/^mixamorig:?/, ""), one.name));
      let now = draw(he, 60);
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
          Object.assign(he.body, { low: he.input.crouch, sprints: speed > 6, speed: he.input.velocityForward });
          he.step(now, 1 / 60);
          for (const side of ["Right", "Left"]) {
            const thigh = new THREE.Line3(at(`${side}UpLeg`), at(`${side}Leg`));
            for (const z of [0.07, 0.11, 0.15]) {
              const place = new THREE.Vector3(0, 0, z).applyQuaternion(he.knife.model.root.quaternion).add(he.knife.model.root.position);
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

  test("a gun that takes the hand out of a strike: neither hand nor elbow jumps", async () => {
    for (const id of Object.keys(BODIES)) {
      for (const own of [1, 0]) {
        for (const blow of ["slash", "back", "stab", "flying"]) {
          for (const at of [100, 140, 180, 260, 340]) {
            const he = await createFencer(id, own);
            withGun(he);
            he.meets = "none";
            he.aim.set(0, 1.6, -1.6);
            let now = strikeUntil(he, blow, draw(he, 200), 5);
            const from = now;
            const last = { hand: he.joint("hand"), fore: he.joint("fore") };
            for (; now < from + at + 400; now += 5) {
              if (now - from >= at) he.has = false;
              he.step(now, 1 / 200);
              for (const name of ["hand", "fore"]) {
                const is = he.joint(name);
                const step = is.distanceTo(last[name]);
                if (now - from >= at) assert.ok(step < 0.065, `${id}, own ${own}, ${blow} cut at ${at}: ${name} ${(step * 100).toFixed(1)} cm after ${Math.round(now - from - at)} ms`);
                last[name] = is;
              }
            }
            assert.ok(he.joint("hand").distanceTo(new THREE.Vector3(0.14, 1.36, -0.22)) < 0.03, "at the gun");
          }
        }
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

/** Strikes until this one is on, each of them to its end. Gives the time now. */
function strikeUntil(he, blow, now, dt) {
  const before = blow === "flying" ? 0 : ["slash", "back", "stab"].indexOf(blow);
  for (let i = 0; i < before; i += 1) {
    he.melee.press(now);
    for (const from = now; now < from + 560; now += dt) he.step(now, dt / 1000);
  }
  he.input.grounded = blow !== "flying";
  for (const from = now; now < from + 200; now += dt) he.step(now, dt / 1000);
  he.melee.press(now);
  return now;
}
// (Its heavy ones are the stab and the flying one again.)
const NAMES = Object.keys(BLOWS).filter((blow) => blow !== "hook" && blow !== "talon");

describe("the strikes of the knife", () => {
  test("stay clear of his face and of his own arm, and never go out of his far side", async () => {
    for (const id of Object.keys(BODIES)) {
      for (const own of [1, 0]) {
        for (const blow of NAMES) {
          const he = await createFencer(id, own);
          const dt = 1000 / 144;
          let now = strikeUntil(he, blow, draw(he, 144), dt);
          for (const from = now; now < from + 900; now += dt) {
            he.step(now, dt / 1000);
            assert.equal(he.melee.view.active ? he.melee.view.blow : blow, blow);
            const what = `${id}, own ${own}, ${blow} after ${Math.round(now - from)} ms`;
            const blade = new THREE.Line3(he.edge(0.05), he.tip());
            const at = new THREE.Vector3();
            const eye = new THREE.Vector3(0, 1.6, 0);
            assert.ok(blade.closestPointToPoint(eye, true, at).distanceTo(eye) > 0.2, `${what}: at his eye`);
            const arm = new THREE.Line3(he.joint("fore"), he.joint("hand"));
            for (const share of [0, 0.25, 0.5, 0.75, 0.9]) {
              const place = arm.at(share, new THREE.Vector3());
              assert.ok(blade.closestPointToPoint(place, true, at).distanceTo(place) > 0.05, `${what}: at his arm`);
            }
            assert.ok(he.tip().z > he.aim.z - 0.13, `${what}: ${((he.aim.z - he.tip().z) * 100).toFixed(0)} cm into him`);
          }
          assert.ok(!he.melee.view.active);
        }
      }
    }
  });

  test("nothing of the arm jumps when one is cut, at every frame rate", async () => {
    // In one frame of 5 ms: metres for places, radians for the forearm.
    const most = { hand: 0.115, fore: 0.115, tip: 0.165, roll: 0.7 };
    for (const own of [1, 0]) {
      for (const rate of [60, 144, 200]) {
        for (const blow of NAMES) {
          for (const cut of rate === 200 ? ["none", "gun", "edge", "ground", "view"] : ["none", "view"]) {
            for (const at of cut === "none" ? [0] : [20, 90, 160]) {
              const he = await createFencer("m-noedge", own);
              const dt = 1000 / rate;
              let now = strikeUntil(he, blow, draw(he, rate), dt);
              let last = null;
              let seen = own;
              for (const from = now; now < from + 600; now += dt) {
                if (cut !== "none" && now - from >= at) {
                  if (cut === "gun") he.has = false;
                  if (cut === "edge") he.free = false;
                  if (cut === "ground") he.input.grounded = true;
                  if (cut === "view") {
                    seen = Math.min(1, Math.max(0, seen + (own ? -1 : 1) * (dt / 240)));
                    he.body.firstPerson = own === 0;
                    he.body.own = he.input.firstPerson = seen;
                  }
                }
                he.step(now, dt / 1000);
                const is = { hand: he.joint("hand"), fore: he.joint("fore"), tip: he.tip(), roll: he.skeleton.right.fore.getWorldQuaternion(new THREE.Quaternion()) };
                const shown = he.knife.model.root.visible;
                if (last && shown) {
                  for (const [name, limit] of Object.entries(most)) {
                    const step = name === "roll" ? is.roll.angleTo(last.roll) : is[name].distanceTo(last[name]);
                    assert.ok(step * Math.min(1, rate / 200) < limit, `own ${own}, ${rate} fps, ${blow}, ${cut} at ${at}: ${name} ${step.toFixed(3)} after ${Math.round(now - from)} ms`);
                  }
                }
                last = shown ? is : null;
              }
            }
          }
        }
      }
    }
  });

  test("the same one twice is not a copy, and the stab out of the air ends in the fist again", async () => {
    const he = await createFencer("m-noedge", 1);
    let now = draw(he, 60);
    const held = he.inHand();
    const ways = [];
    for (let i = 0; i < 4; i += 1) {
      he.melee.press(now);
      const way = [];
      for (const from = now; now < from + 560; now += 1000 / 60) {
        he.step(now, 1 / 60);
        way.push(he.tip());
      }
      ways.push([he.melee.view.blow, way]);
    }
    assert.equal(ways[0][0], ways[3][0]);
    assert.ok(Math.max(...ways[0][1].map((place, i) => place.distanceTo(ways[3][1][i]))) > 0.01);
    const turned = () => he.skeleton.right.hand.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(he.knife.model.root.quaternion);
    const before = turned();
    he.input.grounded = false;
    he.melee.press(now);
    let most = 0;
    for (const from = now; now < from + 700; now += 1000 / 60) {
      if (now - from > 200) he.input.grounded = true;
      he.step(now, 1 / 60);
      most = Math.max(most, turned().angleTo(before));
    }
    assert.ok(most > 2.8, "turned over in the hand");
    assert.ok(turned().angleTo(before) < 0.01);
    assert.ok(he.inHand().distanceTo(held) < 0.002);
  });

  test("somebody he runs into late: the hand goes there, and does not jump", async () => {
    const he = await createFencer("m-noedge", 0);
    let now = draw(he, 60);
    he.meets = "none";
    he.melee.press(now);
    let last = he.joint("hand");
    const from = now;
    let gap = 1;
    for (; now < from + 260; now += 5) {
      if (now - from >= MELEE.punch.landMs + 15) {
        he.meets = "target";
        he.aim.set(0.05, 1.85, -0.75);
      }
      he.step(now, 1 / 200);
      assert.ok(he.joint("hand").distanceTo(last) < 0.115, `${he.joint("hand").distanceTo(last)} m after ${now - from} ms`);
      last = he.joint("hand");
      gap = Math.min(gap, new THREE.Line3(he.edge(0.05), he.tip()).closestPointToPoint(he.aim, true, new THREE.Vector3()).distanceTo(he.aim));
    }
    assert.ok(he.melee.view.landed);
    assert.ok(gap < 0.12, `${gap} m from it`);
  });
});

describe("the streak of the edge", () => {
  const model = { root: new THREE.Group(), sockets: { edgeHeel: new THREE.Object3D(), edgeEnd: new THREE.Object3D() } };
  model.sockets.edgeEnd.position.set(0, 0, -0.12);
  model.root.add(model.sockets.edgeHeel, model.sockets.edgeEnd);
  const drawn = (trail) => trail.root.children[0].geometry.drawRange.count;

  test("comes with the strike, is gone 105 ms after it, and never needs another buffer", () => {
    const melee = new Melee();
    melee.inEmptyHand = "rigger";
    const trail = new KnifeTrail(model);
    const { geometry } = trail.root.children[0];
    const arrays = [geometry.attributes.position.array, geometry.attributes.trail.array, geometry.index.array];
    assert.equal(drawn(trail), Infinity, "whole at first, so that it is built before play");
    melee.press(1000);
    let first = null;
    let lastOf = null;
    let landed = null;
    for (let now = 1000; now < 1700; now += 5) {
      melee.step(ON, now, () => false);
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
    assert.ok(lastOf - landed <= 70 + 105, `${lastOf - landed} ms after the landing`);
    assert.deepEqual([geometry.attributes.position.array, geometry.attributes.trail.array, geometry.index.array].map((array, i) => array === arrays[i]), [true, true, true]);
    trail.dispose();
  });

  test("ends by the clock of the game also without the knife in the picture, and is gone in the menu", async () => {
    for (const leaves of ["the picture", "for the menu"]) {
      const he = await createFencer("m-noedge", 1);
      const { root } = he.knife.model;
      he.knife.model.sockets = { edgeHeel: new THREE.Object3D(), edgeEnd: new THREE.Object3D() };
      he.knife.model.sockets.edgeEnd.position.set(0, 0, 0.12);
      root.add(...Object.values(he.knife.model.sockets));
      const trail = (he.knife.trail = new KnifeTrail(he.knife.model));
      trail.clear();
      let now = strikeUntil(he, "slash", draw(he, 200), 5);
      for (const from = now; now < from + 120; now += 5) he.step(now, 1 / 200);
      assert.ok(drawn(trail) > 0);
      if (leaves === "for the menu") he.hand.reset();
      else {
        for (const from = now; now < from + 110; now += 5) {
          he.body.nowMs = now;
          he.hand.draw(he.knife, he.body, false);
        }
      }
      assert.equal(drawn(trail), 0, leaves);
    }
  });

  test("a frame that stands draws the same one, and bare fists have none", () => {
    const melee = new Melee();
    melee.inEmptyHand = "rigger";
    const trail = new KnifeTrail(model);
    trail.clear();
    const { geometry } = trail.root.children[0];
    melee.press(1000);
    let now = 1000;
    for (; now < 1115; now += 5) {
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
    const none = new KnifeTrail(model);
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
    const urls = getKnifeSounds("rigger").flatMap((sound) => knifeSoundUrls("rigger", sound));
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
