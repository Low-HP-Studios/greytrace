import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { loadModule } from "../scripts/load-module.mjs";

const { KeptPlay, useKeptRef } = await loadModule("/src/game/scene/runtime/kept-play.ts");

/** One canvas: a component that is mounted anew each time. */
const mount = (kept, name, start) => {
  let ref;
  const Player = () => {
    ref = useKeptRef(kept, name, start);
    return null;
  };
  renderToString(createElement(Player));
  return ref;
};

describe("KeptPlay", () => {
  test("the next canvas finds the same ref with the value it was left with", () => {
    const kept = new KeptPlay();
    const first = mount(kept, "yaw", 0);
    first.current = 1.2;
    const second = mount(kept, "yaw", 0);
    assert.equal(second, first);
    assert.equal(second.current, 1.2);
    assert.equal(mount(new KeptPlay(), "yaw", 0).current, 0, "another scene starts anew");
  });

  test("what mounts in the middle of play goes on only on the map that is played", () => {
    const kept = new KeptPlay();
    assert.equal(kept.goesOnWith("range"), false, "in the menu nothing goes on");
    kept.playing = "saltern";
    assert.equal(kept.goesOnWith("saltern"), true, "a rebuilt canvas");
    assert.equal(kept.goesOnWith("range"), false, "another map starts anew");
  });

  test("a thing is made once, also when it is null or false", () => {
    const kept = new KeptPlay();
    let made = 0;
    const make = () => {
      made += 1;
      return null;
    };
    assert.equal(kept.get("nothing", make), null);
    assert.equal(kept.get("nothing", make), null);
    assert.equal(made, 1);
  });

  test("memo keeps the world until what it is made of changes", () => {
    const kept = new KeptPlay();
    const blocks = [1];
    const world = kept.memo("world", () => ({}), [blocks, null]);
    assert.equal(kept.memo("world", () => ({}), [blocks, null]), world);
    const other = kept.memo("world", () => ({}), [[1], null]);
    assert.notEqual(other, world);
    assert.equal(kept.memo("world", () => ({}), [blocks]) === other, false);
  });
});
