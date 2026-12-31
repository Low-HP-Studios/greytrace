// The fists with nobody near: cracking the fingers and boxing the air. The rules, and that no joint jumps in it.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES, loadBody } from "./real-body.mjs";

const { CRACKS_AGAIN_MS, FIST_MOVES, FistShow, nextFistMove, RARE_BUMP, ROUND } = await loadModule("/src/game/melee/fist-show.ts");
const { FIST_CUES, fistCueUrls, SWING_LANDS_MS } = await loadModule("/src/game/audio/melee-sounds.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { PunchMotion } = await loadModule("/src/game/anim/punch.ts");
const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { PunchHand } = await loadModule("/src/game/scene/runtime/punch-hand.ts");
const { FistWays } = await loadModule("/src/game/scene/runtime/fist-ways.ts");
const { GuardHands, createGuardBody } = await loadModule("/src/game/scene/runtime/guard-hands.ts");
const { createStanceSkeleton } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");

const RATES = [30, 60, 144, 200];
const REST = { active: false };
const FREE = { bare: true, empty: true, busy: false, strike: REST };
const GUN = { ...FREE, empty: false };
const calm = () => 0.5;
const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** What begins, and when; `at(ms)` says how things are. */
function run(show, until, { at = () => FREE, press = [], rate = 60, from = 0 } = {}) {
  const seen = [];
  const heard = [];
  const keys = [...press];
  let { serial } = show.view;
  for (let n = 0; ; n += 1) {
    const now = from + (n * 1000) / rate;
    if (now > until) return { seen, heard, moves: seen.map(([move]) => move) };
    while (keys.length > 0 && keys[0] <= now) show.ask(keys.shift());
    show.step(at(now), now);
    for (const cue of show.cues) heard.push([cue, now]);
    if (show.view.serial === serial) continue;
    ({ serial } = show.view);
    seen.push([show.view.move, now, show.view.mirrored]);
  }
}

describe("boxing the air", () => {
  for (const rate of RATES) {
    test(`one press is one round, every move at its time, ${rate} frames a second`, () => {
      const { seen } = run(new FistShow(calm), 6000, { press: [100], rate });
      assert.deepEqual(seen.map(([move]) => move), [...ROUND.map(({ move }) => move), null]);
      ROUND.forEach(({ ms }, i) => assert.ok(seen[i][1] - 100 >= ms - 1 && seen[i][1] - 100 <= ms + 2000 / rate, `${seen[i]}`));
      assert.ok(seen.at(-1)[1] < 100 + 2700);
    });

    test(`pressed again and again every press is the next move, at once, ${rate} frames a second`, () => {
      const press = Array.from({ length: 60 }, (_, i) => 100 + i * 280);
      const { seen } = run(new FistShow(seeded(12345)), press.at(-1) + 100, { press, rate });
      // The round has begun its second jab by itself.
      assert.deepEqual(seen.slice(0, 2).map(([move]) => move), ["jab", "jab"]);
      seen.splice(1, 1);
      assert.equal(seen.length, press.length);
      seen.forEach(([, now], i) => assert.ok(now - press[i] <= 1000 / rate + 1e-6, `${now - press[i]} ms`));
    });
  }

  test("never the same twice in a row, all six soon, and the rare one about once in twelve", () => {
    const press = Array.from({ length: 3000 }, (_, i) => 100 + i * 280);
    const { moves } = run(new FistShow(seeded(11)), press.at(-1) + 10, { press, rate: 100 });
    for (let i = 1; i < moves.length; i += 1) assert.notEqual(moves[i], moves[i - 1], `press ${i}`);
    const rare = moves.filter((move) => move === "bump").length / moves.length;
    assert.ok(rare > 0.6 / RARE_BUMP && rare < 1.4 / RARE_BUMP, `${rare}`);
    for (let i = 1; i + 17 < moves.length; i += 1) {
      const some = new Set(moves.slice(i, i + 17));
      for (const move of ["jab", "cross", "hook", "uppercut", "slip", "roll"]) assert.ok(some.has(move), `${move} is missing from press ${i} on: ${[...some]}`);
    }
  });

  test("a finger faster than a fist waits for it to arrive, and no longer", () => {
    const press = Array.from({ length: 60 }, (_, i) => 100 + i * 50);
    const { seen } = run(new FistShow(seeded(3)), press.at(-1), { press, rate: 200 });
    for (let i = 1; i < seen.length; i += 1) {
      const took = seen[i][1] - seen[i - 1][1];
      const { landMs } = FIST_MOVES[seen[i - 1][0]];
      assert.ok(took >= landMs && took < landMs + 60, `${seen[i - 1]}: ${took}`);
    }
  });

  test("after a few of his own he takes a breath, and then stands", () => {
    const press = [0, 280, 560, 840, 1120, 1400];
    const { moves } = run(new FistShow(calm), 5000, { press });
    assert.deepEqual(moves.slice(-2), ["breath", null]);
    assert.deepEqual(run(new FistShow(calm), 5000, { press: [0, 200] }).moves.length, 3);
  });

  test("a strike, a gun and a run end it in that very frame", () => {
    for (const how of [{ ...FREE, strike: { active: true } }, GUN, { ...FREE, busy: true }, { ...FREE, bare: false }]) {
      const show = new FistShow(calm);
      run(show, 300, { press: [0] });
      assert.equal(show.view.move, "jab");
      show.step(how, 316);
      assert.equal(show.view.move, null);
      assert.equal(show.cut, true);
      show.step(how, 332);
      assert.equal(show.cut, false);
    }
  });

  test("pressed under a strike it follows it, pressed in a run it is forgotten", () => {
    const strikes = (now) => (now < 400 ? { ...FREE, strike: { active: true } } : FREE);
    assert.equal(run(new FistShow(calm), 500, { press: [250], at: strikes }).moves[0], "jab");
    assert.equal(run(new FistShow(calm), 500, { press: [50], at: strikes }).moves.length, 0);
    assert.equal(run(new FistShow(calm), 500, { press: [350], at: (now) => (now < 400 ? { ...FREE, busy: true } : FREE) }).moves.length, 0);
  });

  test("the dev server's wish is the next one, once", () => {
    nextFistMove.move = "roll";
    assert.equal(run(new FistShow(calm), 200, { press: [100] }).moves[0], "roll");
    assert.equal(nextFistMove.move, null);
  });
});

describe("cracking the fingers", () => {
  test("as the guns go away, and again soon after only the short one", () => {
    const at = (now) => (now % 3000 < 1000 ? GUN : FREE);
    const { seen } = run(new FistShow(calm), 11900, { at });
    assert.deepEqual(seen.map(([move]) => move), ["crack", null, "squeeze", null, "squeeze", null, "crack", null]);
    assert.ok(seen[6][1] - seen[0][1] >= CRACKS_AGAIN_MS);
    assert.ok(Math.abs(seen[1][1] - seen[0][1] - 900) < 20 && Math.abs(seen[3][1] - seen[2][1] - 350) < 20);
  });
  test("not at a start with empty hands, not in a run, not under a strike, and not with a knife", () => {
    assert.equal(run(new FistShow(calm), 2000).moves.length, 0);
    for (const how of [{ ...FREE, busy: true }, { ...FREE, strike: { active: true } }, { ...FREE, bare: false }]) {
      const show = new FistShow(calm);
      assert.equal(run(show, 2000, { at: (now) => (now < 500 ? GUN : now < 700 ? how : { ...how, busy: false, strike: REST }) }).moves.length, 0);
    }
    const show = new FistShow(calm);
    run(show, 100, { at: () => GUN });
    show.reset();
    assert.equal(run(show, 2000).moves.length, 0);
  });
  test("the key goes on from it into the round", () => {
    const { moves } = run(new FistShow(calm), 1000, { at: (now) => (now < 100 ? GUN : FREE), press: [400] });
    assert.deepEqual(moves.slice(0, 2), ["crack", "jab"]);
  });
});

describe("what is to be heard", () => {
  test("every cue once, at its time, at every frame rate, and none of a move that was cut before it", () => {
    for (const rate of RATES) {
      const { heard, seen } = run(new FistShow(calm), 2000, { at: (now) => (now < 100 ? GUN : FREE), rate });
      const start = seen[0][1];
      assert.deepEqual(heard.map(([cue]) => cue), ["crack", "crack"]);
      FIST_MOVES.crack.cues.forEach(({ ms }, i) => assert.ok(heard[i][1] - start >= ms && heard[i][1] - start < ms + 1000 / rate + 1e-6));
      const cut = run(new FistShow(calm), 2000, { at: (now) => (now < 100 || now > 400 ? GUN : FREE), rate });
      assert.equal(cut.heard.length, 0);
    }
  });
  test("the swing ends as the fist arrives, and what is not recorded yet asks for no file", () => {
    for (const { landMs, cues } of Object.values(FIST_MOVES)) {
      for (const { ms, cue } of cues) {
        assert.ok(FIST_CUES[cue]);
        if (cue === "air" && cues.length === 1) assert.ok(Math.abs(ms + SWING_LANDS_MS - landMs) <= 15);
      }
    }
    for (const cue of Object.keys(FIST_CUES)) assert.equal(fistCueUrls(cue).length, FIST_CUES[cue].takes);
  });
});

/** A real body with his fists up that looks toward -z; `frame` is one of the game's, in its order. */
async function createBoxer(file, own) {
  const model = await loadBody(file);
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  root.add(model);
  root.updateMatrixWorld(true);
  const motion = new HumanMotion(new HumanBody(model, null));
  const skeleton = createStanceSkeleton(model);
  const [trunk, melee, hand, fists, show, ways] = [new PunchMotion(), new Melee(), new PunchHand(), new GuardHands(), new FistShow(calm), new FistWays()];
  fists.show = ways;
  trunk.cue.show = ways.trunk;
  const guard = Object.assign(createGuardBody(), { own });
  const bones = {};
  model.traverse((node) => { if (node.isBone) bones[node.name.replace(/^mixamorig:?/, "")] = node; });
  const body = { eye: new THREE.Vector3(0, 1.6, 0), yaw: 0, pitch: 0, own, drawn: 1 };
  const input = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false,
    crouch: 0, lean: 0, sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: own, pistol: 0, empty: 1,
  };
  const frame = { far: 0.8, low: 0.2, inAir: false, empty: true, carried: true, knife: false, dash: 0, sliding: false };
  const at = (name) => new THREE.Vector3().setFromMatrixPosition(bones[name].matrixWorld);
  return {
    show, ways, melee, bones, at, input, body, fists,
    step(dt, now, situation = FREE) {
      hand.undo();
      fists.undo();
      trunk.step(melee.view, melee.row, frame, dt);
      input.punch = trunk.cue;
      motion.update(input, dt);
      root.updateMatrixWorld(true);
      const { head } = motion.body;
      root.position.set(body.eye.x + (own ? head.x : 0), own ? 1.685 - head.y : 0, body.eye.z + (own ? head.z : 0));
      root.updateMatrixWorld(true);
      melee.shown.aim.set(0, 1.4, -0.8);
      melee.step({ free: true, armed: false, inAir: false }, now, (_, last) => {
        if (last) melee.strike.kind = "none";
        return false;
      });
      show.step({ ...situation, strike: melee.view }, now);
      ways.step(show.view, melee.view.active, dt);
      guard.eye.copy(body.eye);
      Object.assign(guard, { dt, nowMs: now });
      fists.place(skeleton, trunk.cue, guard);
      root.updateMatrixWorld(true);
      hand.place(skeleton, melee.view, melee.row, body, dt);
      root.updateMatrixWorld(true);
    },
  };
}
const PARTS = ["LeftForeArm", "RightForeArm", "LeftHand", "RightHand"];
const MOVES = Object.keys(FIST_MOVES);

describe("the fists in the picture", () => {
  for (const [name, file] of Object.entries(BODIES)) {
    for (const own of [1, 0]) {
      const who = `${name} body, ${own ? "his own eyes" : "from outside"}`;
      test(`every move leaves the guard and comes back to it, no arm longer or straight, ${who}`, async () => {
        for (const move of MOVES) {
          for (const turned of FIST_MOVES[move].turns ? [false, true] : [false]) {
            const he = await createBoxer(file, own);
            const dt = 1 / 100;
            for (let n = 0; n < 60; n += 1) he.step(dt, n * 10);
            const rest = PARTS.map((part) => he.at(part));
            const lengths = (side) => [he.at(`${side}Arm`).distanceTo(he.at(`${side}ForeArm`)), he.at(`${side}ForeArm`).distanceTo(he.at(`${side}Hand`))];
            const size = lengths("Left");
            const home = he.bones.LeftArm.position.clone();
            he.show.lastSide = turned === (FIST_MOVES[move].side === "left") ? "left" : "right";
            nextFistMove.move = move;
            he.show.ask(600);
            for (let n = 60; n < 60 + FIST_MOVES[move].wholeMs / 10 + 60; n += 1) {
              he.step(dt, n * 10);
              if (n === 60) {
                assert.equal(he.show.view.move, move);
                assert.equal(he.show.view.mirrored, turned);
              }
              for (const side of ["Left", "Right"]) {
                const [upper, fore] = lengths(side);
                assert.ok(Math.abs(upper - size[0]) < 1e-3 && Math.abs(fore - size[1]) < 1e-3, `${move}, ${side}: ${upper}, ${fore}`);
                const bend = 180 - THREE.MathUtils.radToDeg(he.at(`${side}ForeArm`).sub(he.at(`${side}Arm`)).negate().angleTo(he.at(`${side}Hand`).sub(he.at(`${side}ForeArm`))));
                assert.ok(bend > 20, `${move}: ${side} elbow bent by ${bend.toFixed(0)} degrees`);
              }
            }
            PARTS.forEach((part, i) => assert.ok(he.at(part).distanceTo(rest[i]) < 0.018, `${move}: ${part} is ${(he.at(part).distanceTo(rest[i]) * 100).toFixed(1)} cm from where it was`));
            assert.ok(he.bones.LeftArm.position.distanceTo(home) < 1e-6);
          }
        }
      });

      test(`no joint jumps, in the rhythm of any finger and wherever a strike cuts it, ${who}`, async () => {
        for (const [every, strikeAt] of [[0, null], [280, null], [160, null], [90, null], [0, 400], [280, 700], [280, 1010], [0, 1330], [0, 1690]]) {
          const he = await createBoxer(file, own);
          he.show.random = seeded(29 + every);
          const rate = 200;
          const steps = PARTS.map(() => []);
          const turns = [[], []];
          let last = null;
          let nextPress = 200;
          for (let n = 0; n < rate * 2.6; n += 1) {
            const now = (n * 1000) / rate;
            if (now >= nextPress && now < 1900) {
              he.show.ask(now);
              nextPress = every > 0 ? nextPress + every : Infinity;
            }
            if (strikeAt !== null && now === strikeAt) he.melee.press(now, "light");
            he.step(1 / rate, now);
            if (strikeAt !== null && now === strikeAt) assert.equal(he.show.view.move, null, "cut in the frame of the click");
            const places = PARTS.map((part) => he.at(part));
            const hands = ["LeftHand", "RightHand"].map((part) => he.bones[part].getWorldQuaternion(new THREE.Quaternion()));
            if (last) {
              places.forEach((place, i) => steps[i].push(place.distanceTo(last.places[i])));
              hands.forEach((one, i) => turns[i].push(one.angleTo(last.hands[i])));
            }
            last = { places, hands };
          }
          const what = `every ${every} ms, struck at ${strikeAt}`;
          steps.forEach((ways, part) => ways.forEach((way, i) => {
            if (i === 0 || i === ways.length - 1) return;
            const beside = Math.max(ways[i - 1], ways[i + 1]);
            assert.ok(way < 0.018 || way < beside * 2.3, `${PARTS[part]} ${(way * 100).toFixed(1)} cm at ${i * 5} ms beside ${(beside * 100).toFixed(1)}, ${what}`);
            assert.ok(way < 0.08, `${PARTS[part]}: ${(way * rate).toFixed(0)} m/s at ${i * 5} ms, ${what}`);
          }));
          turns.forEach((ways, i) => assert.ok(Math.max(...ways) < 0.27, `${PARTS[2 + i]} turns by ${Math.max(...ways).toFixed(2)} in a frame, ${what}`));
        }
      });
    }

    test(`where the hands meet they do, ${name} body`, async () => {
      for (const own of [1, 0]) {
        const he = await createBoxer(file, own);
        const meets = [];
        for (let n = 0; n < 260; n += 1) {
          he.step(1 / 100, n * 10, n < 50 ? GUN : FREE);
          const ms = n * 10 - 500;
          // The front of the fist, and the middle of the open palm.
          const left = he.at("LeftHandMiddle1");
          const right = he.at("RightHandMiddle1");
          if ([330, 400, 580, 640].includes(ms)) meets.push(left.distanceTo(right));
        }
        for (const gap of meets) assert.ok(gap > 0.03 && gap < 0.1, `${meets.map((one) => (one * 100).toFixed(1))} cm, own ${own}`);
      }
    });
  }

  test("no hand spins, whichever move follows whichever, on either side and at any time", () => {
    const turnOf = ({ knuckles, palm }) => {
      const x = knuckles.clone().normalize();
      const y = palm.clone().addScaledVector(x, -palm.dot(x)).normalize();
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
    };
    const box = ["jab", "cross", "hook", "uppercut", "slip", "roll", "bump"];
    const other = (move, turned) => (turned === (FIST_MOVES[move].side === "left") ? "left" : "right");
    for (const first of box) for (const then of box) for (const turned of [0, 1, 2, 3]) for (const wait of [0, 60, 150, 280]) {
      if (first === then) continue;
      const show = new FistShow(calm);
      const ways = new FistWays();
      const ask = (move, half, now) => {
        nextFistMove.move = move;
        show.lastSide = other(move, half > 0);
        show.ask(now);
      };
      const second = FIST_MOVES[first].landMs + wait;
      let last = null;
      ask(first, turned & 1, 0);
      for (let now = 0; now < second + 700; now += 5) {
        if (now === second) ask(then, turned & 2, now);
        show.step(FREE, now);
        ways.step(show.view, false, now > 0 ? 0.005 : 0);
        const hands = ways.hands.map(turnOf);
        if (last) hands.forEach((hand, i) => assert.ok(hand.angleTo(last[i]) < 0.21, `${first}, ${then} (${turned}) after ${second} ms: ${hand.angleTo(last[i]).toFixed(2)} at ${now}`));
        last = hands;
      }
    }
  });

  test("on Classic no bone turns over in one frame, whenever the gun goes away and however it was held", async () => {
    const model = await loadBody(BODIES.male);
    const root = new THREE.Group();
    root.rotation.y = Math.PI;
    root.add(model);
    root.updateMatrixWorld(true);
    const skeleton = createStanceSkeleton(model);
    const bones = [skeleton.left, skeleton.right].flatMap((chain) => [chain.upper, chain.fore, chain.hand]);
    const rest = bones.map((bone) => bone.quaternion.clone());
    const random = seeded(77);
    for (let round = 0; round < 60; round += 1) {
      const fists = new GuardHands();
      const show = new FistShow(calm);
      const ways = fists.show = new FistWays();
      const cue = new PunchMotion().cue;
      const guard = Object.assign(createGuardBody(), { own: 0, clips: true, dt: 0.01 });
      guard.eye.set(0, 1.6, 0);
      // Some hold: the wrist turned any way round, the arm a little.
      const holds = rest.map((turn, i) => turn.clone().multiply(new THREE.Quaternion().setFromEuler(i % 3 === 2
        ? new THREE.Euler((random() - 0.5) * 2, (random() - 0.5) * 6, (random() - 0.5) * 2)
        : new THREE.Euler(-0.8 * random(), (random() - 0.5) * 1.5, 0))));
      let last = null;
      for (let n = 0; n < 150; n += 1) {
        const gun = n < 5 || n > 60 + round % 20;
        fists.undo();
        bones.forEach((bone, i) => bone.quaternion.copy(gun ? holds[i] : rest[i]));
        root.updateMatrixWorld(true);
        guard.nowMs = n * 10;
        show.step(gun ? GUN : FREE, n * 10);
        ways.step(show.view, false, n === 0 ? 0 : 0.01);
        if (gun) fists.giveToGun(skeleton, 0.01);
        else fists.place(skeleton, cue, guard, 1);
        const now = bones.map((bone) => bone.quaternion.clone());
        if (last) now.forEach((turn, i) => assert.ok(turn.angleTo(last[i]) < 0.85, `hold ${round}: ${bones[i].name} by ${turn.angleTo(last[i]).toFixed(2)} at ${n * 10} ms`));
        last = now;
      }
    }
  });

  test("the same at every frame rate", async () => {
    const ends = [];
    for (const rate of [50, 100, 200]) {
      const ways = new FistWays();
      const show = new FistShow(calm);
      const press = [0, 260, 520, 780];
      for (let n = 0; n <= rate; n += 1) {
        const now = (n * 1000) / rate;
        while (press.length > 0 && press[0] <= now) show.ask(press.shift());
        show.step(FREE, now);
        ways.step(show.view, false, n === 0 ? 0 : 1 / rate);
      }
      ends.push(ways.hands.map(({ at }) => at.clone()));
    }
    for (const [left, right] of ends) assert.ok(left.distanceTo(ends[2][0]) < 0.02 && right.distanceTo(ends[2][1]) < 0.02);
  });

  test("a frame without time changes nothing, and nothing is left when he stands", () => {
    const ways = new FistWays();
    const show = new FistShow(calm);
    show.ask(0);
    for (let n = 0; n < 8; n += 1) {
      show.step(FREE, n * 16);
      ways.step(show.view, false, 0.016);
    }
    const before = ways.hands[0].at.clone();
    ways.step(show.view, false, 0);
    assert.ok(ways.hands[0].at.distanceTo(before) < 1e-7);
    show.step(GUN, 130);
    for (let n = 0; n < 60; n += 1) ways.step(show.view, true, 0.016);
    assert.equal(ways.share, 0);
    for (const value of Object.values(ways.trunk)) assert.equal(Math.abs(value), 0);
  });
});
