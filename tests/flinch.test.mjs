// A dummy or a bot gives way when a fist lands on it: the feet stay, it ends exactly where it was, and no blow means no change.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { flinchTarget, standTarget } from "./flinch-body.mjs";
import { BODIES } from "./real-body.mjs";

const { Flinch, endFlinches } = await loadModule("/src/game/melee/flinch.ts");
const { FLINCH } = await loadModule("/src/game/melee/flinch-data.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { createHitboxHit } = await loadModule("/src/game/hitboxes.ts");
const { Punches } = await loadModule("/src/game/scene/runtime/punches.ts");

const { TuningBook } = await loadModule("/src/game/tuning/values.ts");
const { TUNING_TABS } = await loadModule("/src/game/tuning/tabs.ts");

const MALE = { file: BODIES.male, id: "m-noedge" };
const FEMALE = { file: BODIES.female, id: "f-swat" };
const WHOLE_MS = FLINCH.riseMs + FLINCH.homeMs;
/** Zone, place (metres: to its left, up). */
const HITS = [["head", 0, 1.5], ["body", 0, 1.27], ["body", 0, 1], ["leg", 0.1, 0.5], ["leg", -0.1, 0.5]];
const SOLES = ["LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"];
const away = (a, b, name) => Math.hypot(...a.at(name).map((v, i) => v - b.at(name)[i]));
const shoulders = (one) => one.at("LeftArm").map((v, i) => (v + one.at("RightArm")[i]) / 2);
/** The arms on a gun are solved from where they were, so theirs differ in the last digit. */
function samePose(a, b, text, least = 1e-12) {
  const [one, other] = [a.pose(), b.pose()];
  const most = Math.max(...one.map((v, i) => Math.abs(v - other[i])));
  assert.ok(most < least, `${text}: ${most} off the old pose`);
}
/** Twins: one is struck, the other is what it would have done. */
const twins = async (...args) => [await standTarget(...args), await standTarget(...args)];
const both = (pair, ms) => pair.forEach((one) => one.frame(ms));

describe("a flinch", () => {
  afterEach(() => {
    FLINCH.amount = 1;
  });

  for (const [name, body] of [["male", MALE], ["female", FEMALE]]) {
    for (const kind of ["dummy", "bot"]) {
      test(`${kind}, ${name} body: the feet stay, it gives way as far as it should, and ends exactly in the old pose`, async () => {
        for (const [zone, left, up] of HITS) {
          for (const [hand, power] of [["left", 1], ["right", FLINCH.flying]]) {
            const pair = await twins(kind, body, { yaw: 0.7 });
            const [struck, calm] = pair;
            struck.strike(zone, left, up, { hand, power });
            const most = {};
            const text = `${zone} ${up} ${hand} ${power}`;
            for (let ms = 0; ms < WHOLE_MS; ms += 5) {
              both(pair, 5);
              // Seen from between them: how far, and how far back.
              for (const bone of SOLES) assert.ok(away(struck, calm, bone) < 0.0006, `${text}: ${bone} slides ${away(struck, calm, bone)} m`);
              const back = shoulders(calm)[2] - shoulders(struck)[2];
              const head = calm.at("Head")[2] - struck.at("Head")[2];
              if (!(most.back > back)) Object.assign(most, { back, backAt: ms + 5 });
              most.head = Math.max(most.head ?? 0, head);
              most.any = Math.max(most.any ?? 0, away(struck, calm, "Head"));
              most.sink = Math.max(most.sink ?? 0, calm.at("Hips")[1] - struck.at("Hips")[1]);
              // The gun goes along: the hands stay where they are on it.
              if (kind === "bot") {
                const apart = (one) => one.bones.LeftHand.getWorldPosition(new THREE.Vector3()).distanceTo(one.bones.RightHand.getWorldPosition(new THREE.Vector3()));
                assert.ok(Math.abs(apart(struck) - apart(calm)) < 0.004, `${text}: hands on the gun`);
              }
            }
            assert.ok(most.any < 0.075 * power, `${text}: head ${most.any} m`);
            if (zone === "head") assert.ok(most.head > 0.035 * power && most.head > most.back, `${text}: the head ${most.head}, more than the chest ${most.back}`);
            if (up === 1.27) {
              assert.ok(most.back > 0.04 * power && most.back < 0.062 * power, `${text}: chest ${most.back} m`);
              assert.ok(Math.abs(most.backAt - FLINCH.riseMs) <= 5, `${text}: there after ${most.backAt} ms`);
            }
            if (zone === "leg") assert.ok(most.sink > 0.025 * power, `${text}: knees ${most.sink} m`);
            both(pair, 5);
            assert.equal(struck.flinch.on, false, "over");
            if (kind === "bot") samePose(struck, calm, text);
            else assert.deepEqual(struck.pose(), calm.pose(), `${text}: the old pose, to the last digit`);
          }
        }
      });
    }
  }

  test("a walking and a crouching bot: the feet go on as they would have", async () => {
    for (const how of [{ vx: 4 }, { crouch: true }]) {
      const pair = await twins("bot", MALE, how);
      for (let i = 0; i < 40; i += 1) both(pair, 1000 / 60);
      pair[0].strike("body", 0, how.crouch ? 0.9 : 1.27);
      for (let i = 0; i < 16; i += 1) {
        both(pair, 1000 / 60);
        for (const bone of SOLES) assert.ok(away(...pair, bone) < 0.004, `${bone} ${away(...pair, bone)}`);
      }
      samePose(...pair, JSON.stringify(how));
    }
  });

  test("left and right fists turn it to their own side, from the front and from behind", async () => {
    for (const way of [[0, 0, -1], [0, 0, 1]]) {
      for (const hand of ["left", "right"]) {
        const pair = await twins("dummy", MALE);
        pair[0].strike("body", 0, 1.27, { hand, way });
        both(pair, FLINCH.riseMs);
        const along = (name) => (pair[0].at(name)[2] - pair[1].at(name)[2]) * way[2];
        // Whoever stands before it has its right shoulder on his left side.
        const near = (hand === "left") === (way[2] < 0) ? "RightArm" : "LeftArm";
        const far = near === "RightArm" ? "LeftArm" : "RightArm";
        assert.ok(along(near) > along(far) + 0.03, `${hand} ${way}: ${along(near)} and ${along(far)}`);
      }
    }
  });

  test("the same at 30, 60, 144 and 200 frames a second, and it stands in a pause", async () => {
    const at = 120;
    const seen = [];
    for (const rate of [30, 60, 144, 200]) {
      const one = new Flinch();
      const start = 1000;
      one.strike({ zone: "head", left: 0.2, ahead: -0.98, chest: 0, side: 1, hand: "left", power: 1 }, start);
      for (let now = start; now < start + at - 1e-6; now += 1000 / rate) one.take(now);
      one.take(start + at);
      seen.push([...one.now]);
      one.take(start + at);
      assert.deepEqual([...one.now], seen[0], "no time passes, nothing moves");
    }
    for (const now of seen) assert.deepEqual(now, seen[0]);
  });

  test("a second blow goes on from where the body is, without a jump, and many never add up past the limit", () => {
    const one = new Flinch();
    const blow = { zone: "body", left: 0, ahead: -1, chest: 1, side: 1, hand: "left", power: FLINCH.flying };
    let last = [...one.now];
    let furthest = 0;
    for (let now = 1000; now < 2200; now += 1) {
      if ((now - 1000) % 60 === 0 && now < 1700) one.strike({ ...blow, hand: now % 120 ? "left" : "right" }, now);
      one.take(now);
      const step = Math.max(...one.now.map((v, i) => Math.abs(v - last[i])));
      assert.ok(step < 0.17, `${step} blows in a millisecond at ${now}`);
      furthest = Math.max(furthest, ...one.now.map(Math.abs));
      last = [...one.now];
    }
    assert.ok(furthest > FLINCH.flying && furthest <= FLINCH.most + 1e-9, `${furthest}`);
    assert.ok(last.every((v) => v === 0) && !one.on);
  });

  test("the slider: nothing at 0, not even a posed frame more, and never past the limit at 200%", async () => {
    FLINCH.amount = 0;
    const pair = await twins("bot", MALE);
    pair[0].strike("head", 0, 1.5);
    assert.equal(pair[0].flinch.on, false);
    for (let i = 0; i < 10; i += 1) {
      both(pair, 10);
      assert.deepEqual(pair[0].pose(), pair[1].pose());
    }
    FLINCH.amount = 2;
    pair[0].strike("head", 0, 1.5, { power: FLINCH.flying });
    both(pair, FLINCH.riseMs);
    assert.ok(Math.abs(Math.hypot(pair[0].flinch.now[0], pair[0].flinch.now[1]) - FLINCH.most) < 1e-9);
    for (const bone of SOLES) assert.ok(away(...pair, bone) < 0.0006, bone);
  });

  test("a fall, a new life and the menu leave nothing of it", async () => {
    const pair = await twins("bot", MALE);
    const [struck] = pair;
    struck.strike("head", 0, 1.5);
    both(pair, 30);
    const flinching = ["Head", "LeftHand", "LeftLeg"].map((bone) => struck.at(bone));
    struck.flinch.clear();
    struck.fall.start({ boxes: [], ramps: [], floors: [] }, 0, 0, 0, null);
    struck.frame(0);
    ["Head", "LeftHand", "LeftLeg"].forEach((bone, i) => {
      const off = Math.hypot(...struck.at(bone).map((v, k) => v - flinching[i][k]));
      assert.ok(off < 1e-6, `the fall leaves from the pose of the hit: ${bone} ${off}`);
    });

    const again = await twins("bot", MALE);
    for (const end of [(one) => one.motion.start({ x: 3, z: -7, yaw: 0, speed: 0, crouch: false, faceMove: false }), () => endFlinches()]) {
      again[0].strike("head", 0, 1.5);
      both(again, 30);
      again.forEach(end);
      both(again, 16);
      assert.equal(again[0].flinch.on, false);
      samePose(...again, "a new life or the menu", 1e-7);
    }
  });

  test("the hitboxes go with the drawn head", async () => {
    const pair = await twins("dummy", MALE);
    const [struck] = pair;
    pair[0].strike("head", 0, 1.5);
    both(pair, FLINCH.riseMs);
    const hit = createHitboxHit();
    const front = pair.map((one) => {
      const head = one.bones.Head.getWorldPosition(new THREE.Vector3());
      const from = new THREE.Vector3(head.x, head.y + 0.08, one.root.position.z - 2);
      assert.ok(one.handle.hitboxes.raycast(new THREE.Ray(from, new THREE.Vector3(0, 0, 1)), 5, hit));
      assert.equal(hit.zone, "head");
      return hit.point.z;
    });
    const drawn = struck.at("Head")[2] - pair[1].at("Head")[2];
    assert.ok(front[0] - front[1] > 0.03 && front[0] - front[1] < 0.12, `hitbox ${front[0] - front[1]}, bone ${-drawn}`);
  });

  test("with the clips: the back alone bends, and the bones are given back as the clip had them", async () => {
    const pair = await twins("bot", MALE, { clips: true });
    const [struck, calm] = pair;
    struck.strike("body", 0, 1.27);
    both(pair, FLINCH.riseMs);
    const back = shoulders(calm)[2] - shoulders(struck)[2];
    assert.ok(back > 0.025 && back < 0.07, `chest ${back} m`);
    for (const bone of ["Hips", "LeftLeg", "RightLeg", ...SOLES]) assert.equal(away(struck, calm, bone), 0, bone);
    for (let i = 0; i < 25; i += 1) both(pair, 10);
    assert.equal(struck.flinch.on, false);
    assert.deepEqual(struck.pose(), calm.pose());
  });

  test("saved tuning: from before the punch it changes nothing, with a punch but no flinch it plays as it did, without one", () => {
    const book = new TuningBook(TUNING_TABS);
    const all = book.everyNumber({});
    assert.equal(all["melee.flinch"], 100);
    const older = Object.fromEntries(Object.entries(all).filter(([key]) => key !== "melee.flinch"));
    assert.deepEqual(book.changesFor({ changed: {}, all: older }), { "melee.flinch": 0 });
    assert.deepEqual(book.changesFor({ changed: {}, all }), {});
    assert.deepEqual(book.changesFor({ changed: {}, all: Object.fromEntries(Object.entries(older).filter(([key]) => !key.startsWith("melee."))) }), {});
  });

  test("a drone does nothing", () => {
    flinchTarget({ root: new THREE.Group() }, { zone: "body", point: new THREE.Vector3() }, new THREE.Vector3(0, 0, -1), "left", 1, 0);
    flinchTarget(undefined, { zone: "body", point: new THREE.Vector3() }, new THREE.Vector3(0, 0, -1), "left", 1, 0);
  });

  test("a punch in the game: it lands and the body flinches in that frame; the one that kills leaves the fall alone", async () => {
    const one = await standTarget("dummy", MALE, { yaw: Math.PI });
    const target = { id: "made", kind: "dummy", disabled: false };
    let killed = false;
    const wounds = [];
    const audio = new Proxy({}, { get: () => () => {} });
    const punches = new Punches({
      castWorld: () => null, getTargets: () => [target], getHandle: () => one.handle, bringDown: () => {},
      bullets: { handleOf: () => one.handle },
      wound: (hit, _way, blow) => wounds.push(blow),
      game: { getAudio: () => audio, getStore: () => ({ hit: () => ({ hpBefore: 100, hpAfter: 70, killed, kind: "dummy" }) }) },
    });
    const chest = one.root.position.clone().setY(1.27);
    const eye = chest.clone().add(new THREE.Vector3(0, 0.25, 0.75));
    const look = { eye, from: eye, way: chest.clone().sub(eye).normalize(), firstPerson: true };
    const land = () => {
      const from = one.now;
      punches.press(from);
      for (let ms = 0; ms < 700; ms += 10) {
        one.now += 10;
        punches.step({ armed: true, free: true, inAir: false }, look, one.now);
        if (punches.melee.landed) return punches.view.strike.kind;
      }
      return null;
    };
    assert.equal(land(), "target");
    assert.equal(one.flinch.on, true);
    one.frame(WHOLE_MS + 1);
    assert.equal(one.flinch.on, false);
    one.now += 600;
    killed = true;
    assert.equal(land(), "target");
    assert.equal(one.flinch.on, false, "no flinch before a fall");
    assert.deepEqual(wounds, ["fist", "fist"], "each leaves its dent");
  });

  test("a knife in his hand: each strike cuts at its own time, deals what the fist deals, and the bars count it", async () => {
    const one = await standTarget("dummy", MALE, { yaw: Math.PI });
    const target = { id: "made", kind: "dummy", disabled: false };
    const heard = [];
    const wounds = [];
    const damages = [];
    const audio = new Proxy({}, { get: (_, name) => (...args) => { heard.push([name, ...args]); } });
    const punches = new Punches({
      castWorld: () => null, getTargets: () => [target], getHandle: () => one.handle, bringDown: () => {},
      bullets: { handleOf: () => one.handle },
      wound: (_hit, _way, blow) => wounds.push(blow),
      game: { getAudio: () => audio, getStore: () => ({ hit: (_, damage) => { damages.push(damage); return { hpBefore: 100, hpAfter: 45, killed: false, kind: "dummy" }; } }) },
    });
    punches.melee.inEmptyHand = "fantail";
    let counted = 0;
    punches.count.struck = () => { counted += 1; };
    const chest = one.root.position.clone().setY(1.27);
    const eye = chest.clone().add(new THREE.Vector3(0, 0.25, 0.75));
    const look = { eye, from: eye, way: chest.clone().sub(eye).normalize(), firstPerson: true };
    const strike = (weight) => {
      heard.length = wounds.length = damages.length = 0;
      const from = one.now;
      punches.press(from, weight);
      for (let ms = 0; ms < 1000; ms += 10) {
        one.now += 10;
        punches.step({ armed: false, free: true, inAir: false }, look, one.now);
        if (punches.melee.landed) return { blow: punches.view.blow, after: one.now - punches.melee.startedAt };
      }
      return null;
    };
    const names = () => heard.map(([name]) => name);
    for (const [i, [weight, blow, afterMs, dent, damage]] of [
      ["light", "slash", MELEE.knife.landMs, "slash", MELEE.punch.body], ["heavy", "hook", MELEE.knifeHeavy.landMs, "stab", MELEE.heavy.body], ["heavy", "hook", MELEE.knifeHeavy.landMs, "stab", MELEE.heavy.body],
    ].entries()) {
      const struck = strike(weight);
      assert.equal(struck.blow, blow);
      assert.ok(Math.abs(struck.after - afterMs) <= 10, `${struck.after}`);
      assert.deepEqual(wounds, [dent]);
      assert.ok(names().includes("playKnife") && !names().includes("playPunch"), names().join());
      assert.deepEqual(damages, [damage]);
      assert.equal(counted, i + 1);
      assert.equal(one.flinch.on, true);
      one.now += MELEE.knifeHeavy.nextMs;
    }
  });
});
