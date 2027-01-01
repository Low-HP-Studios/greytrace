import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { describe, it } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { RING, RingMotion } = await loadModule("/src/game/menu/pointer/ring.ts");
const { MENU_PICTURES } = await loadModule("/src/game/menu/menu-pictures.ts");

const FREE = { x: 500, y: 300, w: RING.free, h: RING.free };
const run = (motion, seconds, fps, target, locked) => {
  let moves = true;
  for (let at = 0; at < Math.round(seconds * fps); at += 1) moves = motion.step(1 / fps, target, locked);
  return moves;
};

describe("the ring behind the pointer", () => {
  it("starts where the pointer is", () => {
    const motion = new RingMotion();
    assert.equal(motion.step(1 / 60, FREE, false), false);
    assert.deepEqual({ ...motion.box }, FREE);
  });

  it("closes round a button and comes to rest there, so no frame is drawn for nothing", () => {
    const motion = new RingMotion();
    motion.step(1 / 60, FREE, false);
    const button = { x: 800, y: 420, w: 314, h: 76 };
    assert.equal(motion.step(1 / 60, button, true), true);
    assert.equal(run(motion, 0.6, 60, button, true), false);
    assert.deepEqual({ ...motion.box }, button);
  });

  it("is in the same place at every frame rate", () => {
    const after = [60, 144, 240].map((fps) => {
      const motion = new RingMotion();
      motion.step(0, { ...FREE, x: 0 }, false);
      run(motion, 0.1, fps, FREE, false);
      return motion.box.x;
    });
    for (const x of after) assert.ok(Math.abs(x - after[0]) < 6, after.join(" "));
  });

  it("gives way for a moment when he presses", () => {
    const motion = new RingMotion();
    motion.step(1 / 60, FREE, false);
    motion.press();
    motion.step(1 / 60, FREE, false);
    assert.ok(motion.box.w < RING.free - 8);
    assert.equal(run(motion, 0.6, 60, FREE, false), false);
    assert.equal(motion.box.w, RING.free);
  });
});

describe("the pictures behind the menu", () => {
  it("are all there", async () => {
    for (const url of MENU_PICTURES) await access(new URL(`../public${url}`, import.meta.url));
  });
});
