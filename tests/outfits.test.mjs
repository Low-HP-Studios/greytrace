import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const catalog = await loadModule("/src/game/suits/catalog.ts");

const CHARACTER = new URL("../public/assets/models/character/", import.meta.url);
const FOLDER = new URL("outfits/", CHARACTER);
/** The outfits with a shape of their own, by the name of their files. */
const OUTFITS = catalog.OUTFITS.filter(({ files }) => files);
const BODIES = { m: "base/gt_m_body_noedge.glb", f: "base/gt_f_body_swat.glb" };
const KB = 1024;
/** Metres above the elbow within which no sleeve may reach. */
const SLEEVE_ENDS = 0.02;
/** A neck cloth and a hood lie on the shoulders, so they also follow what is under them. */
const REACHES_SHOULDERS = { marram: 0.072, squall: 0.064 };
/**
 * Metres from the dressed body the game has. The outfits are laid round the form under its clothes, where the script
 * itself keeps the limits; here the T-shirt and the shorts are in between, so a little more is allowed. The ear
 * defenders stand off the head, and between the legs the loose shorts hang lower than any trousers.
 */
const mostOff = (mesh, outfit, height, hips) => {
  if (mesh === "hat") return REACHES_SHOULDERS[outfit] ?? (outfit === "marshal" ? 0.075 : 0.032);
  return height < hips - 0.05 ? 0.1 : 0.07;
};
/** Zones the suit shader knows, see scripts/blender/README.md. */
const LAST_ZONE = 7;

const TYPES = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

const plain = (name) => name.replace(/^mixamorig[:_]?/i, "");

/** The parts of a GLB these checks need, read without three. */
function readGlb(url) {
  const file = readFileSync(url);
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
  const start = 28 + jsonLength;
  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type, normalized } = json.accessors[index];
    const view = json.bufferViews[bufferView];
    const Type = TYPES[componentType];
    const size = SIZES[type];
    const stride = view.byteStride ?? size * Type.BYTES_PER_ELEMENT;
    const values = new Float64Array(count * size);
    for (let i = 0; i < count; i++) {
      const at = file.byteOffset + start + (view.byteOffset ?? 0) + byteOffset + i * stride;
      const bytes = file.buffer.slice(at, at + size * Type.BYTES_PER_ELEMENT);
      values.set(new Type(bytes), i * size);
    }
    const most = normalized ? (Type === Uint8Array ? 255 : 65535) : 1;
    return { values: most === 1 ? values : values.map((value) => value / most), size, count };
  };
  const bones = new Set((json.skins ?? []).flatMap(({ joints }) => joints.map((joint) => json.nodes[joint].name)));
  const meshes = json.nodes.filter(({ mesh, skin }) => mesh !== undefined && skin !== undefined).map((node) => {
    const names = json.skins[node.skin].joints.map((joint) => json.nodes[joint].name);
    // A bone stands where its inverse bind matrix comes to zero; these bones only turn and move.
    const inverse = read(json.skins[node.skin].inverseBindMatrices).values;
    const joint = (name) => {
      const m = inverse.subarray(names.findIndex((bone) => plain(bone) === name) * 16);
      return [0, 1, 2].map((axis) => -(m[axis * 4] * m[12] + m[axis * 4 + 1] * m[13] + m[axis * 4 + 2] * m[14]));
    };
    return {
      name: node.name,
      joint,
      parts: json.meshes[node.mesh].primitives.map(({ attributes, indices }) => {
        const joints = read(attributes.JOINTS_0);
        const weights = read(attributes.WEIGHTS_0);
        return {
          position: read(attributes.POSITION),
          color: attributes.COLOR_0 === undefined ? null : read(attributes.COLOR_0),
          triangles: json.accessors[indices].count / 3,
          /** What point `i` hangs on: bone name and share. */
          hold: (i) => [0, 1, 2, 3]
            .map((j) => [names[joints.values[i * 4 + j]], weights.values[i * 4 + j]])
            .filter(([, weight]) => weight > 0),
        };
      }),
    };
  });
  return { bones, meshes, bytes: file.length, images: json.images?.length ?? 0, animations: json.animations?.length ?? 0 };
}

const share = (hold, pattern) => hold.reduce((sum, [bone, weight]) => sum + (pattern.test(plain(bone)) ? weight : 0), 0);

/** Distance to the nearest of a cloud of points, found through a grid of 3 cm cells. */
function nearestIn(points) {
  const cell = 0.03;
  const key = (x, y, z) => `${x},${y},${z}`;
  const cells = new Map();
  for (let i = 0; i < points.length; i += 3) {
    const at = key(...[0, 1, 2].map((axis) => Math.floor(points[i + axis] / cell)));
    if (!cells.has(at)) cells.set(at, []);
    cells.get(at).push(i);
  }
  return (x, y, z) => {
    const [cx, cy, cz] = [x, y, z].map((value) => Math.floor(value / cell));
    let best = Infinity;
    for (let reach = 0; reach < 6 && best > (reach - 1) * cell; reach++) {
      for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) for (let k = -reach; k <= reach; k++) {
        if (Math.max(Math.abs(i), Math.abs(j), Math.abs(k)) !== reach) continue;
        for (const at of cells.get(key(cx + i, cy + j, cz + k)) ?? []) {
          best = Math.min(best, Math.hypot(points[at] - x, points[at + 1] - y, points[at + 2] - z));
        }
      }
    }
    return best;
  };
}

describe("the files of the outfits", () => {
  const bodies = Object.fromEntries(Object.entries(BODIES).map(([which, file]) => {
    const glb = readGlb(new URL(file, CHARACTER));
    const points = glb.meshes.flatMap(({ parts }) => parts.flatMap(({ position }) => [...position.values]));
    return [which, { bones: new Set([...glb.bones].map(plain)), nearest: nearestIn(points) }];
  }));

  test("the folder holds two bodies and one picture for each outfit, and nothing else", () => {
    const expected = OUTFITS.flatMap(({ files: name }) => [...Object.keys(BODIES).map((body) => `gt_${body}_outfit_${name}.glb`), `${name}.webp`]);
    assert.deepEqual(readdirSync(FOLDER).sort(), expected.sort());
    for (const { files: name } of OUTFITS) {
      const size = readFileSync(new URL(`${name}.webp`, FOLDER)).length;
      assert.ok(size <= 80 * KB, `${name}.webp is ${Math.round(size / KB)} KB`);
    }
  });

  for (const { files: name, coversTo } of OUTFITS) for (const which of Object.keys(BODIES)) {
    test(`${name} on body ${which}`, () => {
      const file = `gt_${which}_outfit_${name}.glb`;
      const glb = readGlb(new URL(file, FOLDER));
      assert.ok(glb.bytes <= 700 * KB, `${Math.round(glb.bytes / KB)} KB`);
      assert.equal(glb.images + glb.animations, 0, "only shapes: the picture is a file of its own");
      assert.deepEqual(glb.meshes.map((mesh) => mesh.name).sort(), ["clothes", "hat"]);
      for (const bone of glb.bones) assert.ok(bodies[which].bones.has(plain(bone)), `the body has no ${bone}`);
      const triangles = glb.meshes.flatMap(({ parts }) => parts).reduce((sum, part) => sum + part.triangles, 0);
      assert.ok(triangles <= 12000, `${triangles} triangles`);

      const [shoulder, elbow] = ["LeftArm", "LeftForeArm"].map(glb.meshes[0].joint);
      const [, hips] = glb.meshes[0].joint("Hips");
      const upperArm = elbow.map((value, axis) => value - shoulder[axis]);
      const armLength = Math.hypot(...upperArm);
      /** Metres from the shoulder along the arm, for both arms. */
      const alongArm = ([x, y, z]) =>
        [Math.abs(x), y, z].reduce((sum, value, axis) => sum + ((value - shoulder[axis]) * upperArm[axis]) / armLength, 0);

      let sleeve = 0;
      for (const { name: mesh, parts } of glb.meshes) for (const { position, color, hold } of parts) {
        assert.ok(color, `${mesh} has no zones`);
        for (let i = 0; i < position.count; i++) {
          const at = [...position.values.slice(i * 3, i * 3 + 3)];
          const where = `${mesh} at ${at.map((value) => value.toFixed(3)).join(", ")}`;
          const held = hold(i);
          assert.ok(Math.abs(share(held, /./) - 1) < 1e-3, `${where}: weights do not add up to 1`);

          const zone = color.values[i * color.size] * 8;
          assert.ok(Math.abs(zone - Math.round(zone)) < 0.05 && Math.round(zone) <= LAST_ZONE, `${where}: zone ${zone}`);

          const head = share(held, /^Head/);
          if (mesh === "hat") {
            const allowed = name in REACHES_SHOULDERS ? /^(Head|Neck|Spine|(Left|Right)(Shoulder|Arm)$)/ : /^Head/;
            assert.ok(share(held, allowed) > 0.999, `${where}: a hat moves with the head${name in REACHES_SHOULDERS ? " and the shoulders" : " only"}`);
          }
          else assert.ok(head === 0, `${where}: clothes do not move with the head`);
          // First person must keep its outline, and the hands their gloves.
          assert.equal(share(held, /Hand/), 0, `${where}: on the hand`);
          if (share(held, /Arm$/) > 0.5) {
            sleeve = Math.max(sleeve, alongArm(at));
            assert.ok(alongArm(at) < armLength - SLEEVE_ENDS, `${where}: past the end of the sleeve`);
          }
          // Below the seat a trouser leg may not hear the other leg, or it is torn out in a slide.
          const [left, right] = [share(held, /^Left(UpLeg|Leg|Foot|Toe)/), share(held, /^Right(UpLeg|Leg|Foot|Toe)/)];
          assert.ok(share(held, /^Hips|^Spine/) > 0 || Math.min(left, right) === 0, `${where}: on both legs`);

          // To the nearest corner of the body, so a little more than to its surface.
          const off = bodies[which].nearest(...at);
          const most = mostOff(mesh, name, at[1], hips);
          assert.ok(off <= most, `${where}: ${Math.round(off * 1000)} mm off the body`);
        }
      }
      // The game leaves out the arm down to `coversTo` above the elbow: the sleeve has to hang over that edge.
      const over = sleeve - (armLength - coversTo);
      assert.ok(over > 0.01, `the sleeve hangs only ${Math.round(over * 1000)} mm over the edge of the arm`);
    });
  }
});
