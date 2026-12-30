import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { ShotLedger } = await loadModule("/src/game/career/shot-ledger.ts");
const { hitsToKill } = await loadModule("/src/game/weapons/catalog.ts");

const bullet = (shot, more = {}) => ({
  shot, pellet: 0, weaponId: "forge", firedAtMs: shot * 100, passId: "", passAhead: 0, passUp: 0, ...more,
});
const target = (more = {}) => ({ id: "t1", hp: 100, maxHp: 100, ...more });

describe("shots of bullets", () => {
  let ledger;
  let got;
  beforeEach(() => {
    ledger = new ShotLedger();
    got = [];
    ledger.listen((shot) => got.push({ ...shot }));
  });

  test("a hit, a near miss and a shot at nobody", () => {
    ledger.hit(bullet(1), target(), true, 20, { hpBefore: 100, killed: false });
    ledger.stop(bullet(2, { passAhead: -0.4, passUp: 0.1 }), target({ kind: "bot" }));
    ledger.stop(bullet(3), null);
    assert.deepEqual(got.map(({ hit, head, kind, ahead, up }) => [hit, head, kind, ahead, up]), [
      [true, true, "standing", 0, 0],
      [false, false, "moving", -0.4, 0.1],
      [false, false, null, 0, 0],
    ]);
  });

  test("the nine pellets of the Breach are one shot, told when the last has landed", () => {
    for (let pellet = 0; pellet < 9; pellet += 1) {
      assert.equal(got.length, 0);
      assert.equal(ledger.countOpen(0, 1000), pellet === 0 ? 0 : 1);
      const one = bullet(5, { weaponId: "breach", pellet });
      if (pellet === 0) ledger.stop(one, target({ kind: "drone" }));
      else if (pellet < 5) ledger.hit(one, target(), false, 8, { hpBefore: 100 - pellet, killed: pellet === 4 });
      else ledger.stop(one, null);
    }
    assert.equal(got.length, 1);
    assert.deepEqual([got[0].hit, got[0].kills, got[0].kind, got[0].cleanKills], [true, 1, "standing", 0]);
    assert.equal(ledger.countOpen(0, 1000), 0);
  });

  test("a life that a fist has touched says nothing about a gun, and the fist itself is no shot", () => {
    const shoot = (shot, hpBefore, killed) => ledger.hit(bullet(shot), target({ hp: hpBefore }), false, 50, { hpBefore, killed });
    ledger.hurtByHand("t1");
    assert.equal(got.length, 0);
    shoot(1, 70, false);
    shoot(2, 20, true);
    assert.deepEqual([got[1].kills, got[1].cleanKills], [1, 0], "punched first");
    shoot(3, 100, false);
    ledger.hurtByHand("t1");
    shoot(4, 20, true);
    assert.deepEqual([got[3].kills, got[3].cleanKills], [1, 0], "punched between");
    shoot(5, 100, false);
    shoot(6, 50, true);
    assert.deepEqual([got[5].cleanKills, got[5].cleanHits], [1, 2], "the next life is clean again");
  });

  test("hits to kill: only lives that one gun took from full health", () => {
    const life = (shots) => {
      let hp = 100;
      let shot = got.length + 1;
      for (const [weaponId, damage, distance] of shots) {
        ledger.hit(bullet(shot, { weaponId }), target({ hp }), false, distance, { hpBefore: hp, killed: hp <= damage });
        hp -= damage;
        shot += 1;
      }
      return got.at(-1);
    };
    let last = life([["forge", 25, 30], ["forge", 25, 30], ["forge", 25, 30], ["forge", 25, 30]]);
    assert.deepEqual([last.cleanKills, last.cleanHits, last.cleanBest], [1, 4, hitsToKill("forge", "head", 30)]);
    last = life([["forge", 50, 30], ["viper", 50, 30]]);
    assert.deepEqual([last.kills, last.cleanKills], [1, 0], "two guns");
    last = life([["forge", 100, 60]]);
    assert.deepEqual([last.cleanKills, last.cleanHits], [1, 1]);
    // Started with somebody else's damage already on it.
    ledger.hit(bullet(90), target({ hp: 40 }), false, 30, { hpBefore: 40, killed: true });
    assert.deepEqual([got.at(-1).kills, got.at(-1).cleanKills], [1, 0]);
  });

  test("shots taken out of the air never count, and an entry used again starts empty", () => {
    ledger.fired(bullet(7));
    ledger.fired(bullet(8, { weaponId: "breach" }));
    assert.equal(ledger.countOpen(700, 801), 2);
    assert.equal(ledger.countOpen(700, 800), 1);
    ledger.clear();
    assert.equal(ledger.countOpen(0, 9999), 0);
    ledger.hit(bullet(7 + 64), target(), true, 20, { hpBefore: 100, killed: true });
    ledger.stop(bullet(7 + 128), null);
    assert.deepEqual(got.map(({ shot, hit, kills }) => [shot, hit, kills]), [[71, true, 1], [135, false, 0]]);
  });

  test("a listener can leave", () => {
    const leave = ledger.listen(() => assert.fail("still told"));
    leave();
    ledger.stop(bullet(1), null);
    assert.equal(got.length, 1);
  });
});
