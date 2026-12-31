// The draws, the long looks, the tricks and what the hand plays by itself, whole and on both bodies: nothing jumps, no wrist
// breaks, the hand is where it is sent, and nothing goes through him.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { createClawFencer, FIGHTERS, THREE } from "./claw-fencer.mjs";
import { readKnifePoints } from "./trick-player.mjs";

const { nextLook } = await loadModule("/src/game/melee/knife-state.ts");
const { TRICKS } = await loadModule("/src/game/melee/knife-tricks.ts");
const { TRICK_MOVES } = await loadModule("/src/game/scene/runtime/trick-moves.ts");

const RATE = 240;
const MOTIONS = ["draw", "otherDraw", "shortDraw", ...Object.keys(TRICKS)];
/** The most of each: m/s, and by how much that changes from one frame to the next. */
const MOST = { hand: [6.5, 1.7], elbow: [8.6, 5], left: [6.5, 1.7], tip: [12.5, 5] };
/** The knife comes out of the hand behind his hip, at once. */
const DRAWN = { hand: [6.5, 1.7], elbow: [8.6, 5], left: [6.5, 1.7], tip: [21, 13] };
const line = new THREE.Line3();
const beside = (at, a, b) => line.set(a, b).closestPointToPoint(at, true, new THREE.Vector3()).distanceTo(at);

function bone(he, name) {
  let root = he.skeleton.right.hand;
  while (root.parent) root = root.parent;
  let found;
  root.traverse((one) => { if (one.isBone && one.name.toLowerCase().endsWith(name)) found ??= one; });
  return () => new THREE.Vector3().setFromMatrixPosition(found.matrixWorld).sub(he.body.eye);
}

describe("every motion of the knife on a body", () => {
  for (const id of Object.keys(FIGHTERS)) {
    for (const own of [1, 0]) {
      test(`${id}, ${own ? "his own eyes" : "from outside"}`, async () => {
        const points = await readKnifePoints(101);
        for (const motion of MOTIONS) {
          const he = await createClawFencer(id, own);
          let now = he.draw(RATE);
          const go = (ms, each = () => {}) => {
            for (const from = now; now < from + ms; now += 1000 / RATE) {
              he.step(now, 1 / RATE);
              each(now - from);
            }
          };
          const draws = motion.endsWith("raw");
          if (draws) {
            const gun = (ms) => { he.has = false; go(ms); he.has = true; };
            gun(motion === "shortDraw" ? 600 : 9000);
            if (motion === "draw") {
              go(1500);
              gun(9000);
            }
          } else {
            nextLook.trick = motion;
            he.state.ask();
          }
          const [hips, neck, head] = ["hips", "neck", "head"].map((name) => bone(he, name));
          const takes = TRICK_MOVES[motion].left?.takes;
          let last = null;
          let before = null;
          go(draws ? 1400 : TRICKS[motion].ms + 700, (ms) => {
            const what = `${motion} after ${Math.round(ms)} ms`;
            if (!he.knife.model.root.visible) return;
            const at = { hand: he.joint("hand"), elbow: he.joint("fore"), left: he.joint("hand", "left"), tip: he.tip() };
            const speeds = {};
            for (const [name, [fast, kick]] of Object.entries(draws ? DRAWN : MOST)) {
              if (!last) continue;
              speeds[name] = at[name].clone().sub(last[name]).multiplyScalar(RATE);
              assert.ok(speeds[name].length() < fast, `${what}: ${name} at ${speeds[name].length().toFixed(1)} m/s`);
              if (before?.[name]) assert.ok(speeds[name].distanceTo(before[name]) < kick, `${what}: ${name} is kicked by ${speeds[name].distanceTo(before[name]).toFixed(1)} m/s`);
            }
            last = at;
            before = speeds;
            // (A hand bends by about 75.)
            assert.ok(he.bend() < (own ? 71 : 75), `${what}: the wrist bent by ${he.bend().toFixed(0)} degrees`);
            const { out } = he.hand;
            if (out.free && (!draws || ms > 150)) assert.ok(at.hand.distanceTo(out.wrist) < 0.006, `${what}: the hand is ${at.hand.distanceTo(out.wrist).toFixed(3)} m short`);
            if (own) return;
            const [low, high, face] = [hips(), neck(), head()];
            const crown = face.clone().setY(face.y + 0.12);
            for (const place of [at.hand, at.hand.clone().lerp(at.elbow, 0.5), ...points.map(he.on)]) {
              assert.ok(beside(place, low, high) > 0.18, `${what}: ${beside(place, low, high).toFixed(3)} m from his spine`);
              assert.ok(beside(place, face, crown) > 0.19, `${what}: ${beside(place, face, crown).toFixed(3)} m from the middle of his head`);
            }
            if (takes && ms > takes.from - 80 && ms < takes.back) return;
            for (const place of points.map(he.on)) assert.ok(beside(place, at.left, he.joint("fore", "left")) > 0.06, `${what}: in his left arm`);
          });
        }
      });
    }
  }
});
