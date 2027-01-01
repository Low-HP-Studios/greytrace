// The tricks of the karambit: no press is lost, one flows into the next, nothing jumps, and the crosshair stays free.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES as FILES, loadBody } from "./real-body.mjs";
import { createTrickPlayer, readKnifePoints, TRICK_BODIES, TRICK_LOOK } from "./trick-player.mjs";

const { LOOK_ORDER, PLAYS, PRESS_WAITS_MS, RARE_TRICK, ROW, TRICK_ORDER, TRICK_TIMES, TrickRow, TRICKS } = await loadModule("/src/game/melee/knife-tricks.ts");
const { getKnifeSounds, knifeSoundUrls } = await loadModule("/src/game/audio/knife-sounds.ts");
const { TRICK_MOVES } = await loadModule("/src/game/scene/runtime/trick-moves.ts");
const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { KnifeCount, KnifeState } = await loadModule("/src/game/melee/knife-state.ts");
const { createKnifeBody, KnifeHand } = await loadModule("/src/game/scene/runtime/knife-hand.ts");
const { createStanceSkeleton } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");
const { getLeftHold, getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");

const ALL = Object.keys(TRICKS);
const SHORT = [...TRICK_ORDER, "sail"];
const LONG = [...LOOK_ORDER, ...PLAYS];
const DRAWS = ["draw", "otherDraw", "shortDraw"];
const TIP = TRICK_LOOK.sockets.tip.at;
/** Until it is drawn and stands. */
function draw(he, rate) {
  const frame = 1000 / rate;
  let now = 1000;
  for (; now < 2000; now += frame) he.step(now, 1 / rate);
  return now;
}
/** Which trick is on, once for each that began: [trick, when]. */
function watch(he, list) {
  const { view } = he.state;
  if (he.state.began && view.doing === "looking") list.push([view.trick, view.ms]);
}

describe("the tricks of the karambit", () => {
  // (Tapped quicker it goes round the finger: knife-spin.test.mjs.)
  test("no press is lost while he taps calmly, and none has to wait longer than to the next beat", () => {
    for (const rate of [30, 60, 144]) {
      for (const apart of [490, 530, 610, 700]) {
        const he = createTrickPlayer();
        let now = draw(he, rate);
        const [began, asked] = [[], []];
        let next = now;
        for (const until = now + apart * 40; now < until + 2000; now += 1000 / rate) {
          // (The rare one is long, and may be left at three of its beats only.)
          if (now >= next && now < until) {
            next += apart;
            if (he.state.view.trick !== "sail" || he.state.view.doing !== "looking") {
              he.press();
              asked.push(now);
            }
          }
          he.step(now, 1 / rate);
          watch(he, began);
          if (began.length < asked.length) assert.ok(now - asked[began.length] < 400 || he.state.view.trick === "sail", `at ${rate}: waits ${now - asked[began.length]} ms`);
        }
        assert.equal(began.length, asked.length, `every ${apart} ms at ${rate}`);
      }
    }
  });

  for (const [what, presses] of [["calmly", [100, 800, 1300, 1900, 2500]], ["and quickly", [100, 200, 500, 900, 1000, 1300, 1900]]]) test(`a trick begins at the beat and not at the frame, so it is the same at every rate: ${what}`, () => {
    const seen = {};
    for (const rate of [30, 60, 150]) {
      const he = createTrickPlayer();
      let now = draw(he, 30);
      const list = [];
      const from = now;
      for (let n = 0; n < rate * 3; n += 1) {
        now = from + (n * 1000) / rate;
        for (const press of presses) if (Math.abs(now - from - press) < 0.01) he.press();
        he.step(now, 1 / rate);
        if (n % (rate / 30) === 0) list.push([he.state.view.trick, he.on(TIP), he.hand.at.clone()]);
      }
      seen[rate] = list;
    }
    for (const rate of [60, 150]) {
      seen[rate].forEach(([trick, tip, hand], i) => {
        assert.equal(trick, seen[30][i][0]);
        // What is taken over at a link is the same to a hair.
        assert.ok(tip.distanceTo(seen[30][i][1]) < 1e-6 && hand.distanceTo(seen[30][i][2]) < 1e-6, `${trick} at ${i * 33} ms`);
      });
    }
  });

  test("first in order, then mixed, never one of the last two, and the rare one now and then", () => {
    for (const seed of [0.1, 0.37, 0.73]) {
      let n = seed;
      const random = () => (n = (n * 9301 + 0.4929) % 1);
      const row = new TrickRow();
      const got = Array.from({ length: 4000 }, () => row.next(random));
      assert.deepEqual(got.slice(0, 5), [...TRICK_ORDER]);
      let since = 0;
      got.forEach((trick, i) => {
        if (i >= 5 && trick !== "sail") assert.ok(trick !== got[i - 1] && trick !== got[i - 2]);
        since = trick === "sail" ? 0 : since + 1;
        assert.ok(since < RARE_TRICK.latest);
      });
      for (const trick of TRICK_ORDER) assert.ok(got.filter((one) => one === trick).length > 500, trick);
      const rare = got.filter((one) => one === "sail").length;
      assert.ok(rare > 4000 / 16 && rare < 4000 / 8, `${rare}`);
    }
  });

  test("it grows with every press, and stops as quickly as it came", () => {
    const he = createTrickPlayer();
    let now = draw(he, 60);
    const paces = [];
    const bars = [];
    let last = 0;
    for (const from = now; now < from + 5000; now += 1000 / 60) {
      if (now - last > 480) {
        he.press();
        last = now;
      }
      he.step(now, 1 / 60);
      if (he.state.began && !he.state.view.rare) {
        paces.push(he.state.view.pace);
        bars.push(he.out.lights.slice(0, 3).filter((level) => level > 0.9).length);
      }
    }
    assert.ok(paces.every((pace, i) => i === 0 || pace >= paces[i - 1]));
    assert.equal(paces[0], 1);
    assert.equal(paces.at(-1), 1 + ROW.faster);
    // (The first press is the long look, in which they come on one by one.)
    assert.deepEqual(bars.slice(0, 4), [0, 2, 2, 3]);
    assert.equal(he.out.grown, 1);
    // Let go: in his stance with a clap.
    while (he.state.view.doing === "looking") he.step(now += 1000 / 60, 1 / 60);
    const [stopped, sounds] = [now - he.state.view.ms, []];
    while (now < stopped + 1600) {
      he.step(now += 1000 / 240, 1 / 240);
      he.out.sounds.forEach(({ sound }) => sounds.push([sound, now - stopped]));
      if (now - stopped < TRICK_TIMES.homeMs) continue;
      assert.ok(he.knife.at.distanceTo(new THREE.Vector3(...he.rest.reverse.at)) < 0.012, `${he.knife.at.toArray()} after ${now - stopped}`);
    }
    assert.deepEqual(sounds.map(([sound]) => sound), ["clap"]);
    assert.ok(sounds[0][1] < 110);
    assert.equal(he.out.grown, 0);
    he.press();
    he.step(now += 16, 0.016);
    assert.equal(he.state.view.pace, 1, "a new row");
  });

  test("a blow, a gun or a climb ends it in the same frame, and a press meanwhile is kept for a moment", () => {
    for (const [what, off] of [["strike", (s) => { s.strike = { active: true, item: "fantail", serial: 7 }; }], ["gun", (s) => { s.empty = false; }], ["climb", (s) => { s.busy = true; }]]) {
      const he = createTrickPlayer();
      let now = draw(he, 60);
      he.press();
      for (let i = 0; i < 6; i += 1) he.step(now += 1000 / 60, 1 / 60);
      assert.equal(he.state.view.doing, "looking");
      off(he.situation);
      he.press();
      he.step(now += 1000 / 60, 1 / 60);
      assert.equal(he.state.view.doing, { strike: "striking", gun: "going", climb: "held" }[what]);
      assert.ok(he.state.view.cut);
      if (what === "gun") continue;
      for (let i = 0; i < 12; i += 1) he.step(now += 1000 / 60, 1 / 60);
      if (what === "strike") he.situation.strike = { active: false, item: "fantail", serial: 7 };
      he.situation.busy = false;
      // The press of the very frame it began in went with the row; one after it counts.
      if (he.state.view.doing !== "looking") he.press();
      he.step(now += 1000 / 60, 1 / 60);
      assert.equal(he.state.view.doing, "looking", what);
    }
    const he = createTrickPlayer();
    let now = draw(he, 60);
    he.situation.busy = true;
    he.step(now += 16, 0.016);
    he.press();
    for (const until = now + PRESS_WAITS_MS + 50; now < until;) he.step(now += 16, 0.016);
    he.situation.busy = false;
    he.step(now += 16, 0.016);
    assert.equal(he.state.view.doing, "held", "a press of long ago is forgotten");
  });

  test("the short draw when it was away for a moment only, and a press in the draw is the first trick", () => {
    const he = createTrickPlayer();
    let now = draw(he, 60);
    he.situation.empty = false;
    for (let i = 0; i < 30; i += 1) he.step(now += 1000 / 60, 1 / 60);
    assert.equal(he.state.view.doing, "away");
    he.situation.empty = true;
    he.step(now += 1000 / 60, 1 / 60);
    assert.ok(he.state.view.short);
    he.press();
    const from = now;
    while (he.state.view.doing !== "looking") he.step(now += 1000 / 60, 1 / 60);
    assert.ok(now - from < TRICK_TIMES.shortMs + 20);
  });

  test("the hand never covers the crosshair, whatever comes after whatever, and a turning knife only goes past it", async () => {
    const points = await readKnifePoints(61);
    const fingers = [[0, 0.09, 0], [-0.02, 0.17, 0], [-0.03, 0.15, 0.03], [0, 0.1, 0.05], [0, 0.09, -0.04]];
    // How far from the middle, as a share of the way ahead: the lines of the crosshair reach out to 0.02.
    const off = (at) => Math.hypot(at.x, at.y) / -at.z;
    const covers = (he) => points.some((at) => off(he.on(at)) < 0.02);
    for (const id of TRICK_BODIES) {
      const he = createTrickPlayer({ id });
      let now = draw(he, 60);
      for (const first of SHORT) {
        for (const then of SHORT) {
          // (Never twice the same.)
          for (const late of first === then ? [] : [0, 1]) {
            he.trick(first);
            const from = now;
            let linked = false;
            let row = 0;
            for (; now < from + 2600 && !(now > from + 700 && he.state.view.doing === "held" && he.state.view.ms > 200); now += 1000 / 60) {
              if (!linked && he.state.view.doing === "looking" && now > from + (late ? TRICKS[first].beats[0] + 40 : 60)) {
                he.trick(then);
                linked = true;
              }
              he.step(now, 1 / 60);
              row = covers(he) ? row + 1 : 0;
              assert.ok(row <= 2, `the knife stays there in ${first} and ${then}, ${he.state.view.trick} at ${he.state.view.ms}`);
              if (he.state.view.doing === "held") assert.equal(row, 0, `after ${first} and ${then}`);
              for (const at of fingers) assert.ok(off(he.inHand(at)) > 0.12, `the hand in ${first} and ${then}: ${off(he.inHand(at))}`);
            }
          }
        }
      }
      // What it does by itself, the draws, and the long looks, which may hang there a little longer.
      for (const [trick, most] of [...PLAYS.map((play) => [play, 30]), ...LOOK_ORDER.map((look) => [look, 130])]) {
        he.trick(trick);
        let row = 0;
        for (const from = now; now < from + TRICKS[trick].ms + 500; now += 1000 / 120) {
          he.step(now, 1 / 120);
          row = covers(he) ? row + 1000 / 120 : 0;
          assert.ok(row < most, `${trick} at ${he.state.view.ms}`);
          // (A long look is his own wish, and right before his eyes.)
          for (const at of PLAYS.includes(trick) ? fingers : []) assert.ok(off(he.inHand(at)) > 0.12, `the hand in ${trick} at ${he.state.view.ms}: ${off(he.inHand(at))}`);
        }
      }
    }
  });

  test("the ring is on the finger that hooks, points or grips, and off it only in the air and in the left hand", () => {
    const ring = new THREE.Vector3(...TRICK_LOOK.sockets.ring.at);
    for (const id of TRICK_BODIES) {
      const he = createTrickPlayer({ id });
      let now = draw(he, 144);
      const inRing = (grip) => ring.clone().sub(grip.wrist).applyQuaternion(grip.turn.clone().invert());
      const axisIn = (grip) => new THREE.Vector3(1, 0, 0).applyQuaternion(grip.turn.clone().invert());
      const [hook, point, fist] = [he.holds.axleReverse, he.holds.point, he.holds.reverse];
      const line = new THREE.Line3();
      const near = (at, a, b) => line.set(a, b).closestPointToPoint(at, true, new THREE.Vector3()).distanceTo(at);
      let [hooks, points, pointsMost] = [0, 0, 0];
      for (const trick of ALL) {
        const { flies, left } = TRICK_MOVES[trick];
        he.trick(trick);
        for (const start = now; now < start + TRICKS[trick].ms + 1200; now += 1000 / 144) {
          he.step(now, 1 / 144);
          const { doing, ms, pace } = he.state.view;
          const at = ms * pace;
          if (!he.out.bends) continue;
          // (What is left of the air after it dies away within a tenth of a second.)
          if (doing === "looking" && ((flies && at > flies.from && at < flies.to + 1) || (left?.takes && at > left.takes.nears - 300 && at < left.takes.gone + 300) || (trick === "roll" && at < 481))) continue;
          const palm = he.hand.turn.clone().invert();
          const seen = he.on(ring.toArray()).sub(he.hand.at).applyQuaternion(palm);
          const [a, b, c] = [hook, point, fist].map(inRing);
          const off = Math.min(near(seen, a, b), near(seen, a, c), near(seen, b, c));
          // From one of its places to the other the ring goes along on a small arc about the knuckle.
          assert.ok(off < 0.0125, `${trick} at ${at}: ${off}`);
          const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(he.knife.turn).applyQuaternion(palm);
          for (const [grip, place] of [[hook, a], [point, b]]) {
            if (seen.distanceTo(place) > 0.0005) continue;
            // There it turns about the finger, and about nothing else.
            assert.ok(axis.angleTo(axisIn(grip)) < 0.06, `${trick} at ${at}: leans by ${axis.angleTo(axisIn(grip))}`);
            if (grip === hook) hooks += 1;
            else points += 1;
          }
          pointsMost = Math.max(pointsMost, seen.distanceTo(a));
        }
      }
      assert.ok(hooks > 900 && points > 500, `${id}: ${hooks} and ${points} frames`);
    }
  });

  test("the left hand has the knife by its made hold, and it is there and gone without a jump", () => {
    for (const id of TRICK_BODIES) {
      const he = createTrickPlayer({ id });
      let now = draw(he, 240);
      const grip = getLeftHold(he.holds);
      const { has, lets } = TRICK_MOVES.bothHands.left.takes;
      he.trick("bothHands");
      let frames = 0;
      let last = null;
      for (const start = now; now < start + TRICKS.bothHands.ms; now += 1000 / 240) {
        he.step(now, 1 / 240);
        const { ms, doing } = he.state.view;
        if (doing !== "looking") continue;
        if (last) assert.ok(he.knife.at.distanceTo(last) * 240 < 5, `${ms}: ${he.knife.at.distanceTo(last) * 240} m/s`);
        last = he.knife.at.clone();
        if (ms < has + 1 || ms > lets - 1) continue;
        const { left } = he.out;
        frames += 1;
        assert.equal(left.weight, 1);
        assert.ok(left.grips > 0.99);
        const wrist = new THREE.Vector3(-left.at.x, left.at.y, -left.at.z);
        assert.ok(he.on(grip.wrist.toArray()).distanceTo(wrist) < 1e-3, `${ms}: ${he.on(grip.wrist.toArray()).distanceTo(wrist)}`);
      }
      assert.ok(frames > 500);
    }
  });

  test("what he does with it alone and to look at it is slow where it rests, and shows its flat side", () => {
    const he = createTrickPlayer();
    let now = draw(he, 120);
    for (const [trick, from, to] of [["turnOver", 700, 1650], ["turnOver", 2250, 4300], ["chain", 4480, 4600], ["bothHands", 4400, 5500]]) {
      he.trick(trick);
      let last = null;
      for (const start = now; now < start + TRICKS[trick].ms + 1000; now += 1000 / 120) {
        he.step(now, 1 / 120);
        const { ms, doing } = he.state.view;
        if (doing !== "looking" || ms < from || ms > to) continue;
        if (last) assert.ok(he.on(TIP).distanceTo(last) * 120 < 0.6, `${trick} at ${ms}: ${he.on(TIP).distanceTo(last) * 120} m/s`);
        last = he.on(TIP);
        assert.ok(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(he.knife.turn).z) > 0.6, `${trick} at ${ms}`);
        // Whole in the picture, and no smaller than at arm's length.
        for (const at of [TIP, [0, 0, 0]]) {
          const { x, y, z } = he.on(at);
          assert.ok(z < -0.2 && z > -0.45 && Math.abs(x / z) < 0.829 && Math.abs(y / z) < 0.466, `${trick} at ${ms}: ${[x, y, z]}`);
        }
      }
    }
  });

  test("no turn of the hand is one the wrist cannot make, and it stays between the eye and the arm's length", () => {
    for (const [motion, { way, left }] of Object.entries(TRICK_MOVES)) {
      for (const keys of [way, left?.way ?? []]) {
        keys.forEach(({ ms, at, turn: [along, palm] }, i) => {
          const [a, p] = [new THREE.Vector3(...along), new THREE.Vector3(...palm)];
          // The two of a pose are nearly square to each other, or the table says something else than what is seen.
          assert.ok(Math.abs(a.normalize().dot(p.normalize())) < 0.42, `${motion} at ${ms}: ${a.dot(p)}`);
          const far = Math.hypot(...at);
          assert.ok(far > 0.2 && far < 0.56, `${motion} at ${ms}: ${far}`);
          assert.ok(i === 0 || ms > keys[i - 1].ms, `${motion} at ${ms}`);
        });
      }
    }
  });

  test("a frame that stands changes nothing and is silent", () => {
    const he = createTrickPlayer();
    let now = draw(he, 60);
    for (let i = 0; i < 150; i += 1) {
      if (i % 17 === 0) he.press();
      he.step(now += 1000 / 60, 1 / 60);
      const was = [he.knife.at.clone(), he.hand.at.clone()];
      he.step(now, 0);
      assert.ok(he.knife.at.distanceTo(was[0]) < 1e-9 && he.hand.at.distanceTo(was[1]) < 1e-9);
      assert.equal(he.out.sounds.length, 0);
    }
  });

  test("every cue is heard once, at every rate, and its files are there", () => {
    for (const rate of [30, 144]) {
      for (const trick of ALL) {
        const he = createTrickPlayer();
        let now = draw(he, rate);
        he.trick(trick);
        const heard = [];
        for (const from = now; now < from + TRICKS[trick].ms + 400; now += 1000 / rate) {
          he.step(now, 1 / rate);
          he.out.sounds.forEach(({ sound }) => heard.push(sound));
        }
        assert.deepEqual(heard, [...TRICK_MOVES[trick].cues.map(([, { sound }]) => sound), ...(SHORT.includes(trick) ? ["clap"] : [])], `${trick} at ${rate}`);
      }
    }
    for (const sound of getKnifeSounds("fantail")) {
      for (const url of knifeSoundUrls("fantail", sound)) assert.ok(existsSync(new URL(`../public${url}`, import.meta.url)), url);
    }
  });
});

/** The same on a real body, with its arm. */
async function createPlayer(id, own) {
  const model = await loadBody(id === "f-swat" ? FILES.female : FILES.male);
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  root.add(model);
  root.updateMatrixWorld(true);
  const motion = new HumanMotion(new HumanBody(model, null));
  const skeleton = createStanceSkeleton(model);
  const melee = new Melee();
  melee.inEmptyHand = "fantail";
  const hand = new KnifeHand();
  let n = 0;
  const state = new KnifeState(() => (n = (n + 0.618034) % 1));
  const fan = [];
  const knife = { look: TRICK_LOOK, model: { root: new THREE.Group(), ring: new THREE.Group(), light() {}, fan: (opening) => { fan[0] = opening; } }, trail: { step() {}, clear() {} } };
  const body = Object.assign(createKnifeBody(), {
    holds: getMeleeHolds("fantail", id), rest: TRICK_LOOK.rest[id], doing: state.view, strike: melee.view, row: melee.row, count: new KnifeCount(), firstPerson: own === 1, own,
  });
  body.eye.set(0, 1.6, 0);
  const input = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false,
    crouch: 0, lean: 0, sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: own, pistol: 0, empty: 1,
  };
  return {
    melee, hand, state, knife, body, input, skeleton, fan,
    step(now, dt) {
      melee.shown.aim.set(0, 1.4, -0.8);
      melee.step({ armed: false, free: true, inAir: false }, now, () => false);
      state.step({ model: "there", empty: true, busy: false, tricks: true, strike: melee.view }, now);
      hand.undo();
      motion.update(input, dt);
      root.updateMatrixWorld(true);
      const { head } = motion.body;
      root.position.set(head.x, 1.685 - head.y - (own ? 0 : motion.bow), own ? head.z : 0);
      root.updateMatrixWorld(true);
      Object.assign(body, { row: melee.row, nowMs: now, dt });
      if (state.view.doing !== "away") {
        hand.pose(knife, body, skeleton);
        hand.reach(body, null);
      }
      root.updateMatrixWorld(true);
      hand.draw(knife, body, state.view.doing !== "away");
    },
    joint: (name) => new THREE.Vector3().setFromMatrixPosition(skeleton.right[name].matrixWorld),
    tip: () => new THREE.Vector3(...TIP).applyQuaternion(knife.model.root.quaternion).add(knife.model.root.position),
  };
}

describe("the tricks on a body", () => {
  test("a knife that was never out is drawn without a state: nothing throws, nothing shows", () => {
    const knife = { look: TRICK_LOOK, model: { root: new THREE.Group(), ring: new THREE.Group(), light() {}, fan() {} }, trail: { step() {}, clear() {} } };
    new KnifeHand().draw(knife, createKnifeBody(), false);
    assert.equal(knife.model.root.visible, false);
  });

  for (const id of TRICK_BODIES) {
    for (const own of [1, 0]) {
      test(`tapped at random, in a run and with blows between: neither hand, elbow nor knife jumps: ${id}, ${own ? "his own eyes" : "from outside"}`, async () => {
        for (const rate of [60, 144]) {
          const he = await createPlayer(id, own);
          let now = 1000;
          for (; now < 2000; now += 1000 / rate) he.step(now, 1 / rate);
          let last = null;
          let before = null;
          let next = now;
          let seed = 0.31;
          const random = () => (seed = (seed * 9301 + 0.4929) % 1);
          const worst = {};
          for (const from = now; now < from + 14000; now += 1000 / rate) {
            if (now >= next) {
              next = now + 60 + random() * 420;
              if (random() < 0.06) he.melee.press(now);
              else he.state.ask();
            }
            const runs = Math.sin((now - from) / 1300) > 0;
            he.input.velocityForward += ((runs ? 7.5 : 0) - he.input.velocityForward) * 0.1;
            he.input.sprint += (Number(runs) - he.input.sprint) * 0.1;
            Object.assign(he.body, { sprints: runs, speed: he.input.velocityForward });
            he.step(now, 1 / rate);
            const strikes = he.state.view.doing === "striking" || he.state.view.from === "striking";
            const places = { hand: he.joint("hand"), elbow: he.joint("fore"), tip: he.tip() };
            const speeds = {};
            for (const [name, at] of Object.entries(places)) {
              if (!last) continue;
              speeds[name] = at.clone().sub(last[name]).multiplyScalar(rate);
              // m/s, and by how much that changes from one frame to the next.
              const [fast, kick] = [speeds[name].length(), before?.[name] ? speeds[name].distanceTo(before[name]) : 0];
              const most = strikes ? [16, 16] : { hand: [4.5, 3.2], elbow: [5, 4.5], tip: [15, 10] }[name];
              worst[name] = [Math.max(worst[name]?.[0] ?? 0, strikes ? 0 : fast), Math.max(worst[name]?.[1] ?? 0, strikes ? 0 : kick)];
              if (process.env.TRICKS) continue;
              assert.ok(fast < most[0], `${name} ${fast.toFixed(1)} m/s in ${he.state.view.doing} ${he.state.view.trick} at ${he.state.view.ms.toFixed(0)} (${rate})`);
              assert.ok(kick < most[1] * (144 / rate) ** 0.5, `${name} is kicked by ${kick.toFixed(1)} m/s in ${he.state.view.doing} ${he.state.view.trick} at ${he.state.view.ms.toFixed(0)} (${rate})`);
            }
            last = places;
            before = speeds;
            assert.ok(he.fan[0] >= 0 && he.fan[0] <= 2);
          }
          if (process.env.TRICKS) console.log(id, own, rate, JSON.stringify(worst, (_, value) => typeof value === "number" ? +value.toFixed(1) : value));
        }
      });
    }
  }
});
