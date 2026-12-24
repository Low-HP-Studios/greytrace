import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { ReloadChoreographer } = await loadModule("/src/game/weapons/reload-choreography.ts");

const FRAME_MS = 1000 / 60;
const POSE = ["roll", "pitch", "yaw", "right", "up", "back"];

function reload(serial, progress, more = {}) {
  return { kind: "empty", weaponId: "arc", roundsToLoad: 5, open: false, wholeMs: 1500, serial, progress, skip: null, ...more };
}

const copy = (frame) => ({ ...frame, view: { ...frame.view }, body: { ...frame.body } });
const cuesOf = (frame) => frame.cues.map(({ cue }) => cue);

/** Largest change of the gun's reload pose between two frames. */
function poseStep(a, b) {
  return Math.max(
    Math.abs(a.weight - b.weight),
    ...["view", "body"].flatMap((pose) => POSE.map((key) => Math.abs(a[pose][key] - b[pose][key]))),
  );
}

test("a reload cut short eases out and plays no more cues", () => {
  const choreographer = new ReloadChoreographer();
  choreographer.update(reload(1, 0.5), 0, 0);
  let last = copy(choreographer.frame);
  let now = FRAME_MS;
  while (choreographer.update(null, 0, now).active) {
    now += FRAME_MS;
    assert.ok(poseStep(choreographer.frame, last) < 0.16);
    assert.equal(choreographer.frame.cues.length, 0);
    last = copy(choreographer.frame);
  }
  assert.ok(last.weight < 0.05);
  assert.ok(now < 200 + FRAME_MS);
});

test("a new reload waits until the one cut short is let go, then ends on time with every cue", () => {
  for (const weaponId of ["arc", "wren", "kestrel", "breach", "anvil", "grinder"]) {
    const reloadMs = 1500;
    const choreographer = new ReloadChoreographer();
    choreographer.update(reload(1, 0.5, { weaponId }), 0, 0);
    let last = copy(choreographer.frame);
    choreographer.update(null, 0, FRAME_MS);
    const start = FRAME_MS * 3;
    const cues = [];
    for (let now = start; now < start + reloadMs; now += FRAME_MS) {
      choreographer.update(reload(2, (now - start) / reloadMs, { weaponId }), 0, now);
      assert.ok(poseStep(choreographer.frame, last) < 0.3, `${weaponId}: no jump`);
      assert.ok(now < start + 200 || choreographer.frame.progress >= last.progress, `${weaponId}: never backwards`);
      cues.push(...cuesOf(choreographer.frame));
      last = copy(choreographer.frame);
    }
    assert.ok(last.progress > 0.98, `${weaponId}: on time`);
    choreographer.update(null, 2, start + reloadMs);
    cues.push(...cuesOf(choreographer.frame));

    const whole = new ReloadChoreographer();
    const expected = [];
    for (let progress = 0; progress <= 1; progress += 0.01) {
      expected.push(...cuesOf(whole.update(reload(1, progress, { weaponId }), 0, progress * reloadMs)));
    }
    assert.deepEqual(cues, expected, weaponId);
  }
});
