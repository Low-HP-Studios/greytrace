// The player's head while V moves the camera between his eyes and the place behind his shoulder.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { HeadHide } = await loadModule("/src/game/scene/runtime/fp-body.ts");
/** About how far the camera is behind the eye there. */
const behind = (view) => 2.6 * (1 - view);

test("on the way out the head is whole in the first picture from behind", () => {
  const head = new HeadHide();
  head.step(1, true, 0);
  for (let view = 0.98; view > 0; view -= 0.02) {
    const ownEyes = view > 0.75;
    assert.equal(head.step(view, ownEyes, behind(view)), ownEyes ? 1 : 0, `view ${view}`);
  }
});

test("on the way in it goes before the camera is there, as it always did", () => {
  const head = new HeadHide();
  for (let view = 0; view <= 1; view += 0.02) {
    const hidden = head.step(view, view >= 0.35, behind(view));
    if (view < 0.2) assert.equal(hidden, 0);
    if (view > 0.5) assert.equal(hidden, 1);
  }
});

test("with a wall at his back the camera is still in the head, and the head stays out of the picture", () => {
  const head = new HeadHide();
  head.step(1, true, 0);
  assert.equal(head.step(0.7, false, 0.2), 1);
  assert.equal(head.step(0.7, false, 0.2), 1, "a picture drawn again at the same place is the same");
});
