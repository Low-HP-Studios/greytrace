// The hair files of scripts/blender/make_hair.py: size, shape, and that no hat lets a hair through.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { FIRST_HAIR, HAIR_HEADS, HAIR_STYLES, HAIRLINE_TURNS } = await loadModule("/src/game/suits/hair-catalog.ts");
const { OUTFITS } = await loadModule("/src/game/suits/catalog.ts");

const CHARACTER = new URL("../public/assets/models/character/", import.meta.url);
const FOLDER = new URL("hair/", CHARACTER);
const STYLES = HAIR_STYLES.flatMap(({ file }) => file ?? []);
const FILES = Object.keys(HAIR_HEADS).flatMap((body) => STYLES.map((style) => ({ body, style, name: `gt_${body}_hair_${style}.glb` })));
const PRESS_STEP = 0.00025;

test("the hair a new player gets with each body is one there is", () => {
  assert.deepEqual(Object.keys(FIRST_HAIR), Object.keys(HAIR_HEADS));
  for (const hair of Object.values(FIRST_HAIR)) assert.ok(HAIR_STYLES.some(({ id }) => id === hair), hair);
});

/** Degrees to each side of straight ahead that stay free of hair from the brows down to the jaw; `layers` comes forward beside the cheeks. */
const FREE = { layers: 30 };

/** Metres from the middle of the head to the farthest point, and from its height down to the lowest one. */
const MOST = {
  crop: { far: 0.131, low: 0.003 },
  swept: { far: 0.132, low: 0.015 },
  curls: { far: 0.131, low: 0.074 },
  bob: { far: 0.145, low: 0.127 },
  layers: { far: 0.155, low: 0.131 },
  knot: { far: 0.155, low: 0.065 },
};

const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** A mesh of a GLB, read without three. */
function readMesh(url, name) {
  const file = readFileSync(url);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = json.accessors[index];
    const view = json.bufferViews[bufferView];
    const Type = TYPES[componentType];
    const size = SIZES[type];
    const stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
    const values = new Float64Array(count * size);
    for (let i = 0; i < count; i++) {
      const at = file.byteOffset + 28 + jsonLength + (view.byteOffset ?? 0) + byteOffset + i * stride;
      values.set(new Type(file.buffer.slice(at, at + size * Type.BYTES_PER_ELEMENT)), i * size);
    }
    return values;
  };
  const node = json.nodes.find((one) => one.mesh !== undefined && one.name === name);
  const { primitives } = json.meshes[node.mesh];
  return { json, node, primitives, read, bytes: file.length };
}

const DEGREES = 180 / Math.PI;
/** Cells of the directions round the head, a few degrees wide; each lists the triangles that may lie in it. */
const CELL = 4;
const ROWS = 180 / CELL;
const COLUMNS = 360 / CELL;
const rowOf = (y) => Math.min(ROWS - 1, Math.floor((Math.asin(Math.max(-1, Math.min(1, y))) * DEGREES + 90) / CELL));
const columnOf = (x, z) => Math.min(COLUMNS - 1, Math.floor((Math.atan2(x, z) * DEGREES + 180) / CELL));

/** How far it is from `middle` to a hat in a direction; Infinity where there is none. */
function createHat(body, outfit, middle) {
  const { primitives, read } = readMesh(new URL(`outfits/gt_${body}_outfit_${outfit}.glb`, CHARACTER), "hat");
  const triangles = [];
  for (const { attributes, indices } of primitives) {
    const position = read(attributes.POSITION);
    const corner = (i) => [0, 1, 2].map((axis) => position[i * 3 + axis] - middle[axis]);
    const index = read(indices);
    for (let i = 0; i < index.length; i += 3) triangles.push([corner(index[i]), corner(index[i + 1]), corner(index[i + 2])].flat());
  }
  const cells = Array.from({ length: ROWS * COLUMNS }, () => []);
  const centers = cells.map((_, i) => {
    const height = ((Math.floor(i / COLUMNS) + 0.5) * CELL - 90) / DEGREES;
    const turn = (((i % COLUMNS) + 0.5) * CELL - 180) / DEGREES;
    return [Math.sin(turn) * Math.cos(height), Math.sin(height), Math.cos(turn) * Math.cos(height)];
  });
  const unit = (v) => v.map((value) => value / Math.hypot(...v));
  for (const triangle of triangles) {
    const corners = [0, 3, 6].map((at) => unit(triangle.slice(at, at + 3)));
    const axis = unit([0, 1, 2].map((k) => corners[0][k] + corners[1][k] + corners[2][k]));
    const wide = Math.max(...corners.map((c) => Math.acos(Math.min(1, c[0] * axis[0] + c[1] * axis[1] + c[2] * axis[2]))));
    const near = Math.cos(wide + (CELL * 0.71) / DEGREES + 0.001);
    centers.forEach((c, i) => {
      if (c[0] * axis[0] + c[1] * axis[1] + c[2] * axis[2] >= near) cells[i].push(triangle);
    });
  }
  return (x, y, z) => {
    let nearest = Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of cells[rowOf(y) * COLUMNS + columnOf(x, z)]) {
      const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
      const [px, py, pz] = [y * vz - z * vy, z * vx - x * vz, x * vy - y * vx];
      const det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-14) continue;
      const u = -(ax * px + ay * py + az * pz) / det;
      if (u < 0 || u > 1) continue;
      const [qx, qy, qz] = [uy * az - uz * ay, uz * ax - ux * az, ux * ay - uy * ax];
      const v = -(x * qx + y * qy + z * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const far = -(vx * qx + vy * qy + vz * qz) / det;
      if (far > 0 && far < nearest) nearest = far;
    }
    return nearest;
  };
}

describe("hair", () => {
  const hats = new Map();
  const hatOf = (body, outfit) => {
    const key = `${body} ${outfit}`;
    if (!hats.has(key)) hats.set(key, createHat(body, outfit, HAIR_HEADS[body].middle));
    return hats.get(key);
  };

  test("the folder holds every style for both bodies, and nothing else", () => {
    assert.deepEqual(readdirSync(FOLDER).sort(), FILES.map(({ name }) => name).sort());
  });

  for (const { body, style, name } of FILES) {
    test(name, () => {
      const { json, node, primitives, read, bytes } = readMesh(new URL(name, FOLDER), "hair");
      const { middle } = HAIR_HEADS[body];
      assert.ok(bytes <= 460 * 1024, `${(bytes / 1024).toFixed(0)} KB`);
      assert.equal(primitives.length, 1);
      const [{ attributes, indices, mode = 4 }] = primitives;
      assert.equal(mode, 4, "triangles");
      assert.deepEqual(Object.keys(attributes), ["POSITION", "NORMAL", "TEXCOORD_0", "COLOR_0", "_FLOW", "_UNDER"]);
      for (const key of ["images", "materials", "skins", "animations"]) assert.equal(json[key], undefined, key);
      assert.ok(json.accessors[indices].count / 3 <= 12000);
      assert.ok(json.accessors[attributes.POSITION].count <= 11000);

      // The painted scalp and the locks go by the same hairline, and every hat there is presses the hair.
      const { extras } = node;
      assert.deepEqual(extras.middle, [...middle]);
      assert.deepEqual(extras.turns, [...HAIRLINE_TURNS]);
      assert.deepEqual(extras.line, [...HAIR_HEADS[body].line]);
      assert.deepEqual([...extras.hats].sort(), OUTFITS.flatMap(({ files }) => files ?? []).sort());

      const position = read(attributes.POSITION);
      const under = read(attributes._UNDER);
      const reach = extras.hats.map((outfit) => hatOf(body, outfit));
      const outside = extras.hats.map(() => 0);
      let far = 0;
      let low = 0;
      for (let i = 0; i < position.length / 3; i++) {
        const [x, y, z] = [0, 1, 2].map((axis) => position[i * 3 + axis] - middle[axis]);
        const away = Math.hypot(x, y, z);
        far = Math.max(far, away);
        low = Math.max(low, -y);
        const turn = Math.abs(Math.atan2(x, z)) * DEGREES;
        const height = Math.asin(y / away) * DEGREES;
        // Straight under the head is the neck: tips that turn in end inside of it.
        assert.ok(turn > (FREE[style] ?? 50) || height > 14 || height < -45, `a lock hangs into the face: ${turn.toFixed(0)} degrees to the side, ${height.toFixed(0)} up`);
        reach.forEach((hat, k) => {
          if (away - under[i * 4 + k] * PRESS_STEP > hat(x / away, y / away, z / away)) outside[k] += 1;
        });
      }
      const most = MOST[style];
      assert.ok(far <= most.far, `${far.toFixed(4)} m from the middle of the head`);
      assert.ok(low <= most.low, `${low.toFixed(4)} m under it`);
      assert.deepEqual(outside, extras.hats.map(() => 0), `points outside the hats ${extras.hats.join(", ")}`);
    });
  }
});
