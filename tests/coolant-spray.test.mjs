// The coolant a hit throws: as much as it did damage, every drop stays over the floor, the heavy ones leave a spot, and no spray fills the pool.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { BLOOD, Bleeder } = await loadModule("/src/game/scene/runtime/shot-fx/blood.ts");
const { impactParticles, impactSpots, sprayFromBody } = await loadModule("/src/game/scene/runtime/shot-fx/impact-particles.ts");
const { fxSeconds } = await loadModule("/src/game/scene/runtime/shot-fx/instance-ring.ts");

const NOW = 5_000;
const DROP = 7;
const MIST = 4;
const toShooter = new THREE.Vector3(0, 0, 1);
const way = new THREE.Vector3(0, 0, -1);
const wound = (floorY = 0) => new THREE.Vector3(2, floorY + 1.2, -20);

/** The living entries of a ring. */
function living({ ring }, nowMs = NOW) {
  const out = [];
  for (let i = 0; i < ring.array.length; i += ring.stride) {
    const one = ring.array.slice(i, i + ring.stride);
    if (one[3] > 0 && one[3] + one[7] > fxSeconds(nowMs) && one[7] > 0) out.push(one);
  }
  return out;
}
const empty = ({ ring }) => ring.array.fill(0);
const isDrop = (one) => one[16] === DROP;
const isMist = (one) => one[16] === MIST;

/** One hit on a body that was not hit before, as blood.ts has it. */
function hit(damage, zone = "body", { killed = false, byHand = false } = {}) {
  const bleeder = new Bleeder();
  bleeder.hit(damage, zone, killed, byHand, NOW, NOW);
  return bleeder;
}
const amountOf = (...args) => hit(...args).amount;
/** ... and thrown. */
const spray = (bleeder, zone = "body", floorY = 0, nowMs = NOW, from = way) => sprayFromBody(zone, wound(floorY), toShooter, from, floorY, bleeder, nowMs);

describe("how much a hit throws", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} and ${b}`);

  test("it follows the damage, more for a head, less for a leg", () => {
    for (const damage of [6, 11, 17, 30, 55]) {
      const [leg, body, head] = ["leg", "body", "head"].map((zone) => amountOf(damage, zone));
      assert.ok(leg < body * 0.75 && body * 1.25 < head, `${damage}: ${leg}, ${body}, ${head}`);
    }
    const body = [5, 9, 17, 30, 55, 100].map((damage) => amountOf(damage));
    for (let i = 1; i < body.length; i += 1) assert.ok(body[i] > body[i - 1] * 1.1, `${body}`);
  });

  test("a far, weak hit is small, a rifle's in the body middling, the hard head hit that kills the most there is", () => {
    assert.ok(amountOf(11, "leg") < 0.5);
    assert.ok(Math.abs(amountOf(30) - 1) < 0.2);
    near(amountOf(110, "head", { killed: true }), BLOOD.most);
    near(amountOf(300, "head", { killed: true }), BLOOD.most);
  });

  test("the hit that kills throws more than the same one that does not", () => {
    for (const zone of ["leg", "body", "head"]) assert.ok(amountOf(17, zone, { killed: true }) > amountOf(17, zone) * 1.4, zone);
  });

  test("the pellets of a shot throw together what one hit with their damage would, also when they land one after the other", () => {
    for (const count of [1, 3, 9]) {
      const bleeder = new Bleeder();
      let thrown = 0;
      let mist = 0;
      for (let n = 0; n < count; n += 1) {
        bleeder.hit(10, "body", false, false, NOW, NOW + n);
        thrown += bleeder.amount;
        mist += bleeder.mist;
      }
      near(thrown, amountOf(10 * count));
      near(mist, thrown);
      near(bleeder.shot, thrown);
      // The next shot begins again.
      bleeder.hit(10, "body", false, false, NOW + 900, NOW + 900);
      near(bleeder.amount, amountOf(10));
    }
  });

  test("a spray never has more mist than two of its hits, and one after a while has all of its own again", () => {
    const bleeder = new Bleeder();
    const thrown = [];
    for (let ms = 0; ms < 1_500; ms += 56) {
      bleeder.hit(17, "body", false, false, NOW + ms, NOW + ms);
      thrown.push([ms, bleeder.mist]);
      // What is thrown fades evenly over `mistMs`.
      const there = thrown.reduce((sum, [at, mist]) => sum + mist * Math.max(0, 1 - (ms - at) / BLOOD.mistMs), 0);
      assert.ok(there <= amountOf(17) * BLOOD.mistHits + 1e-9, `${there} after ${ms} ms`);
    }
    assert.ok(bleeder.mist < bleeder.amount * 0.6);
    bleeder.hit(17, "body", true, false, NOW + 1_520, NOW + 1_520);
    near(bleeder.mist, bleeder.amount);
    bleeder.hit(17, "body", false, false, NOW + 3_000, NOW + 3_000);
    near(bleeder.mist, bleeder.amount);
  });

  test("a hand goes by its damage too, and throws less than a bullet", () => {
    assert.ok(amountOf(25, "body", { byHand: true }) < amountOf(25));
    assert.ok(amountOf(90, "head", { byHand: true }) > amountOf(25, "body", { byHand: true }) * 2);
  });

  test("the slider takes all of it along, and at 0 nothing flies", () => {
    const { amount } = BLOOD;
    try {
      const today = amountOf(30);
      BLOOD.amount = amount * 2;
      near(amountOf(30), today * 2);
      BLOOD.amount = 0;
      empty(impactParticles);
      for (const zone of ["leg", "body", "head"]) spray(hit(110, zone, { killed: true }), zone);
      assert.equal(living(impactParticles).length, 0);
    } finally {
      BLOOD.amount = amount;
    }
  });
});

describe("the spray of a hit", () => {
  const random = Math.random;
  beforeEach(() => {
    let seed = 7;
    Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    empty(impactParticles);
    empty(impactSpots);
  });
  afterEach(() => {
    Math.random = random;
    empty(impactParticles);
    empty(impactSpots);
  });

  test("a head throws more than a body, a body more than a leg, and a kill the most", () => {
    const drops = (zone, killed) => {
      empty(impactParticles);
      spray(hit(30, zone, { killed }), zone);
      return living(impactParticles).filter(isDrop).length;
    };
    const [leg, body, head] = ["leg", "body", "head"].map((zone) => drops(zone, false));
    const kill = drops("head", true);
    assert.ok(leg >= 6 && leg < body && body < head && head < kill, `${leg}, ${body}, ${head}, ${kill}`);
  });

  test("a hit is a little calmer than it was before he found it too much, and no less than half", () => {
    // The body hit of then: 15 drops to the front, 6 behind, 3 heavy ones, and 4 mists.
    let drops = 0;
    let mists = 0;
    for (let n = 0; n < 200; n += 1) {
      empty(impactParticles);
      spray(hit(30));
      drops += living(impactParticles).filter(isDrop).length / 200;
      mists += living(impactParticles).filter(isMist).length / 200;
    }
    assert.ok(drops > 24 * 0.5 && drops < 24 * 0.85, `${drops}`);
    assert.ok(mists > 2 && mists < 4, `${mists}`);
  });

  test("a hand throws nothing out behind", () => {
    spray(hit(55, "body", { byHand: true }), "body", 0, NOW, null);
    assert.ok(living(impactParticles).some(isDrop));
    assert.ok(!living(impactParticles).some(isMist));
  });

  test("the mist starts behind the wound, seen from the shooter, and never in front of the body", () => {
    spray(hit(30));
    const mists = living(impactParticles).filter(isMist);
    assert.ok(mists.length >= 2);
    for (const mist of mists) assert.ok(mist[2] < -20.2, `${mist[2]}`);
  });

  test("the heavy drops of a kill lie on what he stood on, also up on a block", () => {
    for (const floorY of [0, 1.9]) {
      empty(impactSpots);
      empty(impactParticles);
      spray(hit(110, "head", { killed: true }), "head", floorY);
      const spots = living(impactSpots, NOW + 600);
      assert.ok(spots.length >= 4, `${spots.length}`);
      for (const spot of spots) {
        assert.ok(Math.abs(spot[1] - floorY) < 0.03, `${spot[1]}`);
        assert.ok(Math.hypot(spot[0] - 2, spot[2] + 20) < 2.5);
        // None before its drop is down.
        assert.ok(spot[3] > fxSeconds(NOW + 150), `${spot[3]}`);
      }
      for (const drop of living(impactParticles).filter(isDrop)) assert.equal(drop[19], Math.fround(floorY));
    }
  });

  test("two seconds of the fastest gun on one body never fill a pool", () => {
    let most = 0;
    const bleeder = new Bleeder();
    for (let ms = 0; ms < 2_000; ms += 56) {
      bleeder.hit(18, "head", ms % 280 === 0, false, NOW + ms, NOW + ms);
      spray(bleeder, "head", 0, NOW + ms);
      most = Math.max(most, living(impactParticles, NOW + ms).length);
    }
    const room = impactParticles.ring.array.length / impactParticles.ring.stride;
    assert.ok(most > 100 && most < room * 0.9, `${most} of ${room}`);
  });
});
