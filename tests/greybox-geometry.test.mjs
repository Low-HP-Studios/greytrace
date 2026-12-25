// The drawn blocks and ramps: closed from every side, with their faces to the outside.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { buildGreyboxGeometry, GREYBOX_SURFACE } = await loadModule("/src/game/scene/greybox-geometry.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");
const { LAB_SURFACES } = await loadModule("/src/game/scene/lab/lab-layout.ts");

/** The triangles of one piece: corners and the way each looks (from its winding, and as written). */
function trianglesOf(geometry) {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  return Array.from({ length: position.count / 3 }, (_, i) => {
    const corners = [0, 1, 2].map((at) => new THREE.Vector3().fromBufferAttribute(position, i * 3 + at));
    const [a, b, c] = corners;
    const way = b.clone().sub(a).cross(c.clone().sub(a));
    return { corners, way, normal: new THREE.Vector3().fromBufferAttribute(normal, i * 3) };
  });
}

/** Every piece is convex: from its middle, each face looks away. `open`: the area of a side that is left out (the bottom). */
function assertOutward(geometry, volume, open, what) {
  const triangles = trianglesOf(geometry);
  const middle = new THREE.Vector3();
  for (const { corners } of triangles) for (const corner of corners) middle.addScaledVector(corner, 1 / (triangles.length * 3));
  const sum = new THREE.Vector3();
  let filled = 0;
  for (const { corners, way, normal } of triangles) {
    assert.ok(way.length() > 1e-6, `${what}: a triangle without an area`);
    assert.ok(way.dot(corners[0].clone().sub(middle)) > 0, `${what}: a face looks inward`);
    assert.ok(normal.distanceTo(way.clone().normalize()) < 1e-6, `${what}: a normal is not the one of its face`);
    sum.addScaledVector(way, 0.5);
    filled += corners[0].dot(way) / 6;
  }
  // Nothing missing: the ways of a closed body add up to nothing, and it holds what it should.
  assert.ok(sum.distanceTo(new THREE.Vector3(0, open, 0)) < 1e-3, `${what}: open at ${sum.toArray()}`);
  assert.ok(Math.abs(filled - volume) < 1e-2 * Math.max(1, volume), `${what}: holds ${filled} of ${volume} m³`);
}

const ramp = (startY, endY, axis, more = {}) =>
  ({ kind: "ramp", minX: 2, maxX: 5, minZ: -3, maxZ: 4, startY, endY, axis, ...more });

describe("what the map is built of", () => {
  test("a block, also a turned one, looks outward on all six sides", () => {
    const [w, h, d] = [2, 3, 0.5];
    const volume = { center: [4, h / 2, -7], size: [w, h, d], material: "cover" };
    assertOutward(buildGreyboxGeometry([volume], []), w * h * d, 0, "block");
    for (const yaw of [0.4, 2, -1]) {
      const prop = { center: [4, h / 2, -7], size: [w, h, d], color: "#fff", yaw };
      assertOutward(buildGreyboxGeometry([], [], [prop]), w * h * d, 0, `turned by ${yaw}`);
    }
  });

  test("a ramp looks outward up, down, along both axes, and with a foot above the floor", () => {
    for (const axis of ["x", "z"]) {
      for (const [startY, endY] of [[0, 2], [2, 0], [0.5, 2], [2, 0.5], [1, 1]]) {
        for (const look of ["wall", "cover"]) {
          const geometry = buildGreyboxGeometry([], [ramp(startY, endY, axis, { look })]);
          // The bottom lies on the sand and is not drawn.
          assertOutward(geometry, (3 * 7 * (startY + endY)) / 2, 3 * 7, `${look} ramp ${startY} to ${endY} along ${axis}`);
        }
      }
    }
  });

  test("every block and ramp of the maps looks outward, and a ramp is made of what its block is", () => {
    const maps = [PRACTICE_MAPS.range, PRACTICE_MAPS.lab, PRACTICE_MAPS.saltern];
    const blockingVolumes = maps.flatMap((map) => map.blockingVolumes);
    const walkableSurfaces = maps.flatMap((map) => map.walkableSurfaces);
    for (const volume of blockingVolumes) {
      const { size, center } = volume.shown ?? volume;
      // Without the cap of a high wall, which is a second box.
      const plain = { center, size, material: "cover" };
      assertOutward(buildGreyboxGeometry([plain], []), size[0] * size[1] * size[2], 0, `block at ${center}`);
    }
    // The others are the shelf of the beach, drawn by its terrain.
    const raised = walkableSurfaces.filter((surface) => surface.kind === "ramp" && Math.max(surface.startY, surface.endY) > 0);
    assert.equal(raised.length, LAB_SURFACES.length);
    for (const surface of raised) {
      const { minX, maxX, minZ, maxZ, startY, endY, axis } = surface;
      const area = (maxX - minX) * (maxZ - minZ);
      const geometry = buildGreyboxGeometry([], [surface]);
      assertOutward(geometry, (area * (startY + endY)) / 2, area, `ramp at ${minX}, ${minZ}`);
      const top = Math.max(startY, endY);
      const atTop = axis === "z"
        ? [(minX + maxX) / 2, startY > endY ? minZ - 0.1 : maxZ + 0.1]
        : [startY > endY ? minX - 0.1 : maxX + 0.1, (minZ + maxZ) / 2];
      const block = blockingVolumes.find(({ center, size }) =>
        Math.abs(center[0] - atTop[0]) < size[0] / 2 && Math.abs(center[2] - atTop[1]) < size[2] / 2 &&
        Math.abs(center[1] + size[1] / 2 - top) < 1e-6);
      assert.ok(block, `ramp at ${minX}, ${minZ} leads up to a block`);
      assert.equal(surface.look ?? "wall", block.material ?? "cover");
    }
  });

  test("the edge data of a painted ramp side say how far the slope and the floor are", () => {
    const geometry = buildGreyboxGeometry([], [ramp(0.4, 2, "z", { look: "cover" })]);
    const face = geometry.getAttribute("face");
    const surface = geometry.getAttribute("surface");
    const heightAt = (z) => 0.4 + ((z + 3) / 7) * 1.6;
    trianglesOf(geometry).forEach(({ corners, normal }, i) => {
      if (Math.abs(normal.x) < 0.9) return;
      for (let at = 0; at < 3; at += 1) {
        const index = i * 3 + at;
        assert.equal(surface.getX(index), GREYBOX_SURFACE.painted);
        const toEdge = face.getW(index) - Math.abs(face.getY(index));
        const { y, z } = corners[at];
        assert.ok(Math.abs(toEdge - Math.min(y, heightAt(z) - y)) < 1e-6);
      }
      // And in the middle, as the graphics card mixes them.
      const mix = (get) => (get.call(face, i * 3) + get.call(face, i * 3 + 1) + get.call(face, i * 3 + 2)) / 3;
      const middle = corners[0].clone().add(corners[1]).add(corners[2]).divideScalar(3);
      const toEdge = mix(face.getW) - Math.abs(mix(face.getY));
      assert.ok(Math.abs(toEdge - Math.min(middle.y, heightAt(middle.z) - middle.y)) < 1e-6);
    });
  });
});
