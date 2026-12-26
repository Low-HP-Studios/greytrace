// The eye in the body's head when he jumps a moment after he walked off an edge.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { createBody } from "./made-body.mjs";

const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");
const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });

const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
/** A deck 2.4 m high that ends at z 0; he goes toward -z. */
const world = createMoveWorld({
  walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }],
  blockingVolumes: [{ center: [0, 1.2, 10], size: [20, 2.4, 20] }],
  bounds: wide,
});

/** One walk off the deck with a jump `late` seconds after the edge, and the head over his feet in every frame. */
function jumpOff({ hz, keys, late, empty, phase }) {
  const driver = new MovementDriver(world);
  const { model } = createBody();
  // As the bones are named in the files of the bodies.
  model.traverse((node) => { node.name = node.name.replace("mixamorig:", ""); });
  const motion = new HumanMotion(new HumanBody(model, null));
  let now = 50_000;
  driver.place(0, 2.4, 1.5, 0, false);
  driver.advance(now, 0);
  now += phase;
  const key = (code) => driver.key(code, true, KEYS, {}, now, now);
  keys.forEach(key);
  const rows = [];
  let left = null;
  let jumped = null;
  while (jumped === null || now - jumped < 250) {
    if (left !== null && jumped === null && now - left >= late * 1000) {
      jumped = now;
      key("Space");
    }
    now += 1000 / hz;
    const view = driver.advance(now, 0);
    if (!view.grounded) left ??= now;
    motion.update({
      velocityRight: view.vx, velocityForward: -view.vz, verticalSpeed: view.vy, grounded: view.grounded, sliding: false,
      crouch: 0, lean: 0, sprint: keys.length > 1 ? 1 : 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 1, pistol: 0, empty,
    }, 1 / hz);
    rows.push({ vy: view.vy, head: motion.body.head.y, grounded: view.grounded });
  }
  assert.ok(rows.some(({ vy }) => vy > 6), "he did jump");
  return rows;
}

describe("a jump just after walking off an edge", () => {
  test("does not throw the eye up over the jump itself", () => {
    for (const hz of [60, 144, 200]) {
      for (const keys of [["KeyW"], ["KeyW", "ShiftLeft"]]) {
        for (const empty of [0, 1]) {
          for (let late = 0; late < 0.14; late += 0.02) {
            const rows = jumpOff({ hz, keys, late, empty, phase: (late * 370) % 8.3 });
            for (let i = 1; i < rows.length; i += 1) {
              if (rows[i].grounded) continue;
              const speed = (rows[i].head - rows[i - 1].head) * hz;
              assert.ok(Math.abs(speed) < 1, `${hz}, ${keys}, empty ${empty}, ${late.toFixed(2)} s late: ${(speed * 100 / hz).toFixed(1)} cm in one frame`);
            }
          }
        }
      }
    }
  });
});
