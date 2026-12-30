// The draw of the knife, the way away, the two looks at it and the small life at rest, without a body: a hand and a knife.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { KNIFE_TIMES, KnifeShow } = await loadModule("/src/game/scene/runtime/knife-show.ts");
const { createKnifePose, turnTo } = await loadModule("/src/game/scene/runtime/knife-pose.ts");
const { handOnKnife } = await loadModule("/src/game/scene/runtime/melee-model.ts");
const { getMeleeLook, readLights } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");

const look = getMeleeLook("rigger");
const BODIES = ["m-noedge", "f-swat"];
const WHOLE = { coming: KNIFE_TIMES.comingMs, looking: KNIFE_TIMES.lookMs, rare: KNIFE_TIMES.rareLookMs, going: KNIFE_TIMES.goingMs, held: 0 };

/** Plays one motion; `each(pose, ms, hand)` in every frame. */
function play(what, { id = "m-noedge", own = 1, rate = 60, until = WHOLE[what], speed = 0, chance = 0.4, down = [0, -1, 0], still = 0 } = {}, each) {
  const show = new KnifeShow();
  const holds = getMeleeHolds("rigger", id);
  const rest = look.rest[id];
  const out = createKnifePose();
  const frame = {
    look, rest, holds, own, speed, dt: 1 / rate, nowMs: 0, aim: new THREE.Vector3(), meets: "none", shoulder: new THREE.Vector3(), arm: 0.5,
    down: new THREE.Vector3(...down).normalize(),
  };
  const view = { doing: what === "rare" ? "looking" : what, from: "held", fromMs: 0, cut: false, serial: 1, ms: 0, wholeMs: WHOLE[what], rare: what === "rare", chance };
  const hand = { at: new THREE.Vector3(), turn: new THREE.Quaternion() };
  const once = (ms, dt) => {
    Object.assign(out, { hold: "fist", toHold: "fist", toShare: 0, spin: 0, ring: 0, hand: 1, free: false });
    out.sounds.length = 0;
    readLights(look.light, 0, null, out.lights);
    out.at.fromArray(rest.fist.at);
    turnTo(rest.fist.blade, rest.fist.spine, out.turn);
    view.ms = ms;
    frame.dt = dt;
    show.pose(view, frame, out);
    if (out.free) {
      hand.at.copy(out.wrist);
      hand.turn.copy(out.palm);
    } else handOnKnife(holds.fist, out.at, out.turn, hand.at, hand.turn);
  };
  for (let n = 0; n * (1000 / rate) < until; n += 1) {
    const ms = n * (1000 / rate);
    once(ms, 1 / rate);
    each(out, ms, hand);
    for (let i = 0; i < still; i += 1) {
      once(ms, 0);
      each(out, ms, hand, true);
    }
  }
  return holds;
}
const place = (out, at) => new THREE.Vector3(...at).applyQuaternion(out.turn).add(out.at);
const heard = (what, options) => {
  const sounds = [];
  play(what, options, (out, ms) => out.sounds.forEach(({ sound, take }) => sounds.push([sound + (take ?? ""), ms])));
  return sounds;
};

describe("the show of the knife", () => {
  test("nothing jumps in it, in the hand's way or the knife's, and it ends as it is carried", () => {
    for (const id of BODIES) {
      for (const own of [1, 0]) {
        for (const what of ["coming", "looking", "rare"]) {
          let last = null;
          let end = null;
          play(what, { id, own, rate: 200 }, (out, ms, hand) => {
            const now = [out.at.clone(), place(out, look.sockets.tip.at), hand.at.clone()];
            // The tip goes round the finger at up to 6 m/s, a quick arm at 7.
            if (last) now.forEach((at, i) => assert.ok(at.distanceTo(last[i]) < 0.045, `${what} ${id} own ${own}: ${["grip", "tip", "wrist"][i]} ${(at.distanceTo(last[i]) * 100).toFixed(1)} cm at ${ms}`));
            last = now;
            end = [out.at.clone(), out.turn.clone()];
          });
          const { fist } = look.rest[id];
          assert.ok(end[0].distanceTo(new THREE.Vector3(...fist.at)) < 0.002, `${what} ends ${end[0].toArray()}`);
          assert.ok(end[1].angleTo(turnTo(fist.blade, fist.spine, new THREE.Quaternion())) < 0.02);
        }
      }
    }
  });

  test("it is the same at every frame rate, and a frame that stands changes nothing and is silent", () => {
    for (const what of ["coming", "looking", "rare"]) {
      const seen = new Map();
      play(what, { rate: 60 }, (out, ms) => seen.set(Math.round(ms), out.at.clone()));
      let same = 0;
      play(what, { rate: 180, still: 2 }, (out, ms, _hand, stands) => {
        if (stands) assert.equal(out.sounds.length, 0);
        const at = seen.get(Math.round(ms));
        if (!at || Math.abs(ms / (1000 / 60) - Math.round(ms / (1000 / 60))) > 1e-6) return;
        assert.ok(at.distanceTo(out.at) < 1e-9);
        same += 1;
      });
      assert.ok(same > 20);
    }
  });

  test("drawn, it goes round the finger more than once and is in the fist when the sound says so", () => {
    for (const id of BODIES) {
      let turned = 0;
      let last = null;
      let shutAt = null;
      play("coming", { id, rate: 200 }, (out, ms, hand) => {
        // Where the blade points, in the hand.
        const blade = new THREE.Vector3(0, 0, 1).applyQuaternion(out.turn).applyQuaternion(hand.turn.clone().invert());
        const angle = Math.atan2(blade.y, blade.z);
        if (last !== null && ms < 280) turned += Math.abs(Math.atan2(Math.sin(angle - last), Math.cos(angle - last)));
        last = angle;
        if (shutAt === null && out.toShare > 0.999) shutAt = ms;
      });
      assert.ok(turned > Math.PI * 2, `${turned}`);
      assert.ok(Math.abs(shutAt - 385) < 12, `${shutAt}`);
    }
    assert.deepEqual(heard("coming"), [["draw", 0]]);
  });

  test("the finger is in the middle of the ring while it turns, and never goes through its bow", () => {
    for (const id of BODIES) {
      const { axle } = getMeleeHolds("rigger", id);
      // The middle of the ring, seen from the wrist of a hand whose finger is in it.
      const inRing = new THREE.Vector3(...look.sockets.ring.at).sub(axle.wrist).applyQuaternion(axle.turn.clone().invert());
      const along = new THREE.Vector3(1, 0, 0).applyQuaternion(axle.turn.clone().invert());
      for (const [what, from, to] of [["coming", 0, 280], ["looking", 1775, 2105]]) {
        play(what, { id, rate: 144 }, (out, ms, hand) => {
          if (ms < from || ms > to) return;
          const ring = place(out, look.sockets.ring.at).sub(hand.at).applyQuaternion(hand.turn.clone().invert());
          assert.ok(ring.distanceTo(inRing) < 0.002, `${what} at ${ms}: ${ring.distanceTo(inRing)}`);
        });
      }
      // In the rare one the knife turns on the pin as well: the ring comes on over the tip, along the finger.
      let least = 1;
      play("rare", { id, rate: 144 }, (out, ms, hand) => {
        if (ms < 440 || ms > 2140) return;
        const pin = [0, look.sockets.ring.at[1], -0.041];
        const back = new THREE.Vector3(0, 0, look.sockets.ring.at[2] - pin[2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), out.ring);
        const ring = place(out, [pin[0] + back.x, pin[1], pin[2] + back.z]).sub(hand.at).applyQuaternion(hand.turn.clone().invert()).sub(inRing);
        const off = ring.addScaledVector(along, -ring.dot(along)).length();
        assert.ok(off < 0.002, `${ms}: ${off}`);
        least = Math.min(least, off);
      });
      assert.ok(least < 0.001);
    }
  });

  test("the bars run up once as it is drawn, and in the rare look each pass lights another one", () => {
    const { rest, lit, flash } = look.light;
    const firsts = [null, null, null];
    play("coming", { rate: 200 }, (out, ms) => out.lights.slice(0, 3).forEach((level, i) => { if (level > (rest + lit) / 2) firsts[i] ??= ms; }));
    assert.ok(firsts.every(Boolean) && firsts[0] >= 385 && firsts[0] < firsts[1] && firsts[1] < firsts[2], `${firsts}`);
    play("coming", {}, (out, ms) => { if (ms < 380) assert.deepEqual(out.lights, [rest, rest, rest, 0]); });

    const counts = new Set();
    let slot = 0;
    play("rare", { rate: 200 }, (out, ms) => {
      const on = out.lights.slice(0, 3).filter((level) => level >= lit).length;
      counts.add(on);
      if (ms < 2900) assert.equal(out.lights[3], 0);
      slot = Math.max(slot, out.lights[3]);
    });
    assert.deepEqual([...counts].sort(), [0, 1, 2, 3]);
    assert.equal(slot, flash);
    play("looking", {}, (out) => assert.deepEqual(out.lights, [rest, rest, rest, 0]));
  });

  test("every sound comes once, at every frame rate", () => {
    for (const rate of [30, 60, 144, 200]) {
      assert.deepEqual(heard("rare", { rate }).map(([sound]) => sound), ["spin", "catch", "catch", "bar0", "bar1", "bar2", "spin", "catch", "spin", "catch", "flash"], `${rate}`);
      assert.deepEqual(heard("looking", { rate }).map(([sound]) => sound), ["spin", "spin", "catch"]);
      assert.deepEqual(heard("going", { rate }), [["away", 0]]);
      assert.deepEqual(heard("held", { rate: 60, until: 30000 }), []);
    }
  });

  test("on the shackle it hangs down, wherever he looks", () => {
    for (const down of [[0, -1, 0], [0, -0.8, -0.6], [0, -0.8, 0.6]]) {
      play("rare", { down }, (out, ms) => {
        if (ms < 1020 || ms > 1075) return;
        const blade = new THREE.Vector3(0, 0, 1).applyQuaternion(out.turn);
        assert.ok(blade.angleTo(new THREE.Vector3(...down)) < 0.35, `${down} at ${ms}: ${blade.angleTo(new THREE.Vector3(...down))}`);
      });
    }
  });

  test("it is out of the picture before a gun is up, and the hand is the gun's from the start", () => {
    let last = null;
    play("going", { rate: 200 }, (out) => {
      assert.equal(out.hand, 0);
      last = place(out, look.sockets.tip.at);
    });
    // Under the lower edge of a picture 50 degrees high, and with a wide one of 80.
    assert.ok(last.y < last.z * Math.tan(40 * (Math.PI / 180)), `${last.toArray()}`);
  });

  test("standing for some seconds he turns it a little now and then, off the crosshair, and never while he goes", () => {
    let moved = 0;
    let begins = null;
    const start = new THREE.Vector3(...look.rest["m-noedge"].fist.at);
    let tipAtRest = null;
    play("held", { until: 30000 }, (out, ms) => {
      const tip = place(out, look.sockets.tip.at);
      tipAtRest ??= tip.clone();
      const way = tip.distanceTo(tipAtRest);
      if (way > 0.004) begins ??= ms;
      moved = Math.max(moved, way);
      assert.ok(tip.x / -tip.z > 0.08, `${ms}: ${tip.x / -tip.z}`);
      assert.ok(out.at.distanceTo(start) < 1e-9);
    });
    assert.ok(begins > 4000, `${begins}`);
    assert.ok(moved > 0.008 && moved < 0.09, `${moved}`);
    play("held", { until: 30000, speed: 5 }, (out) => {
      assert.ok(out.at.distanceTo(start) < 1e-9);
      assert.ok(place(out, look.sockets.tip.at).distanceTo(tipAtRest) < 1e-6);
      assert.equal(out.ring, 0);
    });
  });
});
