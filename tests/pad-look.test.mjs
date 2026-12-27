// What a page shows without choosing it: by the controller's focus, by the mouse, and from one to the other.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { hands } = await loadModule("/src/game/input/hands.ts");
const { Choices, Tiles } = await loadModule("/src/game/menu/Choices.tsx");

const OPTIONS = ["shirt", "marshal", "marram"].map((id) => ({ id, name: id }));

/** What React would call on the group and on its options. */
function mount(Row, onLook) {
  const row = Row({ name: "Outfit", kind: "outfit", options: OPTIONS, current: "shirt", onPick: () => undefined, getStyle: () => undefined, onLook });
  const group = row.props.children.find((child) => child?.props?.role === "radiogroup");
  return { group: group.props, option: (id) => group.props.children.find(({ key }) => key === id).props };
}

describe("looks of the menu", () => {
  let looked;
  let clothes;
  let guns;
  beforeEach(() => {
    looked = null;
    const onLook = (option) => { looked = option?.id ?? null; };
    clothes = mount(Tiles, onLook);
    guns = mount(Choices, onLook);
    hands.used("pad");
  });
  afterEach(() => {
    clothes.group.onBlur();
    hands.used("mouse");
  });

  test("the controller shows what it stands on, until it leaves", () => {
    clothes.option("marshal").onFocus();
    assert.equal(looked, "marshal");
    clothes.group.onBlur();
    clothes.option("marram").onFocus();
    assert.equal(looked, "marram");
    clothes.group.onBlur();
    assert.equal(looked, null);
  });

  test("going on with the mouse ends it, and going back to the controller shows it again", () => {
    clothes.option("marshal").onFocus();
    hands.used("mouse");
    assert.equal(looked, null);
    hands.used("pad");
    assert.equal(looked, "marshal");
    // A click somewhere else takes the focus, too.
    hands.used("mouse");
    clothes.group.onBlur();
    hands.used("pad");
    assert.equal(looked, null);
  });

  test("a mouse that is on a tile by then keeps its own look", () => {
    clothes.option("marshal").onFocus();
    guns.option("marram").onPointerEnter();
    hands.used("mouse");
    assert.equal(looked, "marram");
    clothes.group.onBlur();
    assert.equal(looked, "marram");
    guns.group.onPointerLeave();
    assert.equal(looked, null);
  });

  test("with the mouse and the keys the focus shows nothing", () => {
    hands.used("mouse");
    guns.option("marram").onPointerEnter();
    clothes.option("marshal").onFocus();
    assert.equal(looked, "marram");
    clothes.group.onBlur();
    assert.equal(looked, "marram");
  });
});
