// The thin streak of a knife that turns fast round the finger: there while it does, gone after it, and none in a slow turn.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { SpinTrail } = await loadModule("/src/game/scene/runtime/spin-trail.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");

const VIEW = new Melee().view;

function createSpinner() {
  const root = new THREE.Group();
  const socket = (x, z) => {
    const one = new THREE.Object3D();
    one.position.set(0, x, z);
    root.add(one);
    return one;
  };
  const model = { root, sockets: { edgeHeel: socket(-0.01, 0.05), edgeEnd: socket(-0.03, 0.15), tip: socket(0, 0.16) } };
  const trail = new SpinTrail();
  const drawn = () => {
    let most = 0;
    trail.root.traverse((one) => { if (one.isMesh) most = Math.max(most, one.geometry.drawRange.count === Infinity ? 0 : one.geometry.drawRange.count); });
    return most;
  };
  let now = 0;
  const turn = (speed, ms, dt = 1000 / 120) => {
    for (const until = now + ms; now < until;) {
      now += dt;
      root.rotation.x += (speed * dt) / 1000;
      root.updateMatrixWorld(true);
      trail.spins = speed;
      trail.step(VIEW, model, true, now);
    }
  };
  return { trail, model, drawn, turn, still: () => trail.step(VIEW, model, true, now) };
}

test("the streak of a fast turn round the finger comes with it and goes with it", () => {
  const he = createSpinner();
  he.turn(5, 300);
  assert.equal(he.drawn(), 0);
  he.turn(34, 300);
  assert.ok(he.drawn() > 0);
  // A frame that stands changes nothing.
  const places = () => he.trail.root.children.flatMap((one) => one.children.flatMap((mesh) => [...(mesh.geometry?.attributes.position.array ?? [])]));
  const was = places();
  he.still();
  assert.deepEqual(places(), was);
  assert.ok(was.every(Number.isFinite));
  he.turn(0, 60);
  assert.equal(he.drawn(), 0);
  he.turn(34, 200);
  he.trail.clear();
  assert.equal(he.drawn(), 0);
  he.trail.dispose();
});
