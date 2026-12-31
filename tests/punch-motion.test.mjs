// What a punch looks like: the drawn fist is where the rules hit, and no joint jumps on its way.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES, loadBody } from "./real-body.mjs";

const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { PunchBeat, PunchMotion, rollOf } = await loadModule("/src/game/anim/punch.ts");
const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { PunchHand, gunAside, viewNod } = await loadModule("/src/game/scene/runtime/punch-hand.ts");
const { Punches } = await loadModule("/src/game/scene/runtime/punches.ts");
const { FistAhead } = await loadModule("/src/game/scene/runtime/fist-ahead.ts");
const { createStanceSkeleton } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");

const RATES = [30, 60, 144, 200];
const EYE_BELOW_HEAD = 0.085;
const ON = { free: true, armed: false, inAir: false };

/** The rules alone, `reach` metres before the eye at (0, 1.6, 0), looking toward -z; `each(now)` after every frame. */
function punch(melee, rate, { from = 1000, until = 1700, press = [1000], at = () => ON, far = 0.8, low = 0.2, meets = "target", weight = "light", waits, each }) {
  let next = 0;
  for (let now = from; now < until; now += 1000 / rate) {
    while (next < press.length && press[next] <= now) melee.press(press[next++], weight);
    melee.shown.aim.set(0, 1.6 - low, -far);
    melee.shown.meets = meets;
    melee.step(at(now), now, (ms, last) => {
      if (meets === "none") {
        if (last) melee.strike.kind = "none";
        return false;
      }
      melee.strike.kind = meets;
      return true;
    }, waits);
    each?.(now);
  }
}

describe("the beats of a punch", () => {
  for (const rate of RATES) {
    test(`out as it lands, the gun back before it can fire, and all of it back at its end, ${rate} frames a second`, () => {
      for (const id of ["punch", "flying", "heavy", "flyingHeavy"]) {
        const melee = new Melee();
        const beat = new PunchBeat();
        const row = MELEE[id];
        const kind = id.startsWith("flying") ? "flying" : "punch";
        const weight = /heavy/i.test(id) ? "heavy" : "light";
        let last = null;
        punch(melee, rate, {
          weight, until: 2200, at: () => ({ free: true, armed: weight === "light", inAir: kind === "flying" }),
          each: (now) => {
            const { view } = melee;
            beat.read(view, melee.row);
            if (!view.active) return;
            assert.equal(view.row, id);
            const ms = now - 1000;
            if (ms >= row.landMs) assert.equal(beat.out, 1, `${ms} ms: all the way out`);
            else assert.ok(beat.out < 1 && beat.since < 0);
            if (ms >= row.fireMs) assert.equal(beat.aside, 0, `${ms} ms: the gun is on the aim`);
            const place = gunAside(beat, view, "long", 1, {});
            if (ms >= row.fireMs) for (const value of Object.values(place)) assert.ok(value === 0 || Object.is(value, -0), "to the number");
            if (last) assert.ok(Math.abs(beat.turn - last.turn) < 0.06 + 3 * (1.95 / row.landMs) * (now - last.now), "no jump in the turn");
            last = { now, turn: beat.turn, home: beat.home };
          },
        });
        assert.ok(last.home > 0.97 && Math.abs(last.turn) < 0.05, `${id}: ${last.home}, ${last.turn}`);
      }
    });
  }

  test("the view nods by no more than the number, after a hit only, and by nothing at 0", () => {
    for (const meets of ["target", "none"]) {
      const melee = new Melee();
      const beat = new PunchBeat();
      let most = 0;
      punch(melee, 200, { meets, each: () => {
        beat.read(melee.view, melee.row);
        most = Math.max(most, viewNod(beat, melee.view));
      } });
      if (meets === "none") assert.equal(most, 0);
      else assert.ok(most > 0.5 && most <= 1, `${most}`);
    }
    assert.ok(MELEE.viewPush < 1, "under one degree");
  });

  test("two punches are never quite the same, and one is always the same", () => {
    const rolls = Array.from({ length: 12 }, (_, i) => rollOf(i + 1));
    assert.equal(new Set(rolls).size, rolls.length);
    assert.equal(rollOf(5), rollOf(5));
    assert.ok(Math.max(...rolls.map(Math.abs)) < 0.25);
  });
});

/** A real body with empty hands that looks toward -z; `frame` is one of the game's, in its order. */
async function createFighter(file, own, melee = new Melee()) {
  const model = await loadBody(file);
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  root.add(model);
  root.updateMatrixWorld(true);
  const motion = new HumanMotion(new HumanBody(model, null));
  const skeleton = createStanceSkeleton(model);
  const trunk = new PunchMotion();
  const hand = new PunchHand();
  const bones = {};
  model.traverse((node) => { if (node.isBone) bones[node.name.replace(/^mixamorig:?/, "")] = node; });
  const body = { eye: new THREE.Vector3(0, 1.6, 0), yaw: 0, pitch: 0, own };
  const input = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false,
    crouch: 0, lean: 0, sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: own, pistol: 0, empty: 1,
  };
  const frame = { far: 0, low: 0, inAir: false, empty: true, dash: 0, sliding: false };
  const at = (name) => new THREE.Vector3().setFromMatrixPosition(bones[name].matrixWorld);
  return {
    melee, trunk, hand, bones, at, input, body, motion,
    /** Before `melee.step` in the game; here the next frame's. */
    draw(dt, low, far) {
      hand.undo();
      frame.inAir = !input.grounded;
      frame.far = melee.view.active ? far : 0;
      frame.low = melee.view.active ? low : 0;
      trunk.step(melee.view, melee.row, frame, dt);
      input.punch = trunk.idle ? null : trunk.cue;
      motion.update(input, dt);
      root.updateMatrixWorld(true);
      const head = motion.body.head;
      // His eye stays where the rules have it over his feet.
      root.position.set(body.eye.x + head.x, own ? 1.6 + EYE_BELOW_HEAD - head.y : 1.6 + EYE_BELOW_HEAD - head.y - motion.bow, body.eye.z + (own ? head.z : 0));
      root.updateMatrixWorld(true);
      hand.place(skeleton, melee.view, melee.row, body, dt);
      root.updateMatrixWorld(true);
    },
  };
}
const FAR = [0.6, 0.8, 1];

describe("the drawn fist", () => {
  for (const [name, file] of Object.entries(BODIES)) {
    for (const own of [1, 0]) {
      test(`is within 10 cm of the hit, ${name} body, ${own ? "his own eyes" : "from outside"}`, async () => {
        const he = await createFighter(file, own);
        let start = 1000;
        for (const [flies, weight] of [[false, "light"], [true, "light"], [false, "heavy"], [true, "heavy"]]) {
          for (const far of FAR) {
            for (const low of [-0.05, 0.3]) {
              let gap = null;
              const { landMs, nextMs } = MELEE[weight === "heavy" ? (flies ? "flyingHeavy" : "heavy") : flies ? "flying" : "punch"];
              he.input.grounded = !flies;
              punch(he.melee, 60, {
                weight, from: start, until: start + nextMs + 300, press: [start], far, low, at: (now) => ({ ...ON, inAir: flies && now < start + 800 }),
                each: (now) => {
                  he.draw(1 / 60, low, far);
                  if (gap !== null || !he.melee.view.landed) return;
                  assert.ok(now - start < landMs + 30);
                  gap = he.at(`${he.melee.view.hand === "left" ? "Left" : "Right"}HandMiddle2`).distanceTo(he.melee.view.aim);
                },
              });
              assert.ok(gap < 0.1, `${weight}, ${flies ? "flying, " : ""}${far} m ahead, ${low} m under the eye: ${(gap * 100).toFixed(1)} cm`);
              start += 1500;
            }
          }
        }
      });
    }
  }

  test("moves every joint of the arm without a jump, at the start, the end and when it is cut", async () => {
    for (const own of [1, 0]) {
      for (const cutAt of [null, 40, 90, 140, 300]) {
        // `held`: the fist waits for somebody, drawn back and, where it is not cut, all the way out.
        for (const [flies, weight, held] of [[false, "light"], [true, "light"], [false, "heavy"], [true, "heavy"], [false, "light", true], [false, "heavy", true]]) {
          const he = await createFighter(BODIES.male, own);
          he.input.grounded = !flies;
          const names = ["LeftForeArm", "LeftHand", "RightForeArm", "RightHand"];
          const steps = Object.fromEntries(names.map((one) => [one, []]));
          let last = null;
          punch(he.melee, 200, {
            weight, waits: held ? () => true : undefined,
            from: 0, press: [500, 1060], until: 2300, meets: flies ? "none" : "target",
            at: (now) => ({ armed: false, inAir: flies && now > 480 && now < 1300, free: cutAt === null || now < 500 + cutAt || now > 700 + cutAt }),
            each: () => {
              he.draw(1 / 200, 0.2, 0.8);
              const places = names.map((one) => he.at(one));
              if (last) places.forEach((place, i) => steps[names[i]].push(place.distanceTo(last[i])));
              last = places;
            },
          });
          for (const [one, ways] of Object.entries(steps)) {
            for (let i = 1; i < ways.length - 1; i += 1) {
              const beside = Math.max(ways[i - 1], ways[i + 1]);
              assert.ok(ways[i] < 0.016 || ways[i] < beside * 2.2, `${one} ${(ways[i] * 100).toFixed(1)} cm in frame ${i} beside ${(beside * 100).toFixed(1)}, own ${own}, ${weight}, flying ${flies}, waits ${held}, cut ${cutAt}`);
              assert.ok(ways[i] < 0.14, `${one}: ${(ways[i] * 200).toFixed(0)} m/s`);
            }
          }
        }
      }
    }
  });

  test("leaves nothing behind: a while after it the body is the one that never punched", async () => {
    const [he, other] = [await createFighter(BODIES.male, 1), await createFighter(BODIES.male, 1)];
    punch(he.melee, 60, { from: 0, press: [500, 1060], until: 8000, each: () => he.draw(1 / 60, 0.2, 0.8) });
    punch(other.melee, 60, { from: 0, press: [], until: 8000, each: () => other.draw(1 / 60, 0.2, 0.8) });
    assert.ok(he.trunk.idle);
    for (const [name, bone] of Object.entries(he.bones)) {
      // The same turn can be written with either sign.
      const [a, b] = [bone.quaternion.toArray(), other.bones[name].quaternion.toArray()];
      const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
      a.forEach((value, i) => assert.ok(Math.abs(value * sign - b[i]) < 1e-6, `${name}: ${value * sign}, not ${b[i]}`));
      assert.ok(bone.position.distanceTo(other.bones[name].position) < 1e-6, name);
    }
  });
});

const quiet = new Proxy({}, { get: () => () => {} });

/** The game's own `Punches` before a wall that is gone once it was struck, as somebody is who fell. */
function createPuncher(wallZ) {
  let wall = { point: new THREE.Vector3(), normal: new THREE.Vector3(0, 0, 1), distance: 0, object: undefined, face: null };
  const punches = new Punches({
    bullets: { handleOf: () => null }, getTargets: () => [], game: { getAudio: () => quiet },
    castWorld(from, way, most) {
      if (!wall) return null;
      wall.distance = (wallZ - from.z) / way.z;
      wall.point.copy(from).addScaledVector(way, wall.distance);
      return wall.distance > 0 && wall.distance <= most ? wall : null;
    },
  });
  return { punches, fall: () => { wall = null; } };
}

describe("the fist while he goes on after the blow", () => {
  const AHEAD = 0.45;

  test("stays where it struck as long as he stands or only looks about a little", () => {
    const fist = new FistAhead();
    const [eye, way, point, at] = [new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.05, 1.5, -0.8), new THREE.Vector3()];
    fist.strike(point, eye, way);
    for (let n = 0; n < 40; n += 1) {
      way.set(Math.sin(n / 5) * 0.3, 0, -1).normalize();
      fist.place(eye, way, at);
      assert.ok(at.distanceTo(point) < 1e-9);
    }
  });

  test("gives way before him by the same at every frame rate", () => {
    for (const speed of [0.6, 1.2]) {
      const ends = RATES.map((rate) => {
        const fist = new FistAhead();
        const [eye, way, at] = [new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3()];
        fist.strike(new THREE.Vector3(0, 1.5, -0.8), eye, way);
        for (let n = 1; n <= rate / 2; n += 1) {
          eye.z = -speed * (n / rate);
          fist.place(eye, way, at);
        }
        return eye.z - at.z;
      });
      for (const end of ends) assert.ok(end >= AHEAD && Math.abs(end - ends[0]) < 1e-6, `${speed} m/s: ${ends}`);
    }
  });

  test("is always ahead of his eye and within an arm to the side, wherever he goes and turns", () => {
    let seed = 7;
    const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 300; run += 1) {
      const fist = new FistAhead();
      const [eye, way, at] = [new THREE.Vector3(0, 1.6, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3()];
      const far = 0.35 + chance() * 0.8;
      fist.strike(new THREE.Vector3(0, 1.6, -far), eye, way);
      const [vx, vz, turn] = [(chance() - 0.5) * 20, (chance() - 0.5) * 20, (chance() - 0.5) * 60];
      for (let n = 1; n <= 30; n += 1) {
        eye.set((vx * n) / 60, 1.6, (vz * n) / 60);
        way.set(Math.sin((turn * n) / 60), 0, -Math.cos((turn * n) / 60));
        fist.place(eye, way, at);
        at.sub(eye);
        assert.ok(at.dot(way) > Math.min(far, 0.6) * 0.75 - 1e-6, `run ${run}: ${at.dot(way)} m ahead`);
        assert.ok(Math.abs(at.x * -way.z + at.z * way.x) < 0.5501, `run ${run}: to the side`);
      }
    }
  });

  for (const [name, file] of Object.entries(BODIES)) {
    for (const own of [1, 0]) {
      test(`never comes back into his eyes, and no joint jumps, ${name} body, ${own ? "his own eyes" : "from outside"}`, async () => {
        const rate = 60;
        for (const flies of [false, true]) {
          for (const speed of [5.6, 9]) {
            const { landMs } = MELEE[flies ? "flying" : "punch"];
            const start = 1000;
            const { punches, fall } = createPuncher(-0.85 - (speed * landMs) / 1000);
            const he = await createFighter(file, own, punches.melee);
            he.input.velocityForward = speed;
            he.input.grounded = !flies;
            const { eye } = he.body;
            const way = new THREE.Vector3(0, -0.1, -1).normalize();
            const look = { eye, from: eye, way, firstPerson: true };
            const side = flies ? "Right" : "Left";
            let last = null;
            let struck = null;
            let least = 9;
            for (let now = start - 500; now < start + 900; now += 1000 / rate) {
              const ms = now - start;
              eye.z = -(speed * Math.max(0, ms)) / 1000;
              if (ms >= 0 && ms < 1000 / rate) punches.press(now);
              punches.step({ ...ON, inAir: flies }, look, now);
              he.draw(1 / rate, eye.y - punches.view.aim.y, eye.z - punches.view.aim.z);
              if (punches.melee.landed) {
                struck = punches.view.strike.kind;
                fall();
              }
              const places = ["ForeArm", "Hand"].map((one) => he.at(side + one).sub(eye));
              // On his way home it may come as near as it always is there.
              if (struck && punches.view.active && he.trunk.beat.home < 0.5) least = Math.min(least, -places[1].z);
              if (last) places.forEach((place, i) => {
                const step = place.distanceTo(last[i]);
                if (struck && !punches.melee.landed) assert.ok(step < speed / rate + 0.1, `${["elbow", "wrist"][i]}: ${(step * 100).toFixed(0)} cm in a frame at ${ms.toFixed(0)} ms, flying ${flies}, ${speed} m/s`);
              });
              last = places;
            }
            assert.equal(struck, "wall");
            assert.ok(least > (own ? 0.25 : 0.2), `the wrist ${(least * 100).toFixed(0)} cm ahead of his eye, flying ${flies}, ${speed} m/s`);
          }
        }
      });
    }
  }
});
