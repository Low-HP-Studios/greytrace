import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { getPieces, LINES } = await loadModule("/src/game/menu/store/lines.ts");
const { ownsLine } = await loadModule("/src/game/menu/store/owned.ts");
const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
const { COLLECTION_FINISHES } = await loadModule("/src/game/weapons/finishes/catalog.ts");
const { getMeleeLook } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { askedOfGun, askedOfHands, askToLook, forgetAsked, getAskedGun } = await loadModule("/src/game/menu/customize/ask-to-look.ts");

describe("the store", () => {
  test("it lists what there is, all of it and nothing else", () => {
    assert.deepEqual(LINES.map(({ finish }) => finish), COLLECTION_FINISHES.map(({ id }) => id));
    for (const line of LINES) {
      const pieces = getPieces(line);
      assert.deepEqual(
        pieces.flatMap(({ gun }) => gun ?? []).sort(),
        WEAPON_IDS.filter((gun) => getGunLook(gun, line.finish)).sort(),
        line.name,
      );
      assert.ok(pieces.length > 0 && pieces[0].gun, "the first one hangs in the small locker");
      for (const { gun, melee } of pieces) assert.ok(gun ? getWeapon(gun) : existsSync(`public${getMeleeLook(melee).picture}`));
      assert.equal(ownsLine(line.finish), true, "everybody has it");
    }
  });

  test("what its texts say about Strake is true for every gun", () => {
    const guns = getPieces({ finish: "strake" }).flatMap(({ gun }) => gun ?? []);
    assert.equal(guns.length, 13);
    for (const gun of guns) {
      const look = getGunLook(gun, "strake");
      assert.ok(look.sounds && look.hitSound && look.light, gun);
    }
  });

  test("Customize opens with what he has looked at, once", () => {
    askToLook({ gun: "pike", look: { finish: "strake" } });
    assert.equal(getAskedGun(), "pike");
    assert.deepEqual([askedOfGun("pike"), askedOfGun("forge"), askedOfHands()], [{ finish: "strake" }, null, null]);
    forgetAsked();
    assert.deepEqual([getAskedGun(), askedOfGun("pike")], [null, null]);
    askToLook({ look: { melee: "fantail" } });
    assert.deepEqual([getAskedGun(), askedOfHands()], [null, { melee: "fantail" }]);
    forgetAsked();
  });
});
