// Empty cases: where they fly and when they touch, and when a hot gun steams.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { createCaseFlight, planCaseFlight } = await loadModule("/src/game/scene/runtime/shot-fx/casing-flight.ts");
const { casings } = await loadModule("/src/game/scene/runtime/shot-fx/casings.ts");
const { gunSmoke } = await loadModule("/src/game/scene/runtime/shot-fx/gun-smoke.ts");
const { CASES, GunLeavings, Spray, STEAM_AFTER } = await loadModule("/src/game/scene/runtime/gun-leavings.ts");
const { GUN_RULES } = await loadModule("/src/game/weapons/gun-rules.ts");

const FLOOR = { kind: "slab", minX: -50, maxX: 50, minZ: -50, maxZ: 50, y: 0 };
const worldOf = (more = {}) => createMoveWorld({ walkableSurfaces: [FLOOR], ...more });
const box = (center, size) => ({ center, size });

/** Where it is after `t` seconds, from the pieces the shader gets. */
function placeAt(flight, t) {
  const at = [flight.x, flight.y, flight.z];
  let left = t;
  for (let leg = 0; leg < 3; leg += 1) {
    const [vx, vy, vz, seconds] = flight.legs.slice(leg * 4, leg * 4 + 4);
    const s = Math.min(left, seconds);
    at[0] += vx * s;
    at[1] += vy * s - 4.905 * s * s;
    at[2] += vz * s;
    left -= s;
  }
  return at;
}
const plan = (world, from, way, middle = [from[0], from[2]]) => {
  const flight = createCaseFlight();
  planCaseFlight(world, flight, ...middle, ...from, ...way, 0.006);
  return flight;
};

describe("the way of an empty case", () => {
  test("from the shoulder it is in the air for about 0.7 s, bounces and comes to lie on the ground", () => {
    const flight = plan(worldOf(), [0, 1.45, 0], [1.2, 2, -1.5]);
    assert.ok(flight.touchS > 0.6 && flight.touchS < 0.85, `${flight.touchS} s`);
    assert.equal(flight.surface, "sand");
    assert.ok(Math.abs(placeAt(flight, 9)[1] - 0.006) < 1e-4, "it lies on the ground");
    for (let t = 0; t < 2; t += 0.01) assert.ok(placeAt(flight, t)[1] > 0, `under the ground after ${t} s`);
  });

  test("it rings on a block, bounces higher there than on sand, and lies on its top", () => {
    const world = worldOf({ blockingVolumes: [box([2, 0.5, 0], [3, 1, 3])] });
    const flight = plan(world, [0, 1.45, 0], [2.5, 2, 0]);
    assert.equal(flight.surface, "hard");
    assert.ok(Math.abs(flight.touchY - 1.006) < 1e-4);
    assert.ok(flight.legs[5] > plan(worldOf(), [0, 1.45, 0], [2.5, 2, 0]).legs[5]);
  });

  test("a wall throws it back, and it never goes in", () => {
    const world = worldOf({ blockingVolumes: [box([1.5, 2, 0], [1, 4, 8])] });
    const flight = plan(world, [0.2, 1.45, 0], [2, 2, 0.3]);
    assert.equal(flight.surface, "hard");
    assert.ok(Math.abs(flight.touchX - 1) < 1e-4, "at the face of the wall");
    for (let t = 0; t < 2; t += 0.01) assert.ok(placeAt(flight, t)[0] <= 1 + 1e-4);
    assert.ok(Math.abs(placeAt(flight, 9)[1] - 0.006) < 1e-4);
  });

  test("with the port inside a wall it comes out on the side of the player", () => {
    const world = worldOf({ blockingVolumes: [box([0.7, 2, 0], [1, 4, 8])] });
    const flight = plan(world, [0.3, 1.4, 0], [1.5, 2, 0], [0, 0]);
    assert.ok(flight.x < 0.2 && flight.legs[0] < 0);
    for (let t = 0; t < 2; t += 0.01) assert.ok(placeAt(flight, t)[0] < 0.2);
  });

  test("water takes it", () => {
    const world = createMoveWorld({ walkableSurfaces: [{ ...FLOOR, y: -0.28 }] });
    const flight = plan(world, [0, 1.4, 0], [1, 2, 0]);
    assert.equal(flight.surface, "water");
    assert.ok(flight.sinks && flight.restS === flight.touchS);
  });
});

describe("what a gun leaves behind", () => {
  let heard;
  let leavings;
  const audio = {
    playCasing: (id, link, surface) => heard.push(["case", id, link, surface]),
    playSteam: (id, long) => heard.push(["steam", id, long]),
    stopSteam: () => heard.push(["stop"]),
  };
  const situation = (id, more = {}) => ({
    gun: { id, eject: new THREE.Vector3(0.1, 0.09, 0.02), parts: { things: [] } }, held: new THREE.Object3D(), muzzle: new THREE.Object3D(),
    camera: new THREE.PerspectiveCamera(), feet: new THREE.Vector3(), velocity: new THREE.Vector3(), world: worldOf(),
    reload: null, open: 0, triggerHeld: false, aimed: 0, ...more,
  });
  const upright = (now) => { now.held.position.set(0.1, 1.4, 0); return now; };
  beforeEach(() => {
    heard = [];
    leavings = new GunLeavings();
  });
  afterEach(() => {
    leavings.clear();
    gunSmoke.ring.clear();
  });
  const alive = () => { let n = 0; for (let i = 3; i < casings.ring.array.length; i += casings.ring.stride) if (casings.ring.array[i] > -1e5) n += 1; return n; };

  test("every gun has a case, and it fits what the gun is", () => {
    for (const id of Object.keys(GUN_RULES)) {
      assert.ok(CASES[id].radius > 0.004 && CASES[id].radius < 0.012 && CASES[id].length > 2 * CASES[id].radius, id);
      assert.ok(STEAM_AFTER[id][0] <= GUN_RULES[id].magazine, `${id} can steam`);
    }
  });

  test("it is heard once, when it touches, and not while the game stands", () => {
    const now = upright(situation("forge"));
    leavings.shot("forge", now, 1000);
    for (let ms = 1000; ms < 1600; ms += 16) leavings.step(now, true, audio, ms);
    assert.deepEqual(heard, []);
    leavings.step(now, false, audio, 5000);
    assert.deepEqual(heard, []);
    leavings.step(now, true, audio, 2000);
    leavings.step(now, true, audio, 2016);
    assert.deepEqual(heard, [["case", "forge", false, "sand"]]);
  });

  test("a bolt gun keeps its case until the bolt is back, also through a change of guns", () => {
    const now = upright(situation("pike"));
    leavings.shot("pike", now, 0);
    leavings.step({ ...now, open: 0.5 }, true, audio, 100);
    assert.equal(alive(), 0);
    leavings.putAway();
    leavings.step(upright(situation("wren", { open: 1 })), true, audio, 300);
    assert.equal(alive(), 0);
    leavings.step({ ...now, open: 1 }, true, audio, 900);
    leavings.step({ ...now, open: 1 }, true, audio, 916);
    assert.equal(alive(), 1);
  });

  test("the Grinder throws a link with each case, and the menu clears all of it", () => {
    const now = upright(situation("grinder", { triggerHeld: true }));
    for (let i = 0; i < 5; i += 1) leavings.shot("grinder", now, i * 70);
    assert.equal(alive(), 10);
    leavings.clear();
    assert.equal(alive(), 0);
    leavings.step(now, true, audio, 9000);
    assert.deepEqual(heard, []);
  });

  test("steam comes with smoke after a spray, and a shot ends both", () => {
    const now = upright(situation("forge", { triggerHeld: true }));
    for (let i = 0; i < 8; i += 1) leavings.shot("forge", now, i * 109);
    leavings.step({ ...now, triggerHeld: true }, true, audio, 1000);
    const steam = () => heard.filter(([what]) => what !== "case");
    assert.deepEqual(steam(), []);
    leavings.step({ ...now, triggerHeld: false }, true, audio, 1010);
    assert.deepEqual(steam(), [["steam", "forge", false]]);
    assert.ok(gunSmoke.ring.newest()[3] > 0, "a puff in the same frame");
    leavings.shot("forge", now, 1100);
    assert.deepEqual(steam().at(-1), ["stop"]);
  });

  test("no steam for a gun that was put away, or for a few shots", () => {
    const spray = new Spray();
    for (let i = 0; i < 5; i += 1) spray.shot("forge", true, i * 109);
    assert.equal(spray.ended(false, false, 2000), null);
    for (let i = 0; i < 16; i += 1) spray.shot("forge", true, 3000 + i * 109);
    assert.equal(spray.ended(false, false, 3000 + 15 * 109 + 50), null, "too early");
    assert.equal(spray.ended(false, true, 3000 + 15 * 109 + 130), "long", "a reload ends it at once");
    for (let i = 0; i < 16; i += 1) spray.shot("forge", true, 9000 + i * 109);
    spray.forget();
    assert.equal(spray.ended(false, false, 20000), null);
  });
});
