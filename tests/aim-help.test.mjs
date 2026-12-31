// What the aim assist may never do, whatever its numbers are. How much it is worth was tried
// with a made-up player (the plan's design/aim-assist).
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { AIM_HELP, AimHelp } = await loadModule("/src/sim/aim/aim-help.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");

const DEG = Math.PI / 180;
const OWN = { ...AIM_HELP };

const body = (id, x, z, vx = 0) => ({
  id, x, y: 1.12, z, halfWidth: 0.17, halfHeight: 0.32, headX: x, headY: 1.54, headZ: z, headRadius: 0.09, vx, vy: 0, vz: 0,
});
const drone = (id, x, z, vx = 0) => ({ ...body(id, x, z, vx), y: 1.9, halfWidth: 0.32, halfHeight: 0.29, headY: 1.9, headRadius: 0.108 });
const STILL = {
  dt: 1 / 60, x: 0, y: 1.6, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, handYaw: 0, handPitch: 0, gyroYaw: 0, gyroPitch: 0,
  zoom: 1, raising: false, kicking: false, scoped: false, reach: 35, strength: 1, targets: [], count: 0,
};
const at = (...targets) => ({ targets, count: targets.length });

/** All of the change in half a second of the same frame. */
function sumOf(input, frames = 30) {
  const help = new AimHelp();
  let sum = 0;
  for (let i = 0; i < frames; i += 1) {
    const { yaw, pitch } = help.step({ ...STILL, ...input });
    sum += Math.abs(yaw) + Math.abs(pitch);
  }
  return sum;
}

describe("aim assist: the rules", () => {
  afterEach(() => { Object.assign(AIM_HELP, OWN); });

  test("random frames and numbers: no hand, no turn; never more than the hand did, never against it", () => {
    const random = createRandom(2026);
    const between = (a, b) => a + (b - a) * random();
    const help = new AimHelp();
    let helped = 0;
    let some;
    for (let n = 0; n < 200_000; n += 1) {
      if (n % 500 === 0) for (const key of Object.keys(OWN)) AIM_HELP[key] = OWN[key] * between(0.3, 1.4);
      AIM_HELP.slow = Math.min(1, AIM_HELP.slow);
      AIM_HELP.bend = Math.min(1, AIM_HELP.bend);
      const rests = random() < 0.3;
      // The same ones for some frames, or nobody would ever have help.
      if (n % 8 === 0) {
        const z = -between(2, 60);
        const make = random() < 0.2 ? drone : body;
        some = at(...[0, 1, 2].map((i) => make(`t${i}`, between(-0.05, 0.05) * -z, z, between(-14, 14))));
      }
      const hand = () => (rests ? 0 : between(-1, 1) ** 3 * 6 * DEG);
      const input = {
        ...STILL,
        ...some,
        dt: 1 / [30, 60, 144][n % 3], vx: between(-9, 9), yaw: between(-4, 4) * DEG, pitch: between(-3, 3) * DEG,
        handYaw: hand(), handPitch: hand(), gyroYaw: random() < 0.5 ? 0 : between(-2, 2) * DEG, zoom: between(1, 3),
        raising: random() < 0.5, kicking: random() < 0.3, scoped: random() < 0.2, reach: between(10, 70), strength: random(),
      };
      const flat = Math.cos(input.pitch);
      const [handX, handY] = [input.handYaw * flat, input.handPitch];
      const long = Math.hypot(handX, handY);
      const { yaw, pitch, ownYaw, ownPitch } = help.step(input);
      assert.ok(Number.isFinite(yaw) && Number.isFinite(pitch));
      if (long === 0) {
        assert.deepEqual([yaw, pitch, ownYaw, ownPitch], [0, 0, 0, 0]);
        continue;
      }
      const [ownX, ownY] = [ownYaw * flat, ownPitch];
      const [addX, addY] = [yaw * flat - ownX, pitch - ownY];
      assert.ok(Math.hypot(handX + ownX, handY + ownY) <= long * (1 + 1e-9), "slowed and bent it is no longer");
      assert.ok(Math.hypot(addX, addY) <= long * (1 + 1e-9), "what is added is no longer than the hand");
      const along = (handX + ownX + addX) * handX + (handY + ownY + addY) * handY;
      assert.ok(along >= -1e-9 * long * long, `against the hand in frame ${n}`);
      if (yaw || pitch) helped += 1;
    }
    assert.ok(helped > 10_000, `only ${helped} frames had help`);
  });

  test("nothing without a target, with strength 0, in a scope, past the gun's reach, beside a tilt as quick as the thumb", () => {
    const near = { handYaw: 0.3 * DEG, ...at(body("a", 0.3, -15, 4)) };
    assert.ok(sumOf(near) > 0);
    for (const change of [{ count: 0 }, { strength: 0 }, { scoped: true }, { reach: 9 }, { gyroYaw: 0.31 * DEG }, { dt: 0 }]) {
      assert.equal(sumOf({ ...near, ...change }), 0, JSON.stringify(change));
    }
  });

  test("hands off: somebody who runs past the crosshair does not take the view along", () => {
    const help = new AimHelp();
    for (let i = 0; i < 240; i += 1) {
      const { yaw, pitch } = help.step({ ...STILL, ...at(body("a", -4 + i / 30, -12, 5)) });
      assert.deepEqual([yaw, pitch], [0, 0]);
    }
  });

  test("the pull down against a kick is not slowed, up is", () => {
    const onto = { ...at(body("a", 0, -15)), pitch: -1 * DEG, kicking: true };
    assert.equal(sumOf({ ...onto, handPitch: -0.2 * DEG }), 0);
    assert.ok(sumOf({ ...onto, handPitch: 0.2 * DEG }) > 0);
    assert.ok(sumOf({ ...onto, handPitch: -0.2 * DEG, kicking: false }) > 0);
  });

  test("a drone that glides is followed, and slows the hand like anybody else", () => {
    const help = new AimHelp();
    let turn;
    const pitch = Math.atan2(0.3, 15);
    for (let i = 0; i < 30; i += 1) turn = help.step({ ...STILL, ...at(drone("a", 0, -15, 1.6)), pitch, handYaw: -0.1 * DEG });
    assert.ok(turn.ownYaw > 0);
    assert.ok(turn.yaw < turn.ownYaw);
  });

  test("a target that stands still for long keeps every number sound", () => {
    const help = new AimHelp();
    for (let i = 0; i < 5000; i += 1) {
      const { yaw, pitch } = help.step({ ...STILL, ...at(body("a", 0, -15, i < 30 ? 3 : 0)), handYaw: 1e-4 });
      assert.ok(Number.isFinite(yaw) && Number.isFinite(pitch));
    }
  });

  test("the same turn at 30, 60 and 144 frames a second, also from a glass that tells its way 60 times a second", () => {
    const end = (fps, isGlass) => {
      const help = new AimHelp();
      let yaw = 0;
      let kept = 0;
      for (let i = 0; i < fps; i += 1) {
        let hand = (-9 * DEG) / fps;
        if (isGlass && fps > 60) {
          kept += hand;
          const tells = Math.floor(((i + 1) / fps) * 60) !== Math.floor((i / fps) * 60);
          hand = tells ? kept : 0;
          if (tells) kept = 0;
        }
        yaw += hand + help.step({ ...STILL, ...at(body("a", (3 * i) / fps, -15, 3)), dt: 1 / fps, yaw, handYaw: hand }).yaw;
      }
      return yaw / DEG;
    };
    for (const isGlass of [false, true]) {
      const turns = [30, 60, 144].map((fps) => end(fps, isGlass));
      assert.ok(Math.min(...turns) / Math.max(...turns) < 1.06, turns.join(" "));
      assert.ok(Math.max(...turns) < -9, "it has helped");
    }
  });
});
