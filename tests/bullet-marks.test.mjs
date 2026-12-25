// Where a bullet mark ends: worked out as the shader does it, for every point of the faces of blocks and ramps.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { bulletMarks, spawnBulletMark } = await loadModule("/src/game/scene/runtime/shot-fx/bullet-marks.ts");
const { buildGreyboxGeometry } = await loadModule("/src/game/scene/greybox-geometry.ts");

const ray = new THREE.Raycaster();
const meshOf = (volumes, ramps) => {
  const mesh = new THREE.Mesh(buildGreyboxGeometry(volumes, ramps), new THREE.MeshBasicMaterial());
  mesh.updateMatrixWorld(true);
  return mesh;
};
const hitAt = (mesh, from, to) => {
  const origin = new THREE.Vector3(...from);
  ray.set(origin, new THREE.Vector3(...to).sub(origin).normalize());
  return ray.intersectObject(mesh)[0] ?? null;
};

/** The points of a mark that the shader draws, in the world. */
function drawn({ point, face, object }) {
  spawnBulletMark("concrete", point, face.normal, face, object, 0);
  const m = bulletMarks.ring.newest();
  const n = new THREE.Vector3(m[4], m[5], m[6]);
  const across = Math.abs(n.y) > 0.9
    ? new THREE.Vector3(1, 0, 0).addScaledVector(n, -n.x).normalize()
    : new THREE.Vector3(0, 1, 0).cross(n).normalize();
  const up = n.clone().cross(across);
  const points = [];
  for (let a = -1; a <= 1; a += 0.05) {
    for (let b = -1; b <= 1; b += 0.05) {
      if (Math.hypot(a, b) > 1) continue;
      const [x, y] = [a * m[13], b * m[13]];
      if (x < m[8] - 1e-6 || x > m[9] + 1e-6 || y < m[10] - 1e-6 || y > m[11] + 1e-6) continue;
      if (m.length > 16 && m[18] - (x * m[16] + y * m[17]) < 0) continue;
      points.push(point.clone().addScaledVector(across, x).addScaledVector(up, y));
    }
  }
  return points;
}
const FULL = 1257;

describe("bullet marks", () => {
  const ramps = {
    "a wedge from the ground": { startY: 0, endY: 1.2 },
    "a wedge the other way": { startY: 1.2, endY: 0 },
    "a ramp from one deck to the next": { startY: 0.5, endY: 1.4 },
    "and down again": { startY: 1.4, endY: 0.5 },
  };
  for (const [name, { startY, endY }] of Object.entries(ramps)) {
    for (const axis of ["x", "z"]) {
      test(`${name}, along ${axis}: no mark stands over the slope, and none is cut inside the side`, () => {
        const mesh = meshOf([], [{ kind: "ramp", axis, minX: -2, maxX: 2, minZ: -2, maxZ: 2, startY, endY }]);
        const top = (along) => startY + ((endY - startY) * (along + 2)) / 4;
        let over = 0;
        let hits = 0;
        for (let along = -1.95; along < 1.96; along += 0.13) {
          for (const side of [-1, 1]) {
            for (const under of [0.01, 0.04, 0.3]) {
              const y = top(along) - under;
              if (y < 0.01) continue;
              const from = axis === "x" ? [along, y, side * 5] : [side * 5, y, along];
              const to = axis === "x" ? [along, y, 0] : [0, y, along];
              const hit = hitAt(mesh, from, to);
              assert.ok(hit);
              hits += 1;
              const points = drawn(hit);
              assert.ok(points.length > 0);
              for (const p of points) over = Math.max(over, p.y - top(axis === "x" ? p.x : p.z));
              // Far from every edge it is whole.
              if (under === 0.3 && y > 0.12 && Math.abs(along) < 1.85) assert.ok(points.length > 0.99 * FULL, `${along}: ${points.length}`);
            }
          }
        }
        assert.ok(hits > 100);
        assert.ok(over < 1e-3, `${(over * 100).toFixed(1)} cm over the slope`);
      });
    }
  }

  test("the faces of a block and the slope itself have only straight edges", () => {
    const block = meshOf([{ center: [0, 1, 0], size: [2, 2, 2], material: "cover" }], []);
    const slope = meshOf([], [{ kind: "ramp", axis: "x", minX: -2, maxX: 2, minZ: -2, maxZ: 2, startY: 0, endY: 1.2 }]);
    for (const [mesh, from, to] of [
      [block, [0.3, 0.8, 5], [0.3, 0.8, 0]], [block, [-0.6, 1.7, 5], [-0.6, 1.7, 0]],
      [block, [5, 0.4, 0.2], [0, 0.4, 0.2]], [block, [0.5, 5, -0.5], [0.5, 0, -0.5]],
      [slope, [0.4, 5, 0.6], [0.4, 0, 0.6]], [slope, [-0.9, 5, -1.1], [-0.9, 0, -1.1]],
    ]) {
      const points = drawn(hitAt(mesh, from, to));
      assert.ok(points.length > 0.99 * FULL, `${from}: ${points.length}`);
      assert.equal(bulletMarks.ring.newest()[18], 1000);
    }
    // At a corner it is cut on both sides.
    for (const p of drawn(hitAt(block, [0.98, 1.98, 5], [0.98, 1.98, 0]))) assert.ok(p.x <= 1 + 1e-6 && p.y <= 2 + 1e-6);
  });
});
