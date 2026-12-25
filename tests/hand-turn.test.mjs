import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { HandTurn } = await loadModule("/src/game/scene/runtime/hand-turn.ts");

const DEG = Math.PI / 180;
const turned = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG));

/** The biggest turn in one frame of a hand on its way, while the hold it leaves goes from one turn to another. */
function play(from, to, seconds, { hz = 60, plain = false, holds = new HandTurn() } = {}) {
  const hand = new THREE.Quaternion();
  const last = new THREE.Quaternion();
  const steps = Math.round(seconds * hz);
  let most = 0;
  holds.begin();
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    from(t, hand);
    if (plain) hand.slerp(to, t);
    else holds.turn(hand, to, t);
    assert.ok(Math.abs(hand.length() - 1) < 1e-9);
    if (i > 0) most = Math.max(most, hand.angleTo(last) / DEG);
    last.copy(hand);
  }
  assert.ok(last.angleTo(to) < 1e-6, "it ends in the other hold");
  return most;
}

describe("a hand that turns over on its way", () => {
  // The hold on the gun swings by 20 degrees, past the point where the other way round is shorter.
  const swings = (sign) => (t, out) => out.copy(turned(4, 0, sign * (170 + 20 * t)));
  const flat = turned(0, 0, 0);

  test("it keeps to the way round it set off on", () => {
    for (const sign of [1, -1]) {
      assert.ok(play(swings(sign), flat, 0.2, { plain: true }) > 80, "a plain slerp throws it");
      for (const hz of [30, 60, 144]) {
        const most = play(swings(sign), flat, 0.2, { hz });
        assert.ok(most < (200 / 0.2 / hz) * 1.1, `${hz}: ${most} degrees in one frame`);
      }
    }
  });

  test("the same turn written as its negative changes nothing", () => {
    const negative = (t, out) => {
      swings(1)(t, out);
      if (Math.round(t * 12) % 2) out.set(-out.x, -out.y, -out.z, -out.w);
      return out;
    };
    assert.ok(play(negative, flat, 0.2) < 20);
  });

  test("a new way takes the shorter side again, whatever the last one did", () => {
    const holds = new HandTurn();
    play(swings(1), flat, 0.2, { holds });
    const hand = turned(0, 0, 60);
    holds.begin();
    holds.turn(hand, flat, 0.5);
    assert.ok(Math.abs(hand.angleTo(flat) / DEG - 30) < 1e-3);
  });

  test("where the shorter way never changes it is a plain slerp, to the last bit", () => {
    const holds = new HandTurn();
    holds.begin();
    for (let i = 0; i <= 10; i += 1) {
      const hand = turned(10, 5 * i, 90);
      const plain = hand.clone().slerp(flat, i / 10);
      holds.turn(hand, flat, i / 10);
      assert.ok(hand.equals(plain));
    }
  });
});
