// The coolant a hit throws: every drop stays over the floor, the heavy ones leave a spot, and no spray fills the pool.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { impactParticles, impactSpots, sprayFromBody, sprayFromKill } = await loadModule("/src/game/scene/runtime/shot-fx/impact-particles.ts");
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
    const drops = (spray) => {
      empty(impactParticles);
      spray();
      return living(impactParticles).filter(isDrop).length;
    };
    const [leg, body, head] = ["leg", "body", "head"].map((zone) => drops(() => sprayFromBody(zone, wound(), toShooter, way, 0, 1, NOW)));
    const kill = drops(() => sprayFromKill(wound(), toShooter, way, 0, 1, NOW));
    assert.ok(leg >= 12 && leg < body && body < head && head < kill, `${leg}, ${body}, ${head}, ${kill}`);
  });

  test("the mist starts behind the wound, seen from the shooter, and never in front of the body", () => {
    sprayFromBody("body", wound(), toShooter, way, 0, 1, NOW);
    const mists = living(impactParticles).filter((one) => one[16] === MIST);
    assert.ok(mists.length >= 3);
    for (const mist of mists) assert.ok(mist[2] < -20.2, `${mist[2]}`);
  });

  test("the heavy drops of a kill lie on what he stood on, also up on a block", () => {
    for (const floorY of [0, 1.9]) {
      empty(impactSpots);
      empty(impactParticles);
      sprayFromKill(wound(floorY), toShooter, way, floorY, 1, NOW);
      const spots = living(impactSpots, NOW + 600);
      assert.ok(spots.length >= 6, `${spots.length}`);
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
    for (let ms = 0; ms < 2_000; ms += 56) {
      sprayFromBody("head", wound(), toShooter, way, 0, 1, NOW + ms);
      if (ms % 280 === 0) sprayFromKill(wound(), toShooter, way, 0, 1, NOW + ms);
      most = Math.max(most, living(impactParticles, NOW + ms).length);
    }
    const room = impactParticles.ring.array.length / impactParticles.ring.stride;
    assert.ok(most > 100 && most < room * 0.9, `${most} of ${room}`);
  });
});
