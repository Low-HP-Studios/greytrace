// How both hands are while the knife is only carried: every pose, on real bodies, and every way from one into the other.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createClawFencer, FIGHTERS, LOOK, THREE } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";

const { CARRY, KnifeCarry } = await loadModule("/src/game/scene/runtime/knife-carry.ts");
const { createKnifePose } = await loadModule("/src/game/scene/runtime/knife-pose.ts");
const { KnifeStance } = await loadModule("/src/game/melee/knife-stance.ts");

/** Speed ahead, sprint, crouch, slide, off the ground. */
const WAYS = {
  stand: [0, 0, 0], jog: [5.5, 0, 0], run: [8.5, 1, 0], crouch: [0, 0, 1], slide: [8, 0, 1, true], air: [3, 0, 0, false, true],
};
const ROUND = ["stand", "jog", "run", "stand", "crouch", "stand", "run", "slide", "crouch", "run", "air", "stand", "run", "crouch", "air", "crouch", "slide", "stand"];

/** One after the other, `ms` each: `each(name, ms since it began)` after every frame. */
function goes(he, now, rate, names, ms, each) {
  const { input } = he;
  for (const name of names) {
    const [speed, sprint, crouch, slides = false, flies = false] = WAYS[name];
    const from = now;
    for (; now < from + ms - 1e-6; now += 1000 / rate) {
      const share = 1 - Math.exp(-12 / rate);
      input.velocityForward += (speed - input.velocityForward) * share;
      input.sprint += (sprint - input.sprint) * share;
      input.crouch += (crouch - input.crouch) * share;
      input.sliding = slides;
      input.grounded = !flies || now - from > 600;
      input.verticalSpeed = input.grounded ? 0 : 6 - (20 * (now - from)) / 1000;
      he.step(now, 1 / rate);
      each(name, now - from);
    }
  }
  return now;
}
/** How far from the middle of his picture, as shares of its height. */
const fromMiddle = ({ x, y, z }) => (z > -0.05 ? 9 : Math.hypot(x, y) / -z / (2 * Math.tan(THREE.MathUtils.degToRad(25))));

describe("the knife carried", () => {
  test("from every pose into every other: nothing jumps, no elbow flips, no wrist breaks", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        for (const rate of [60, 144, 240]) {
          const he = await createClawFencer(id, own);
          let last = null;
          goes(he, he.draw(rate), rate, ROUND, 850, (name, ms) => {
            const what = `${id}, own ${own}, ${rate} a second, ${name} after ${Math.round(ms)} ms`;
            const now = { right: he.joint("hand"), left: he.joint("hand", "left"), tip: he.tip() };
            for (const [key, place] of Object.entries(now)) assert.ok(place.toArray().every(Number.isFinite), `${what}: ${key}`);
            const line = now.right.clone().sub(he.joint("upper")).normalize();
            const side = he.joint("fore").sub(he.joint("upper"));
            side.addScaledVector(line, -side.dot(line));
            now.side = side.length() > 0.03 ? side.normalize() : null;
            const bend = he.bend();
            assert.ok(bend < (own ? 75 : 80), `${what}: the wrist bent by ${bend.toFixed(0)} degrees`);
            if (last) {
              const [right, left] = ["right", "left"].map((key) => now[key].clone().sub(last[key]).multiplyScalar(rate));
              assert.ok(right.length() < 7, `${what}: the right hand at ${right.length().toFixed(1)} m/s`);
              assert.ok(left.length() < 9.5, `${what}: the left hand at ${left.length().toFixed(1)} m/s`);
              if (last.speeds) {
                const kicks = Math.max(right.distanceTo(last.speeds[0]), left.distanceTo(last.speeds[1]));
                assert.ok(kicks < 450 / rate + 0.6, `${what}: a hand is ${kicks.toFixed(1)} m/s faster in one frame`);
              }
              now.speeds = [right, left];
              if (now.side && last.side) {
                const turns = now.side.angleTo(last.side) * rate;
                assert.ok(turns < 30, `${what}: the elbow turns by ${turns.toFixed(0)} radians a second`);
              }
            }
            last = now;
          });
        }
      }
    }
  });

  test("the poses are what they are meant to be", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        const he = await createClawFencer(id, own);
        let now = he.draw(144);
        const at = {};
        for (const name of ["stand", "crouch", "slide", "stand", "run"]) {
          now = goes(he, now, 144, [name], 900, () => {});
          at[name] = { rightKnuckles: he.bone("RightHandMiddle1"), leftKnuckles: he.bone("LeftHandMiddle1"), right: he.joint("hand"), left: he.joint("hand", "left"), shoulder: he.joint("upper"), tip: he.tip(), ring: he.on(LOOK.sockets.ring?.at ?? [0, 0, -0.07]) };
        }
        const what = `${id}, own ${own}`;
        assert.ok(at.stand.right.x > at.stand.left.x + 0.2, `${what}: side by side at rest`);
        assert.ok(at.crouch.right.x < at.crouch.left.x, `${what}: crossed in a crouch`);
        assert.ok(at.crouch.right.y > at.crouch.left.y + 0.02, `${what}: the knife over the other hand`);
        assert.ok(at.crouch.ring.x < at.crouch.tip.x - 0.08, `${what}: the ring on the far side`);
        assert.ok(at.run.tip.x < at.run.ring.x - 0.06, `${what}: the claw to the left in a run`);
        assert.ok(at.run.tip.y < at.run.ring.y - 0.05 && at.run.tip.z < at.run.ring.z - 0.03, `${what}: and under the fist, a little ahead: ${at.run.tip.clone().sub(at.run.ring).toArray().map((x) => x.toFixed(2))}`);
        if (own) {
          // Lower than it was once, and hand and claw are well in his picture.
          const [fist, claw] = [at.run.rightKnuckles, at.run.tip].map(({ y, z }) => y / z);
          assert.ok(fist > 0.17 && fist < 0.36, `${what}: the fist low in a run: ${fist.toFixed(2)}`);
          assert.ok(claw > 0.2 && claw < 0.42, `${what}: the claw too: ${claw.toFixed(2)}`);
          assert.ok(at.slide.right.x < at.slide.left.x && at.slide.right.y > at.slide.left.y + 0.02, `${what}: crossed in a slide too, the knife over the other hand`);
          // (The lower edge of the picture is 0.47 under its middle, a metre ahead of him.)
          for (const side of ["right", "left"]) assert.ok(at.slide[`${side}Knuckles`].y > 0.42 * at.slide[`${side}Knuckles`].z, `${what}: the ${side} hand is in his picture in a slide: ${(at.slide[`${side}Knuckles`].y / at.slide[`${side}Knuckles`].z).toFixed(2)}`);
          assert.ok(Math.abs(at.slide.tip.y / at.slide.tip.z) < 0.2, `${what}: the claw too: ${(at.slide.tip.y / at.slide.tip.z).toFixed(2)}`);
        }
        if (!own) assert.ok(at.run.right.y < at.run.shoulder.y - 0.15, `${what}: the hand under the shoulder in a run`);
        // (He stands 1.6 m under his eye there: a slide is only a pose.)
        if (!own) assert.ok(at.slide.left.y < at.slide.right.y - 0.12 && at.slide.left.z > at.slide.right.z + 0.2, `${what}: one hand down and behind him in a slide: ${at.slide.left.toArray().map((x) => x.toFixed(2))}, ${at.slide.right.toArray().map((x) => x.toFixed(2))}`);
      }
    }
  });

  test("no arm goes through the other one as they cross", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const he = await createClawFencer(id, 0);
      let [least, when] = [1, ""];
      goes(he, he.draw(240), 240, ["crouch", "stand", "run", "crouch", "slide", "crouch"], 600, (name, ms) => {
        const [a, b] = ["right", "left"].map((side) => [he.joint("fore", side), he.joint("hand", side)]);
        const place = new THREE.Vector3();
        for (let i = 0; i <= 10; i += 1) {
          const on = a[0].clone().lerp(a[1], i / 10);
          const away = new THREE.Line3(...b).closestPointToPoint(on, true, place).distanceTo(on);
          if (away < least) [least, when] = [away, `${name} after ${Math.round(ms)} ms, ${i}`];
        }
      });
      assert.ok(least > 0.055, `${id}: ${(least * 100).toFixed(1)} cm between the bones, ${when}`);
    }
  });

  test("the middle of his picture stays free", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const he = await createClawFencer(id, 1);
      const now = he.draw(144);
      goes(he, now, 144, ["stand", "jog", "run", "crouch", "slide"], 1500, (name, ms) => {
        if (ms < 300) return;
        for (const place of [he.tip(), he.on([0, 0, 0.05]), he.on([0, 0, 0]), he.joint("hand", "left")]) {
          assert.ok(fromMiddle(place) > 0.09, `${id}, ${name} after ${Math.round(ms)} ms: ${fromMiddle(place).toFixed(3)} of its height from the middle`);
        }
      });
    }
  });

  test("a frame that stands changes nothing, on the way into a run too", async () => {
    for (const ms of [180, 700]) {
      const he = await createClawFencer("m-noedge", 1);
      let now = goes(he, he.draw(60), 60, ["run"], ms, () => {});
      now += 1000 / 60;
      he.step(now, 1 / 60);
      const before = [he.tip(), he.joint("hand"), he.joint("hand", "left")];
      for (let i = 0; i < 5; i += 1) he.step(now, 0);
      [he.tip(), he.joint("hand"), he.joint("hand", "left")].forEach((place, i) => assert.ok(place.distanceTo(before[i]) < 1e-4, `${i}: ${place.distanceTo(before[i])} m`));
    }
  });
});

/** The carrying alone, which needs no body. */
function createCarried({ own = 1, softView = true } = {}) {
  const carry = new KnifeCarry();
  const [out, stance] = [createKnifePose(), new KnifeStance()];
  const body = {
    turn: new THREE.Quaternion(), eye: new THREE.Vector3(0, 1.6, 0), own, nowMs: 1000, dt: 0, softView, tuck: 0, atWall: 0, scale: 1, stance,
    doing: { doing: "held", ms: 5000 },
  };
  const skeleton = { model: new THREE.Group(), left: { upper: new THREE.Object3D(), foreOffset: 0.24, handOffset: 0.24 } };
  const [rest, down] = [LOOK.rest["m-noedge"].reverse, new THREE.Vector3(0, -1, 0)];
  return {
    carry, body, stance, out,
    step(ms) {
      body.nowMs += ms;
      body.dt = ms / 1000;
      stance.stride = (body.nowMs / 640) % 1;
      stance.step(body.dt);
      out.sounds.length = 0;
      out.free = false;
      carry.pose(body, rest, down, skeleton, out);
    },
  };
}

describe("the knife in a run", () => {
  test("it never goes round the finger by itself, and in the palm it does not turn: not on the way into the run nor out of it", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        for (const rate of [60, 144, 240]) {
          const he = await createClawFencer(id, own);
          const from = goes(he, he.draw(rate), rate, ["stand"], 500, () => {});
          he.sounds.length = 0;
          const [palm, first, turn] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
          he.skeleton.right.hand.getWorldQuaternion(palm);
          first.copy(palm).invert().multiply(he.knife.model.root.quaternion);
          goes(he, from, rate, ["run", "stand", "run", "air", "run", "slide", "run", "crouch", "run", "stand"], 700, (name, ms) => {
            const { out } = he.hand;
            assert.equal(he.state.view.doing, "held");
            assert.ok(!out.free && out.spins === 0, `${name} after ${ms} ms`);
            he.skeleton.right.hand.getWorldQuaternion(palm);
            turn.copy(palm).invert().multiply(he.knife.model.root.quaternion);
            const off = THREE.MathUtils.radToDeg(turn.angleTo(first));
            assert.ok(off < 3, `${id}, own ${own}, ${name} after ${Math.round(ms)} ms: turned by ${off.toFixed(1)} degrees in the palm`);
          });
          assert.deepEqual(he.sounds, []);
        }
      }
    }
  });

  test("the same at every frame rate", () => {
    const places = [60, 144, 240].map((rate) => {
      const { step, stance, out } = createCarried();
      const seen = [];
      let next = 100;
      for (let i = 1; i <= rate * 4; i += 1) {
        const ms = (i * 1000) / rate;
        Object.assign(stance, { sprinting: ms > 500 && ms < 2600, speed: ms > 500 ? 9 : 0, crouched: ms >= 2600 && ms < 3300 });
        step(1000 / rate);
        if (ms >= next - 1e-6) {
          seen.push([ms, out.at.clone(), out.left.at.clone()]);
          next += 100;
        }
      }
      return seen;
    });
    for (const other of places.slice(0, 2)) {
      other.forEach(([ms, right, left], i) => {
        // (Where the frames do not fall on the same moment, by what the hands do in between.)
        const [at, fast, slow] = places[2][i];
        const free = 0.02 + (Math.abs(ms - at) / 1000) * 14;
        assert.ok(right.distanceTo(fast) < free + 0.03 && left.distanceTo(slow) < free + 0.03, `after ${ms}: ${right.distanceTo(fast).toFixed(3)} and ${left.distanceTo(slow).toFixed(3)} m apart`);
      });
    }
  });
});

describe("the hands are alive", () => {
  test("at rest they drift and never swim", () => {
    const { step, out } = createCarried();
    for (let i = 0; i < 144; i += 1) step(1000 / 144);
    const [right, left, turns] = [new THREE.Box3(), new THREE.Box3(), []];
    const from = out.turn.clone();
    for (let i = 0; i < 144 * 8; i += 1) {
      step(1000 / 144);
      right.expandByPoint(out.at);
      left.expandByPoint(out.left.at);
      turns.push(THREE.MathUtils.radToDeg(out.turn.angleTo(from)));
    }
    for (const box of [right, left]) {
      const size = box.getSize(new THREE.Vector3()).length();
      assert.ok(size > 0.004 && size < 0.022, `${size} m`);
    }
    assert.ok(Math.max(...turns) > 0.8 && Math.max(...turns) < 5, `${Math.max(...turns)} degrees`);
  });

  test("into a slide both hands go down and come up crossed, at a landing both come down and together", () => {
    const { step, stance, out } = createCarried();
    Object.assign(stance, { sprinting: true, speed: 9 });
    for (let i = 0; i < 40; i += 1) step(1000 / 144);
    Object.assign(stance, { sprinting: false, sliding: true, speed: 0 });
    const ends = createCarried();
    ends.stance.sliding = true;
    for (let i = 0; i < 288; i += 1) ends.step(1000 / 144);
    let [right, left] = [0, 0];
    let there = Number.POSITIVE_INFINITY;
    for (let ms = 0; ms < 450; ms += 1000 / 144) {
      step(1000 / 144);
      right = Math.min(right, out.at.y);
      left = Math.min(left, out.left.at.y);
      if (there === Number.POSITIVE_INFINITY && ms > 100 && out.at.distanceTo(ends.out.at) < 0.03) there = ms;
    }
    assert.ok(right < ends.out.at.y - 0.08 && left < ends.out.left.at.y - 0.08, `down to ${right} and ${left}, and then ${ends.out.at.y} and ${ends.out.left.at.y}`);
    assert.ok(there < 330, `they are there after ${there} ms`);

    Object.assign(stance, { sliding: false, inAir: true, verticalSpeed: -7 });
    for (let i = 0; i < 100; i += 1) step(1000 / 144);
    Object.assign(stance, { inAir: false, verticalSpeed: 0 });
    let [low, gap] = [0, 1];
    for (let ms = 0; ms < 300; ms += 1000 / 144) {
      step(1000 / 144);
      low = Math.min(low, out.at.y);
      gap = Math.min(gap, out.at.x + out.left.at.x);
    }
    for (let i = 0; i < 144; i += 1) step(1000 / 144);
    assert.ok(low < out.at.y - 0.05, `${low} and then ${out.at.y}`);
    assert.ok(gap < out.at.x + out.left.at.x - 0.02);
  });

  test("while he looks at it the left hand goes on with his feet, and the tricks are told what they do", () => {
    const { step, stance, carry, body, out } = createCarried();
    for (let i = 0; i < 144; i += 1) step(1000 / 144);
    const rest = out.left.at.clone();
    assert.ok(carry.moving.at.length() < 1e-6 && carry.moving.goes === "stand");
    body.doing = { doing: "looking", ms: 40 };
    Object.assign(stance, { sprinting: true, speed: 8.5 });
    const [steps, swings] = [new THREE.Box3(), new THREE.Box3()];
    for (let i = 0; i < 288; i += 1) {
      step(1000 / 144);
      if (i < 144) continue;
      steps.expandByPoint(carry.moving.at);
      swings.expandByPoint(out.left.at);
    }
    assert.equal(carry.moving.goes, "run");
    const [stepped, swung] = [steps, swings].map((box) => box.getSize(new THREE.Vector3()));
    assert.ok(stepped.z > CARRY.run.ahead && stepped.y > CARRY.run.up * 0.5, `${stepped.toArray()}`);
    assert.ok(swung.y > 0.08 && swung.z > 0.1, `the left hand swings as in a run: ${swung.toArray()}`);
    // Down with him as he lands, and then there again.
    Object.assign(stance, { sprinting: false, speed: 0, inAir: true, verticalSpeed: -7 });
    for (let i = 0; i < 100; i += 1) step(1000 / 144);
    Object.assign(stance, { inAir: false, verticalSpeed: 0 });
    let low = 0;
    for (let i = 0; i < 288; i += 1) {
      step(1000 / 144);
      low = Math.min(low, carry.moving.at.y);
    }
    assert.ok(low < -0.05 && carry.moving.at.length() < 1e-6, `${low}`);
    assert.ok(out.left.at.distanceTo(rest) < 0.02);
    // In a crouch it does not lie crossed under the hand that plays.
    stance.crouched = true;
    for (let i = 0; i < 144; i += 1) step(1000 / 144);
    assert.ok(out.left.at.distanceTo(rest) < 0.02);
    body.doing = { doing: "held", ms: 0 };
    for (let i = 0; i < 144; i += 1) step(1000 / 144);
    assert.ok(out.left.at.x < 0, "crossed once it is over");
  });

  test("on Classic steps are counted too", () => {
    const { step, stance, out } = createCarried({ softView: false });
    stance.speed = 5;
    const box = new THREE.Box3();
    for (let i = 0; i < 300; i += 1) {
      step(1000 / 144);
      stance.stride = 0;
      if (i > 100) box.expandByPoint(out.at);
    }
    assert.ok(box.getSize(new THREE.Vector3()).z > CARRY.jog.ahead * 1.5);
  });
});
