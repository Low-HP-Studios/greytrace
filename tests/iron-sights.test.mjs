import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { IRON_SIGHTS } = await loadModule("/src/game/weapons/iron-sights.ts");
const { WEAPON_IDS, getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { cornerDirections, metresPerPixel } = await loadModule("/src/game/scene/runtime/sight-mark.ts");

const asset = (path) => readFile(new URL(`../public/assets/weapons/${path}`, import.meta.url));

/** The empties and the triangles of a gun, in metres in its own frame. */
async function readGun(id) {
  const file = await asset(`gt_wpn_${id}.glb`);
  const jsonLength = file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index];
    const view = gltf.bufferViews[bufferView];
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
    const Values = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[componentType];
    const start = 28 + jsonLength + (view.byteOffset ?? 0) + byteOffset;
    return new Values(new Uint8Array(file.subarray(start, start + count * size * Values.BYTES_PER_ELEMENT)).buffer);
  };
  const empties = {};
  const meshes = {};
  for (const { name, mesh, translation = [0, 0, 0] } of gltf.nodes) {
    if (mesh === undefined) {
      empties[name] = translation;
      continue;
    }
    const [{ attributes, indices }] = gltf.meshes[mesh].primitives;
    const position = Array.from(read(attributes.POSITION), (value, i) => value + translation[i % 3]);
    meshes[name] = { position, index: read(indices) };
  }
  return { empties, meshes };
}

const guns = Object.fromEntries(await Promise.all(WEAPON_IDS.map(async (id) => [id, await readGun(id)])));
const zones = JSON.parse(await asset("finishes/zones.json"));

/** The aimed view: how far the eye is behind the grip, and metres per pixel of a 1080p picture, one metre ahead of it. */
const viewOf = (id) => {
  const { eyeRelief, view } = IRON_SIGHTS[id];
  const { sight_eye_iron: rear } = guns[id].empties;
  return { eye: [0, rear[1], rear[2] - eyeRelief], pixel: metresPerPixel(view?.gunFov ?? getWeapon(id).adsGunFov, 1) };
};

/** Whether the triangle covers the point (x, y) of the plane one metre ahead of the eye. */
function covers(triangle, x, y) {
  let sign = 0;
  for (let i = 0; i < 3; i += 1) {
    const [ax, ay] = triangle[i];
    const [bx, by] = triangle[(i + 1) % 3];
    const side = Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    if (side === 0 || (sign !== 0 && side !== sign)) return false;
    sign = side;
  }
  return true;
}

describe("the iron sights", () => {
  test("every gun has its rear sight and its mark on one line over the middle of the barrel", () => {
    for (const id of WEAPON_IDS) {
      const { sight_eye_iron: rear, sight_mark: mark } = guns[id].empties;
      assert.ok(rear && mark, id);
      assert.deepEqual([rear[0], mark[0]], [0, 0], id);
      assert.ok(Math.abs(rear[1] - mark[1]) < 1e-6, id);
    }
  });

  test("nothing of the gun stands above the point of aim", () => {
    for (const id of WEAPON_IDS) {
      const { eye, pixel } = viewOf(id);
      for (const [name, { position, index }] of Object.entries(guns[id].meshes)) {
        for (let i = 0; i < index.length; i += 3) {
          const corners = [0, 1, 2].map((k) => position.slice(index[i + k] * 3, index[i + k] * 3 + 3));
          if (corners.some((corner) => corner[2] - eye[2] < 0.02)) continue;
          const seen = corners.map(([x, y, z]) => [x / (z - eye[2]) / pixel, (y - eye[1]) / (z - eye[2]) / pixel]);
          if (Math.max(...seen.map(([, y]) => y)) < 0.3) continue;
          // A head at 20 m is 17 pixels wide and 24 high.
          for (let x = -8.5; x <= 8.5; x += 1) {
            for (let y = 0.5; y <= 12.5; y += 1) assert.ok(!covers(seen, x, y), `${id}: ${name} covers ${x}, ${y}`);
          }
        }
      }
    }
  });

  test("the marks are narrow and end at the hit line", () => {
    for (const id of WEAPON_IDS) {
      const corners = IRON_SIGHTS[id].marks.flat();
      assert.ok(Math.max(...corners.map(([x]) => Math.abs(x))) + 1 <= 6.5, id);
      assert.equal(Math.max(...corners.map(([, y]) => y)), 0, id);
    }
  });

  test("the dark line keeps its width round every mark", () => {
    for (const id of WEAPON_IDS) {
      for (const outline of IRON_SIGHTS[id].marks) {
        cornerDirections(outline).forEach(([x, y], i, all) => {
          const [ax, ay] = outline[i];
          const [bx, by] = outline[(i + 1) % outline.length];
          const [nextX, nextY] = all[(i + 1) % all.length];
          const length = Math.hypot(bx - ax, by - ay);
          // Both ends of an edge go out by one, across the edge.
          for (const [dx, dy] of [[x, y], [nextX, nextY]]) {
            assert.ok(Math.abs(((by - ay) * dx - (bx - ax) * dy) / length - 1) < 1e-9, id);
          }
        });
      }
    }
  });

  test("no finish recolours a sight", () => {
    for (const id of WEAPON_IDS) {
      const { eye } = viewOf(id);
      for (const [name, runs] of Object.entries(zones[`gt_wpn_${id}`].meshes)) {
        const { position } = guns[id].meshes[name];
        let vertex = 0;
        for (let i = 0; i < runs.length; i += 2) {
          for (const end = vertex + runs[i + 1]; vertex < end; vertex += 1) {
            const sight = name.startsWith("part_sight") || position[vertex * 3 + 1] > eye[1] - 0.008;
            assert.ok(!sight || runs[i] === 0, `${id}: ${name}`);
          }
        }
        assert.equal(vertex, position.length / 3, `${id}: finish data of ${name} is from another model`);
      }
    }
  });
});
