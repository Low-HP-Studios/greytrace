// How both hands are while the knife is only carried: every pose, on real bodies, and every way from one into the other.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createClawFencer, FIGHTERS, LOOK, THREE } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";

const { CARRY, KnifeCarry } = await loadModule("/src/game/scene/runtime/knife-carry.ts");
const { createKnifePose } = await loadModule("/src/game/scene/runtime/knife-pose.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");
const { handOnKnife } = await loadModule("/src/game/scene/runtime/melee-model.ts");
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
          at[name] = { rightKnuckles: he.bone("RightHandMiddle1"), leftKnuckles: he.bone("LeftHandMiddle1"), right: he.joint("hand"), left: he.joint("hand", "left"), tip: he.tip(), ring: he.on(LOOK.sockets.ring?.at ?? [0, 0, -0.07]) };
        }
        const what = `${id}, own ${own}`;
        assert.ok(at.stand.right.x > at.stand.left.x + 0.2, `${what}: side by side at rest`);
        assert.ok(at.crouch.right.x < at.crouch.left.x, `${what}: crossed in a crouch`);
        assert.ok(at.crouch.right.y > at.crouch.left.y + 0.02, `${what}: the knife over the other hand`);
        assert.ok(at.crouch.ring.x < at.crouch.tip.x - 0.08, `${what}: the ring on the far side`);
        assert.ok(at.run.tip.x < at.run.ring.x - 0.06, `${what}: the claw to the left in a run`);
        assert.ok(at.run.right.y > -0.27, `${what}: the hand high in a run`);
        if (own) {
          assert.ok(at.slide.right.x < at.slide.left.x && at.slide.right.y > at.slide.left.y + 0.02, `${what}: crossed in a slide too, the knife over the other hand`);
          // (The lower edge of the picture is 0.47 under its middle, a metre ahead of him.)
          for (const side of ["right", "left"]) assert.ok(at.slide[`${side}Knuckles`].y > 0.42 * at.slide[`${side}Knuckles`].z, `${what}: the ${side} hand is in his picture in a slide: ${(at.slide[`${side}Knuckles`].y / at.slide[`${side}Knuckles`].z).toFixed(2)}`);
          assert.ok(Math.abs(at.slide.tip.y / at.slide.tip.z) < 0.2, `${what}: the claw too: ${(at.slide.tip.y / at.slide.tip.z).toFixed(2)}`);
        }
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

  test("a frame that stands changes nothing, also in a turn of the knife", async () => {
    const he = await createClawFencer("m-noedge", 1);
    let now = goes(he, he.draw(60), 60, ["run"], 500, () => {});
    for (let i = 0; i < 60 && !he.hand.carry.spins; i += 1) he.step((now += 1000 / 60), 1 / 60);
    assert.ok(he.hand.carry.spins);
    now += 1000 / 60;
    he.step(now, 1 / 60);
    const before = [he.tip(), he.joint("hand"), he.joint("hand", "left")];
    for (let i = 0; i < 5; i += 1) he.step(now, 0);
    [he.tip(), he.joint("hand"), he.joint("hand", "left")].forEach((place, i) => assert.ok(place.distanceTo(before[i]) < 1e-4, `${i}: ${place.distanceTo(before[i])} m`));
  });
});

/** The carrying alone, which needs no body. */
function createCarried({ own = 1, softView = true } = {}) {
  const carry = new KnifeCarry();
  const [out, stance, holds] = [createKnifePose(), new KnifeStance(), getMeleeHolds("fantail", "m-noedge")];
  const body = {
    turn: new THREE.Quaternion(), eye: new THREE.Vector3(0, 1.6, 0), own, nowMs: 1000, dt: 0, softView, tuck: 0, atWall: 0, scale: 1, stance,
    doing: { doing: "held", ms: 5000 },
  };
  const skeleton = { model: new THREE.Group(), left: { upper: new THREE.Object3D(), foreOffset: 0.24, handOffset: 0.24 } };
  const [rest, down] = [LOOK.rest["m-noedge"].reverse, new THREE.Vector3(0, -1, 0)];
  const [fist, inPalm] = [new THREE.Vector3(), new THREE.Quaternion()];
  return {
    carry, body, stance, out,
    /** Where the hand has the grip, whatever the knife does on the finger; and the knife in the palm. */
    fist, inPalm,
    step(ms) {
      body.nowMs += ms;
      body.dt = ms / 1000;
      stance.stride = (body.nowMs / 640) % 1;
      stance.step(body.dt);
      out.sounds.length = 0;
      out.free = false;
      carry.pose(body, rest, down, skeleton, out);
      // (As `TrickShow` leaves it while the knife is only held.)
      fist.copy(out.at);
      handOnKnife(holds.reverse, out.at, out.turn, out.wrist, out.palm);
      inPalm.copy(out.palm).invert().multiply(out.turn);
      carry.twirl(holds, out);
      if (out.free) inPalm.copy(out.palm).invert().multiply(out.turn);
    },
  };
}

describe("the knife round the finger in a run", () => {
  test("again and again at uneven times, two or three times round, and then it is still in the fist", () => {
    for (const rate of [60, 144, 240]) {
      const { step, stance, carry, out } = createCarried();
      for (let i = 0; i < 20; i += 1) step(1000 / rate);
      stance.sprinting = true;
      stance.speed = 9;
      const spins = [];
      let [stands, ticks, before] = [0, 0, false];
      for (let ms = 0; ms < 9000; ms += 1000 / rate) {
        step(1000 / rate);
        ticks += out.sounds.filter(({ sound }) => sound === "tick").length;
        if (carry.spins && !before) spins.push({ after: stands, takes: 0 });
        if (carry.spins) spins.at(-1).takes += 1 / rate;
        else {
          if (before) spins.at(-1).ticks = ticks;
          ticks = before ? 0 : ticks;
          stands = before ? 0 : stands + 1 / rate;
          assert.equal(out.free, false);
        }
        before = carry.spins;
      }
      const [over, ...rest] = spins.filter((one) => one.ticks !== undefined);
      assert.ok(over.takes < 0.22 && over.ticks === 1, `one turn as the fist turns over: ${over.takes} s`);
      assert.ok(rest.length >= 9, `${rest.length} of them`);
      for (const { after, takes, ticks: turns } of rest) {
        assert.ok(after > 0.33 && after < 0.8, `${after} s still`);
        assert.ok(turns === 2 || turns === 3, `${turns} turns`);
        assert.ok(takes / turns > 0.11 && takes / turns < 0.16, `${takes / turns} s a turn`);
      }
      assert.ok(new Set(rest.map(({ after }) => after.toFixed(1))).size > 1 && new Set(rest.map((one) => one.ticks)).size === 2, "no two alike");
    }
  });

  test("ends where it began: the knife goes out of the fist and into it again without a jump", () => {
    const { step, stance, carry, inPalm } = createCarried();
    for (let i = 0; i < 60; i += 1) step(1000 / 240);
    Object.assign(stance, { sprinting: true, speed: 9 });
    const last = new THREE.Quaternion();
    let [most, spins] = [0, 0];
    for (let i = 0; i < 2000; i += 1) {
      last.copy(inPalm);
      const before = carry.spins;
      step(1000 / 240);
      spins += Number(carry.spins && !before);
      most = Math.max(most, inPalm.angleTo(last) * 240);
    }
    assert.ok(spins > 6 && most > 40 && most < 95, `${most} radians a second`);
  });

  test("cut at any moment, by a stop, a jump, a slide or a crouch, it still comes round to the fist", () => {
    for (const cut of [{ sprinting: false, speed: 1 }, { inAir: true, verticalSpeed: 5 }, { sliding: true }, { crouched: true, sprinting: false }]) {
      for (let at = 100; at < 460; at += 3) {
        const { step, stance, carry, inPalm } = createCarried();
        for (let i = 0; i < 60; i += 1) step(1000 / 240);
        Object.assign(stance, { sprinting: true, speed: 9 });
        const last = new THREE.Quaternion();
        let free = 0;
        for (let i = 0; i < at + 160; i += 1) {
          if (i === at) Object.assign(stance, cut);
          last.copy(inPalm);
          step(1000 / 240);
          const turns = inPalm.angleTo(last) * 240;
          assert.ok(turns < 95, `${JSON.stringify(cut)} at ${at}, ${i - at} steps after it: ${turns.toFixed(0)} radians a second`);
          if (i >= at) free += Number(carry.spins) / 240;
        }
        assert.ok(free < 0.33 && !carry.spins, `${JSON.stringify(cut)} at ${at}: ${free.toFixed(2)} s to the fist`);
      }
    }
  });

  test("the same at every frame rate", () => {
    const places = [60, 144, 240].map((rate) => {
      const { step, stance, out, fist } = createCarried();
      const seen = [];
      let next = 100;
      for (let i = 1; i <= rate * 4; i += 1) {
        const ms = (i * 1000) / rate;
        Object.assign(stance, { sprinting: ms > 500 && ms < 2600, speed: ms > 500 ? 9 : 0, crouched: ms >= 2600 && ms < 3300 });
        step(1000 / rate);
        if (ms >= next - 1e-6) {
          seen.push([ms, fist.clone(), out.left.at.clone()]);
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

  test("a strike or a look ends it at once, and it begins again once the knife is home", () => {
    const { step, stance, carry, body } = createCarried();
    for (let i = 0; i < 20; i += 1) step(1000 / 144);
    stance.sprinting = true;
    while (!carry.spins) step(1000 / 144);
    for (const doing of ["striking", "looking", "coming"]) {
      body.doing = { doing, ms: 40 };
      step(1000 / 144);
      assert.equal(carry.spins, false, doing);
    }
    body.doing = { doing: "held", ms: 0 };
    for (let ms = 0; ms < 280; ms += 1000 / 144) {
      body.doing.ms = ms;
      step(1000 / 144);
      assert.equal(carry.spins, false, `after ${ms} ms`);
    }
    let waits = 0;
    for (; !carry.spins && waits < 900; waits += 1000 / 144) {
      body.doing.ms += 1000 / 144;
      step(1000 / 144);
    }
    assert.ok(waits < 800, `${waits} ms`);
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
