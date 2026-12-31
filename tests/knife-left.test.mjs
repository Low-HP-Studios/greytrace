// The left hand beside a knife, how he goes while he has one, and what a strike may do with his view and his right leg.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { createClawFencer, FIGHTERS, THREE } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";

const { KnifeLeft, restLeft } = await loadModule("/src/game/scene/runtime/knife-left.ts");
const { createKnifePose, createOpenHand } = await loadModule("/src/game/scene/runtime/knife-pose.ts");
const { KnifeStance } = await loadModule("/src/game/melee/knife-stance.ts");
const { PunchMotion } = await loadModule("/src/game/anim/punch.ts");
const { KNIFE_LOOK } = await loadModule("/src/game/anim/knife.ts");
const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");

const RATES = [30, 60, 144, 240];
const DEG = Math.PI / 180;
/** Out, up, ahead; which way the knuckles and the palm look. */
const LOW = { at: [0.2, -0.24, 0.42], knuckles: [-0.3, 0.5, 0.8], palm: [-0.4, -0.9, 0] };
const CROSSED = { at: [-0.1, -0.2, 0.34], knuckles: [-0.2, 0.9, 0.3], palm: [0.1, -0.3, 0.9] };

function wish(place, more = {}) {
  const out = createOpenHand();
  restLeft(out);
  for (const key of ["at", "knuckles", "palm"]) out[key].fromArray(place[key]);
  return Object.assign(out, { weight: 1, shut: 0, spread: 1 }, more);
}
const turnOf = ({ knuckles, palm }) =>
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(knuckles.clone(), palm.clone(), knuckles.clone().cross(palm)));

describe("the left hand beside a knife", () => {
  test("where a motion puts it all at once it goes there softly, the same at every frame rate", () => {
    const after = [];
    for (const rate of RATES) {
      const left = new KnifeLeft();
      const [hand] = left.hands;
      const [from, to] = [wish(LOW), wish(CROSSED)];
      let now = 1000;
      const step = (wants) => left.step(wants, "held", false, (now += 1000 / rate), 1 / rate);
      for (let i = 0; i < rate; i += 1) step(from);
      assert.ok(hand.at.distanceTo(from.at) < 1e-6 && hand.weight === 1 && hand.spread === 1);
      let [last, turn] = [hand.at.clone(), turnOf(hand)];
      for (let i = 1; i <= rate / 2; i += 1) {
        step(to);
        const pace = hand.at.distanceTo(last) * rate;
        assert.ok(pace < 7, `${rate}: ${pace.toFixed(1)} m/s`);
        const spins = turn.angleTo(turnOf(hand)) * rate;
        assert.ok(spins < 40, `${rate}: ${spins.toFixed(0)} rad/s`);
        [last, turn] = [hand.at.clone(), turnOf(hand)];
        if (i - 1 === Math.round(rate / 10)) after.push(hand.at.clone());
      }
      assert.ok(hand.at.distanceTo(to.at) < 1e-3, `${rate}: it is there after half a second`);
    }
    for (const at of after) assert.ok(at.distanceTo(after[0]) < 0.012, `${at.distanceTo(after[0]).toFixed(3)} m apart 0.1 s after the jump`);
  });

  test("a sweep as fast as an arm is shown without any delay", () => {
    for (const rate of [60, 144, 240]) {
      const left = new KnifeLeft();
      const wants = wish(LOW);
      let now = 1000;
      const step = () => left.step(wants, "striking", false, (now += 1000 / rate), 1 / rate);
      for (let i = 0; i < rate; i += 1) step();
      // Half a metre in 0.12 s.
      for (let t = 0; t <= 0.12; t += 1 / rate) {
        wants.at.x = 0.2 - 0.5 * THREE.MathUtils.smoothstep(t / 0.12, 0, 1);
        step();
        assert.ok(left.hands[0].at.distanceTo(wants.at) < 1e-6, `${rate}: ${left.hands[0].at.distanceTo(wants.at)} m behind at ${t}`);
      }
    }
  });

  test("it comes out of the guard, a frame that stands changes nothing, and there is never a NaN", () => {
    const left = new KnifeLeft();
    const [hand] = left.hands;
    left.step(wish(CROSSED), "coming", true, 1000, 1 / 60);
    assert.ok(hand.weight < 0.01, `${hand.weight} of it in the first frame`);
    for (let i = 1; i < 6; i += 1) left.step(wish(CROSSED), "coming", false, 1000 + i * 16, 1 / 60);
    const was = JSON.stringify([hand.at.toArray(), hand.knuckles.toArray(), hand.weight]);
    left.step(wish(CROSSED), "coming", false, 1080, 0);
    assert.equal(JSON.stringify([hand.at.toArray(), hand.knuckles.toArray(), hand.weight]), was);
    left.step(wish(LOW, { palm: new THREE.Vector3(-0.3, 0.5, 0.8) }), "held", false, 1096, 1 / 60);
    for (const { x, y, z } of [hand.at, hand.knuckles, hand.palm, hand.elbow]) assert.ok(Number.isFinite(x + y + z));
  });

  test("on a body the wrist is exactly there, for himself and the others, whatever the guard does; without a word it is the guard's", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        const he = await createClawFencer(id, own);
        const { left } = he.hand;
        const { step } = left;
        // (A motion that says nothing of it.)
        const nobody = createKnifePose().left;
        restLeft(nobody);
        left.step = (_, ...rest) => step.call(left, nobody, ...rest);
        let now = he.draw(60);
        const guards = he.joint("hand", "left");
        he.guard.show = null;
        he.step((now += 1000 / 60), 1 / 60);
        assert.ok(he.joint("hand", "left").distanceTo(guards) < 2e-3, `${id}, own ${own}: weight 0 is the guard`);
        he.guard.show = left;
        const wants = wish(LOW);
        left.step = (_, ...rest) => step.call(left, wants, ...rest);
        for (let i = 0; i < 40; i += 1) he.step((now += 1000 / 60), 1 / 60);
        he.input.velocityForward = 7;
        he.input.sprint = 1;
        for (let i = 0; i < 30; i += 1) {
          he.step((now += 1000 / 60), 1 / 60);
          const away = he.joint("hand", "left").distanceTo(new THREE.Vector3(-LOW.at[0], LOW.at[1], -LOW.at[2]));
          assert.ok(away < 1e-3, `${id}, own ${own}: ${away.toFixed(4)} m from it`);
        }
      }
    }
  });
});

describe("how he goes with a knife", () => {
  test("shares are eased, times count from the change, and a landing knows how fast it was", () => {
    for (const rate of [60, 144, 240]) {
      const stance = new KnifeStance();
      const go = (seconds) => { for (let t = 0; t < seconds - 1e-9; t += 1 / rate) stance.step(1 / rate); };
      stance.step(0);
      assert.equal(stance.share.crouch, 0);
      stance.crouched = true;
      stance.step(1 / rate);
      assert.ok(stance.share.crouch > 0 && stance.share.crouch < 0.2 && stance.since.crouch === 0);
      go(0.3);
      assert.ok(stance.share.crouch > 0.99 && Math.abs(stance.since.crouch - 0.3) < 0.02);
      stance.inAir = true;
      stance.verticalSpeed = -6;
      go(0.4);
      assert.ok(stance.landedS > 100);
      stance.inAir = false;
      stance.verticalSpeed = 0;
      stance.step(1 / rate);
      assert.ok(stance.landedS === 0 && stance.fell === 6);
      go(0.2);
      assert.ok(Math.abs(stance.landedS - 0.2) < 0.02);
      const was = JSON.stringify([stance.share, stance.since, stance.landedS]);
      stance.step(0);
      assert.equal(JSON.stringify([stance.share, stance.since, stance.landedS]), was);
    }
  });
});

describe("what a strike may do with his view and his right leg", () => {
  const { stab } = KNIFE_LOOK;
  const own = { ...stab };
  afterEach(() => Object.assign(stab, own));

  test("0 is without it; a kick has the right foot where it says, the left one stands, and it fades when it is cut", async () => {
    const he = await createClawFencer("m-noedge", 1);
    const { cue } = he.trunk;
    he.draw(60);
    assert.equal(cue.view, 0);
    assert.equal(cue.kick, 0);
    const motion = new HumanMotion(new HumanBody(he.skeleton.model, null));
    motion.reset();
    he.input.punch = cue;
    const feet = () => motion.pose.feet.map(({ x, y, z, pitch }) => [x, y, z, pitch]);
    for (let i = 0; i < 60; i += 1) motion.update(he.input, 1 / 60);
    const [left, right] = feet();
    cue.kick = 1;
    Object.assign(cue.foot, { right: 0.05, up: 0.1, ahead: 0.5, pitch: -80 * DEG });
    motion.update(he.input, 1 / 60);
    const [stands, kicks] = feet();
    assert.ok(Math.hypot(...stands.map((value, i) => value - left[i])) < 1e-3, "the left one stands");
    const { hips } = motion.body;
    assert.ok(Math.abs(kicks[1] - hips.y - 0.1) < 1e-6 && Math.abs(kicks[2] - hips.z - 0.5) < 1e-6 && Math.abs(kicks[3] + 80 * DEG) < 1e-6);
    assert.ok(kicks[1] > right[1] + 0.5);
  });

  test("whatever is left of both dies away softly once nobody writes them", () => {
    const trunk = new PunchMotion();
    const view = { active: false, serial: 0, kind: "punch", hand: "right", item: "fists", blow: "slash", row: "punch", share: 1, armed: false };
    const frame = { far: 0, low: 0, inAir: false, empty: true, carried: true, knife: true, dash: 0, sliding: false };
    trunk.step(view, { landMs: 110, wholeMs: 400 }, frame, 1 / 60);
    Object.assign(trunk.cue, { kick: 1, view: 0.05 });
    // Another one begins, or none: the serial says so.
    trunk.serial = -1;
    trunk.active = true;
    let last = 1;
    for (let i = 0; i < 40; i += 1) {
      trunk.step(view, { landMs: 110, wholeMs: 400 }, frame, 1 / 60);
      assert.ok(trunk.cue.kick <= last && last - trunk.cue.kick < 0.25, `${last} to ${trunk.cue.kick}`);
      last = trunk.cue.kick;
    }
    assert.ok(last < 0.01 && Math.abs(trunk.cue.view) < 1e-3);
  });
});
