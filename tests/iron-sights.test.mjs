import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { IRON_SIGHTS } = await loadModule("/src/game/weapons/iron-sights.ts");
const { WEAPON_IDS, getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { getOpticPlace } = await loadModule("/src/game/weapons/optic-places.ts");
const { opticUrl } = await loadModule("/src/game/weapons/optics.ts");
const { getOpticsOf, getSightView, isScope } = await loadModule("/src/game/weapons/sight-choice.ts");
const { cornerDirections, metresPerPixel } = await loadModule("/src/game/scene/runtime/sight-mark.ts");

const asset = (path) => readFile(new URL(`../public/assets/weapons/${path}`, import.meta.url));

/** The empties and the triangles of a gun, in metres in its own frame. */
async function readModel(path) {
  const file = await asset(path);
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
  const parents = new Map(gltf.nodes.flatMap(({ children = [] }, parent) => children.map((child) => [child, parent])));
  /** With the parents' places: the sights of the Wren and the Hornet are on their slide. Nothing is turned. */
  const placeOf = (index) => {
    const { translation = [0, 0, 0] } = gltf.nodes[index];
    const parent = parents.has(index) ? placeOf(parents.get(index)) : [0, 0, 0];
    return translation.map((value, i) => value + parent[i]);
  };
  for (const [index, { name, mesh }] of gltf.nodes.entries()) {
    const translation = placeOf(index);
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

const guns = Object.fromEntries(await Promise.all(WEAPON_IDS.map(async (id) => [id, await readModel(`gt_wpn_${id}.glb`)])));
/** The dot and the ring, which every gun can wear. */
const windows = Object.fromEntries(await Promise.all(["dot", "holo"].map(async (id) => [id, await readModel(opticUrl(id).split("/weapons/")[1])])));
/** What is there only with an optic, and what only without one. */
const MOUNT = "part_optic_mount";
const isIron = (name) => name.startsWith("part_sight");
const zones = JSON.parse(await asset("finishes/zones.json"));

/** The aimed view: how far the eye is behind the grip, and metres per pixel of a 1080p picture, one metre ahead of it. */
const viewOf = (id) => {
  const { eyeRelief, view } = IRON_SIGHTS[id];
  const { sight_eye_iron: rear } = guns[id].empties;
  return { eye: [0, rear[1], rear[2] - eyeRelief], pixel: metresPerPixel((view ?? getWeapon(id)).adsGunFov, 1) };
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

/** The first triangle seen from `eye` in the given part of the picture (pixels of a picture 1080 high), or null. */
function findInView(meshes, eye, pixel, [left, right], [low, high]) {
  for (const [name, { position, index }] of Object.entries(meshes)) {
    for (let i = 0; i < index.length; i += 3) {
      const corners = [0, 1, 2].map((k) => position.slice(index[i + k] * 3, index[i + k] * 3 + 3));
      if (corners.some((corner) => corner[2] - eye[2] < 0.02)) continue;
      const seen = corners.map(([x, y, z]) => [x / (z - eye[2]) / pixel, (y - eye[1]) / (z - eye[2]) / pixel]);
      if (Math.max(...seen.map(([, y]) => y)) < low - 0.2) continue;
      for (let x = left; x <= right; x += 1) {
        for (let y = low; y <= high; y += 1) if (covers(seen, x, y)) return `${name} covers ${x}, ${y}`;
      }
    }
  }
  return null;
}
const without = (meshes, leftOut) => Object.fromEntries(Object.entries(meshes).filter(([name]) => !leftOut(name)));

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
      // A head at 20 m is 17 pixels wide and 24 high.
      const found = findInView(without(guns[id].meshes, (name) => name === MOUNT), eye, pixel, [-8.5, 8.5], [0.5, 12.5]);
      assert.equal(found, null, id);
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

describe("the dot and the ring", () => {
  /** The eye behind an optic, as buildGunRig places it. */
  const eyeBehind = (id, optic) => {
    const { socket_optic: socket } = guns[id].empties;
    const { sight_eye: eye } = windows[optic].empties;
    const place = getOpticPlace(id, optic);
    const back = place?.eyeAsWithIrons ? viewOf(id).eye[2] : socket[2] + (place?.forward ?? 0) + eye[2];
    return [0, socket[1] + eye[1], back];
  };

  test("nothing of the gun and nothing of the sight stands in their window", () => {
    for (const id of WEAPON_IDS) {
      for (const optic of ["dot", "holo"]) {
        assert.ok(getOpticsOf(id).includes(optic), id);
        const eye = eyeBehind(id, optic);
        const pixel = metresPerPixel(getSightView(getWeapon(id), optic).adsGunFov, 1);
        const at = (guns[id].empties.socket_optic[2] + (getOpticPlace(id, optic)?.forward ?? 0));
        const sight = Object.fromEntries(Object.entries(without(windows[optic].meshes, (name) => name === "sight_glass"))
          .map(([name, { position, index }]) => [name, {
            index, position: position.map((value, i) => value + [0, guns[id].empties.socket_optic[1], at][i % 3]),
          }]));
        assert.equal(findInView(sight, eye, pixel, [-30, 30], [-28, 28]), null, `${id}: ${optic}`);
        // The glass cuts the gun out of the picture anyway (sight-glass.ts); here it does not even need to.
        assert.equal(findInView(without(guns[id].meshes, isIron), eye, pixel, [-30, 30], [-18, 28]), null, `${id}: ${optic}`);
      }
    }
  });

  test("the slide of a pistol runs back under their mount and touches nothing", () => {
    for (const id of ["wren", "hornet"]) {
      const { [MOUNT]: mount, part_bolt: slide } = guns[id].meshes;
      const middle = (points) => points.filter((_, i) => i % 3 === 1);
      // Over the slide's flat top the plate, beside its flank the leg.
      const above = mount.position.filter((_, i, all) => Math.abs(all[i - (i % 3)]) < 0.0095);
      assert.ok(Math.min(...middle(above)) > Math.max(...middle(slide.position)), id);
      const flank = (points, from, to) => points.filter((_, i, all) => i % 3 === 0 && all[i + 1] > from && all[i + 1] < to);
      const right = flank(mount.position, 0.062, 0.079).filter((x) => x < 0);
      assert.ok(Math.max(...right) < Math.min(...flank(slide.position, 0.06, 0.081)), id);
    }
  });

  test("a gun without a scope keeps its magnification with every sight", () => {
    for (const id of WEAPON_IDS) {
      const irons = getSightView(getWeapon(id), "irons");
      for (const optic of getOpticsOf(id)) {
        if (!isScope(optic)) assert.deepEqual(getSightView(getWeapon(id), optic).adsZoom, irons.adsZoom, `${id}: ${optic}`);
      }
    }
  });
});
