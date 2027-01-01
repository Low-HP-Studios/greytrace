import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const look = await loadModule("/src/game/menu/customize/looking-at.ts");
const { addBack, stepBack } = await loadModule("/src/game/menu/back.ts");
const { MENU_TABS, tabOf } = await loadModule("/src/game/menu/menu-tabs.ts");
const { DEFAULT_SUIT } = await loadModule("/src/game/suits/catalog.ts");

const LOADOUT = { primary: "arc", sidearm: "wren", finishes: { arc: "regatta" }, sights: { arc: "dot" } };
const BODY = { ...DEFAULT_SUIT, characterId: "m-base" };

describe("looking at something is not wearing it", () => {
  it("holds only what differs, and nothing once he looks at what he wears", () => {
    const worn = look.getGunWear(LOADOUT, "arc");
    assert.deepEqual(worn, { finish: "regatta", sight: "dot" });
    const held = { of: "arc", look: { finish: "strake", sight: "dot" } };
    assert.deepEqual(look.readHeld(held, "arc", worn), { finish: "strake" });
    assert.equal(look.isLooking(look.readHeld({ of: "arc", look: { finish: "regatta" } }, "arc", worn)), false);
    assert.deepEqual(LOADOUT.finishes, { arc: "regatta" }, "the saved loadout is not touched");
  });

  it("is gone with another gun", () => {
    const held = { of: "arc", look: { finish: "strake" } };
    assert.deepEqual(look.readHeld(held, "forge", look.getGunWear(LOADOUT, "forge")), {});
    assert.deepEqual(look.readHeld(null, "arc", look.getGunWear(LOADOUT, "arc")), {});
  });

  it("ends by itself when another tab puts on what he looks at", () => {
    const held = { of: "arc", look: { finish: "strake" } };
    const now = look.getGunWear({ ...LOADOUT, finishes: { arc: "strake" } }, "arc");
    assert.equal(look.isLooking(look.readHeld(held, "arc", now)), false);
  });

  it("changes how one gun looks and never which guns he carries", () => {
    const { loadout } = look.wearOnGun(LOADOUT, "forge", { finish: "strake", sight: "irons" });
    assert.equal(loadout.primary, "arc");
    assert.equal(loadout.sidearm, "wren");
    assert.deepEqual(loadout.finishes, { arc: "regatta", forge: "strake" });
    assert.equal(loadout.sights.forge, "irons");
  });

  it("keeps the saved format: what a gun has from the factory has no entry", () => {
    const { loadout } = look.wearOnGun(LOADOUT, "arc", { finish: "factory" });
    assert.deepEqual(loadout.finishes, {});
    assert.deepEqual(loadout.sights, { arc: "dot" });
    const hands = look.wearInHand({ ...LOADOUT, melee: "fantail" }, { melee: "fists" });
    assert.equal("melee" in hands.loadout, false);
    assert.equal(look.wearInHand(LOADOUT, { melee: "fantail" }).loadout.melee, "fantail");
  });

  it("hands over only what he changed on his body", () => {
    assert.deepEqual(look.wearOnBody({ outfit: "squall" }), { suit: { outfit: "squall" } });
    assert.deepEqual(look.wearOnBody({ characterId: "f-base" }), { characterId: "f-base" });
    assert.deepEqual(look.wearOnBody({}), {});
  });

  it("shows the hair a body brings as long as he has picked none", () => {
    const brings = (id) => (id.startsWith("f-") ? "layers" : "crop");
    assert.equal(look.showBody(BODY, { characterId: "f-base" }, brings).hair, "layers");
    assert.equal(look.showBody(BODY, { characterId: "f-base", hair: "buzz" }, brings).hair, "buzz");
    assert.equal(look.showBody(BODY, { characterId: "f-base" }, () => null).hair, BODY.hair);
    assert.equal(look.showBody(BODY, { outfit: "watch" }, brings).hair, BODY.hair);
  });
});

describe("a step back in the menu", () => {
  it("undoes the newest first and then leaves the page", () => {
    const done = [];
    const endPage = addBack(() => done.push("page"));
    const endLook = addBack(() => done.push("look"));
    assert.equal(stepBack(), true);
    endLook();
    assert.equal(stepBack(), true);
    endPage();
    assert.equal(stepBack(), false);
    assert.deepEqual(done, ["look", "page"]);
  });
});

describe("the pages of the menu", () => {
  it("has the five of them, Play first", () => {
    assert.deepEqual(MENU_TABS.map(({ label }) => label), ["Play", "Challenges", "Customize", "Store", "Career"]);
    assert.ok(MENU_TABS.every(({ id }) => tabOf(id) === id));
    assert.equal(tabOf("movement"), "play", "its page is opened by a card on Play");
    assert.equal(MENU_TABS[0].id, "play");
  });
});
