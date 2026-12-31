import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { standTarget } from "./flinch-body.mjs";

const { raycastTarget } = await loadModule("/src/game/target-logic.ts");

/** How the targets stand and move, as arguments of `standTarget`. */
export const SIZE_POSES = {
  stands: ["dummy", {}],
  aims: ["bot", {}],
  runs: ["bot", { vx: 4 }],
  crouches: ["bot", { crouch: true }],
};

/** How large a body is to hit, in cm2 by zone: the mean of what level shots from `sides` sides meet, one every `cell` metres. */
export async function measureSize(who, pose, { sides = 24, cell = 0.008 } = {}) {
  const [kind, options] = SIZE_POSES[pose];
  const one = await standTarget(kind, who, { yaw: 0, ...options });
  for (let i = 0; i < 45; i += 1) one.frame(16);
  const hit = { id: "", zone: "body", part: null, point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0 };
  const size = { head: 0, body: 0, leg: 0 };
  const middle = new THREE.Vector3(0, 0.82, 0).add(one.root.position);
  const [across, high] = [Math.round(0.75 / cell), Math.round(0.95 / cell)];
  const ray = new THREE.Ray();
  for (let side = 0; side < sides; side += 1) {
    const angle = (side / sides) * 2 * Math.PI;
    const [x, z] = [Math.sin(angle), Math.cos(angle)];
    ray.direction.set(-x, 0, -z);
    for (let row = -high; row < high; row += 1) {
      for (let column = -across; column < across; column += 1) {
        const right = (column + 0.5) * cell;
        ray.origin.set(middle.x + x * 3 + z * right, middle.y + (row + 0.5) * cell, middle.z + z * 3 - x * right);
        if (raycastTarget(one.handle, ray, 20, hit)) size[hit.zone] += 1;
      }
    }
  }
  for (const zone of Object.keys(size)) size[zone] *= (cell * cell * 1e4) / sides;
  return size;
}
