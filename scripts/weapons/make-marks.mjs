// Draws the small gun marks of the HUD from the game's own gun models.
//
//   node scripts/weapons/make-marks.mjs [--gun arc,viper]
//
// Run it after a gun or optic GLB, weapons.json or finishes/zones.json changed;
// tests/gun-marks.test.mjs fails when a model is newer than its mark. It needs
// nothing else: no browser, no server, no Blender.
//
// Writes public/assets/weapons/marks/<gun>.png, one side view per gun with the
// barrel to the right and the sight it ships with, <gun>.<sight>.png for each
// other sight it can wear (src/game/weapons/sight-choice.ts), the same again as
// <gun>-<finish> for a collection it has a look in (src/game/weapons/collections/;
// names: src/game/hud/gun-marks.ts). marks.json has a hash of the models each
// one was drawn from, <gun>-<finish>.json the same for a collection, so guns that
// are made side by side do not meet in one file. A mark is chalk with two
// strengths taken from the finish zones: the parts a hand or a pouch touches are
// solid, the metal between them is weaker. Every file has the shape of the HUD's box.
//
// --gun draws only the marks of the collections of these guns: enough while the
// normal guns stay as they are.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";
import { Matrix4, Quaternion, Vector3 } from "three";
import { closeLoader, loadModule } from "../load-module.mjs";

/** The box in the HUD, 8.8 x 2.35 units (hud/gun-hud.css), at its largest size on screen. */
const WIDTH = 352;
const HEIGHT = 94;
/** Each pixel is the average of this many squared. */
const SAMPLES = 6;
const CHALK = [235, 233, 228];

/** Zone numbers of src/game/weapons/finishes/zones.ts: furniture, grip, mag. */
const SOLID_ZONES = new Set([5, 6, 7]);
const SOLID = 1;
const METAL = 0.6;
/** Where one part stands this far in front of another (m), a line parts them. */
const STEP_M = 0.006;
const STEP_LINE = 0.3;
/** On a knife: that distance. */
const KNIFE_STEP_M = 0.0005;

/** gun-rig.ts hides these under a mounted optic, and this without one. */
const IRONS = new Set(["part_sight_rear", "part_sight_front"]);
const OPTIC_MOUNT = new Set(["part_optic_mount"]);

const ASSETS = new URL("../../public/assets/weapons/", import.meta.url);
const OUT = new URL("marks/", ASSETS);
const assetFile = (url) => new URL(url.replace("/assets/weapons/", ""), ASSETS);
const assetName = (url) => url.split("/").pop();

/** Every mark: its name and the models in it. */
export async function listMarks(guns) {
  const { getMarkName, listOutlines } = await loadModule("/src/game/hud/gun-marks.ts");
  const { getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
  const { opticUrl } = await loadModule("/src/game/weapons/optics.ts");
  const { getOpticPlace } = await loadModule("/src/game/weapons/optic-places.ts");
  return Object.entries(guns).flatMap(([id, { model }]) => listOutlines(id).map(({ sight, finish }) => {
    const look = getGunLook(id, finish);
    return {
      name: getMarkName(id, sight, finish),
      gun: id,
      /** The file its hash is in. */
      list: look ? `${id}-${finish}` : "marks",
      model: look?.model ?? model,
      optic: sight === "irons" ? null : opticUrl(sight),
      /** How far along the rail from the socket it sits, metres. */
      forward: sight === "irons" ? 0 : getOpticPlace(id, sight)?.forward ?? 0,
      // Its zones are written down for the normal gun only.
      zonesFrom: look && model,
    };
  }));
}

/** Hash of what a gun's mark is drawn from: the model files, and where the optic sits. */
export async function hashMarkSources({ model, optic, forward }) {
  const hash = createHash("sha256");
  for (const url of optic ? [model, optic] : [model]) {
    hash.update(await readFile(assetFile(url)));
  }
  if (forward) hash.update(`${forward}`);
  return hash.digest("hex").slice(0, 16);
}

const FLOATS = 5126;
const INDEX_ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array };

/** What lights up on a gun of a collection has no part in the outline. */
const LIGHT = "skin_light";

/** Metres between the points of the normal gun's faces that `borrowZone` compares with. */
const BORROW_STEP_M = 0.01;

/**
 * The zone of the nearest place on the normal gun, on its part of the same name if it has one: a
 * collection is that gun with other plates on it.
 */
function borrowZone(triangles) {
  const parts = new Map([[null, []]]);
  for (const { 0: a, 1: b, 2: c, part } of triangles) {
    if (!parts.has(part)) parts.set(part, []);
    const steps = Math.ceil(Math.max(a.at.distanceTo(b.at), b.at.distanceTo(c.at), c.at.distanceTo(a.at)) / BORROW_STEP_M);
    for (let i = 0; i <= steps; i += 1) {
      for (let j = 0; j <= steps - i; j += 1) {
        const at = a.at.clone().multiplyScalar(i / steps).addScaledVector(b.at, j / steps)
          .addScaledVector(c.at, 1 - (i + j) / steps);
        const point = [at.x, at.y, at.z, a.zone];
        parts.get(part).push(point);
        parts.get(null).push(point);
      }
    }
  }
  return (at, part) => {
    let least = Infinity;
    let found = 0;
    for (const [x, y, z, zone] of parts.get(part) ?? parts.get(null)) {
      const far = (x - at.x) ** 2 + (y - at.y) ** 2 + (z - at.z) ** 2;
      if (far < least) {
        least = far;
        found = zone;
      }
    }
    return found;
  };
}

/**
 * Triangles of a GLB in the gun's frame, each with its zone; and its empties by name.
 * `borrow` finds the zones of a model that has none of its own.
 */
async function readModel(url, zones, mount = new Matrix4(), skip = new Set(), borrow = null) {
  const file = await readFile(assetFile(url));
  const jsonLength = file.readUInt32LE(12);
  const gltf = JSON.parse(file.toString("utf8", 20, 20 + jsonLength));
  const bin = file.subarray(28 + jsonLength);
  const read = (index, size) => {
    const accessor = gltf.accessors[index];
    const view = gltf.bufferViews[accessor.bufferView];
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const Type = accessor.componentType === FLOATS ? Float32Array : INDEX_ARRAYS[accessor.componentType];
    if (!Type || (view.byteStride && view.byteStride !== size * Type.BYTES_PER_ELEMENT)) {
      throw new Error(`${assetName(url)}: this kind of vertex data is not supported`);
    }
    const length = accessor.count * size;
    return new Type(Uint8Array.from(bin.subarray(start, start + length * Type.BYTES_PER_ELEMENT)).buffer);
  };

  const zoneRuns = borrow ? null : zones[assetName(url).replace(/\.glb$/, "")].meshes;
  const triangles = [];
  const places = new Map();
  const visit = (index, parent) => {
    const node = gltf.nodes[index];
    if (skip.has(node.name)) return;
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
        new Vector3(...(node.translation ?? [0, 0, 0])),
        new Quaternion(...(node.rotation ?? [0, 0, 0, 1])),
        new Vector3(...(node.scale ?? [1, 1, 1])),
      );
    const world = parent.clone().multiply(local);
    places.set(node.name, world);
    // Lenses and reticles have no zones: glass is not part of the outline.
    const runs = zoneRuns?.[node.name];
    if (node.mesh !== undefined && (borrow ? !node.name.startsWith(LIGHT) : runs)) {
      const vertexZones = [];
      for (let i = 0; i < (runs?.length ?? 0); i += 2) {
        for (let n = 0; n < runs[i + 1]; n += 1) vertexZones.push(runs[i]);
      }
      const [part, ...more] = gltf.meshes[node.mesh].primitives;
      const position = read(part.attributes.POSITION, 3);
      if (more.length > 0 || (runs && vertexZones.length !== position.length / 3)) {
        throw new Error(`${assetName(url)} ${node.name}: zones.json does not fit, run make_finish_data.py`);
      }
      const points = Array.from({ length: position.length / 3 }, (_, i) => {
        const at = new Vector3().fromArray(position, i * 3).applyMatrix4(world);
        return { zone: runs ? vertexZones[i] : 0, at };
      });
      const order = read(part.indices, 1);
      for (let i = 0; i < order.length; i += 3) {
        const triangle = [points[order[i]], points[order[i + 1]], points[order[i + 2]]];
        if (borrow) {
          const middle = new Vector3().add(triangle[0].at).add(triangle[1].at).add(triangle[2].at).divideScalar(3);
          triangle[0] = { ...triangle[0], zone: borrow(middle, node.name) };
        }
        triangle.part = node.name;
        triangles.push(triangle);
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const index of gltf.scenes[gltf.scene ?? 0].nodes) visit(index, mount);
  return { triangles, places };
}

/**
 * Alpha 0 to 1 per pixel: seen from the gun's left, the muzzle (+Z) to the
 * right. `room` is what has to fit besides: the same gun with its own sight, so
 * another one does not make it larger or move it. `step`: how far one part has to stand in front of another
 * for the line that parts them, metres.
 */
function draw(triangles, room = [Infinity, -Infinity, Infinity, -Infinity], step = STEP_M) {
  const w = WIDTH * SAMPLES;
  const h = HEIGHT * SAMPLES;
  let [left, right, bottom, top] = room;
  for (const { at } of triangles.flat()) {
    left = Math.min(left, at.z);
    right = Math.max(right, at.z);
    bottom = Math.min(bottom, at.y);
    top = Math.max(top, at.y);
  }
  // Half a pixel of air, so no edge is cut. Against the left edge, centred in height.
  const scale = Math.min((w - SAMPLES) / (right - left), (h - SAMPLES) / (top - bottom));
  const toX = (z) => (z - left) * scale + SAMPLES / 2;
  const toY = (y) => h / 2 + ((top + bottom) / 2 - y) * scale;

  const depth = new Float32Array(w * h).fill(Infinity);
  const tone = new Float32Array(w * h);
  for (const [a, b, c] of triangles) {
    const [ax, ay, bx, by, cx, cy] = [a, b, c].flatMap(({ at }) => [toX(at.z), toY(at.y)]);
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-6) continue;
    const strength = SOLID_ZONES.has(a.zone) ? SOLID : METAL;
    const x1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx)));
    const y1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= y1; y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= x1; x += 1) {
        const px = x + 0.5;
        const py = y + 0.5;
        const u = ((bx - px) * (cy - py) - (cx - px) * (by - py)) / area;
        const v = ((cx - px) * (ay - py) - (ax - px) * (cy - py)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        // The gun's left is +X.
        const near = -(u * a.at.x + v * b.at.x + (1 - u - v) * c.at.x);
        const pixel = y * w + x;
        if (near >= depth[pixel]) continue;
        depth[pixel] = near;
        tone[pixel] = strength;
      }
    }
  }

  const alpha = new Float32Array(WIDTH * HEIGHT);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const pixel = y * w + x;
      if (tone[pixel] === 0) continue;
      let value = tone[pixel];
      // Behind an edge: about one finished pixel of shade parts the two.
      for (let d = 1; d <= SAMPLES && value === tone[pixel]; d += 1) {
        for (const other of [x >= d ? pixel - d : pixel, x + d < w ? pixel + d : pixel,
          y >= d ? pixel - d * w : pixel, y + d < h ? pixel + d * w : pixel]) {
          if (depth[other] < depth[pixel] - step) value = Math.min(value, STEP_LINE);
        }
      }
      alpha[Math.floor(y / SAMPLES) * WIDTH + Math.floor(x / SAMPLES)] += value / SAMPLES ** 2;
    }
  }
  return { alpha, room: [left, right, bottom, top] };
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function pngChunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);
  const head = Buffer.alloc(4);
  const tail = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, tail]);
}

/** One colour with 64 steps of alpha, as a palette: small, and the same bytes every run. */
function encodePng(alpha) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(WIDTH, 0);
  header.writeUInt32BE(HEIGHT, 4);
  header.set([8, 3, 0, 0, 0], 8);
  const rows = Buffer.alloc((WIDTH + 1) * HEIGHT);
  alpha.forEach((value, i) => {
    rows[i + Math.floor(i / WIDTH) + 1] = Math.round(Math.min(1, value) * 63);
  });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("PLTE", Buffer.from(Array.from({ length: 64 }, () => CHALK).flat())),
    pngChunk("tRNS", Buffer.from(Array.from({ length: 64 }, (_, i) => Math.round((i / 63) * 255)))),
    pngChunk("IDAT", deflateSync(rows, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The same for a knife, which is far thinner and has no zones: what the hand is on is solid, and the boards of a fan stand open (make-melee-pictures.cjs). */
export async function drawKnifeMark({ model, collar, fan }) {
  const { triangles, places } = await readModel(model, {}, undefined, undefined, ({ y, z }) => (z + y * collar.leans < collar.at ? 6 : 0));
  const open = new Map(fan?.boards.map(({ node, rest }) => {
    const pin = places.get(node);
    return [node, pin.clone().multiply(new Matrix4().makeRotationX(-rest * Math.PI / 180)).multiply(pin.clone().invert())];
  }));
  const shown = triangles.map((triangle) => {
    const turn = open.get(triangle.part);
    return turn ? Object.assign(triangle.map((point) => ({ ...point, at: point.at.clone().applyMatrix4(turn) })), { part: triangle.part }) : triangle;
  });
  return encodePng(draw(shown, undefined, KNIFE_STEP_M).alpha);
}

async function main() {
  const at = process.argv.indexOf("--gun");
  const only = at > 0 ? process.argv[at + 1].split(",") : null;
  const readJson = async (name) => JSON.parse(await readFile(new URL(name, ASSETS), "utf8"));
  const guns = await readJson("weapons.json");
  const zones = await readJson("finishes/zones.json");
  await mkdir(OUT, { recursive: true });
  const lists = {};
  let count = 0;
  let total = 0;
  const rooms = {};
  for (const { name, gun, list, model, optic, forward, zonesFrom } of await listMarks(guns)) {
    if (only && !only.includes(gun)) continue;
    const borrow = zonesFrom && borrowZone((await readModel(zonesFrom, zones)).triangles);
    const { triangles, places } = await readModel(
      model, zones, undefined, optic ? IRONS : OPTIC_MOUNT, borrow,
    );
    if (optic) {
      const mount = places.get("socket_optic");
      if (!mount) throw new Error(`${gun}: no socket_optic for its sight`);
      const place = mount.clone().multiply(new Matrix4().makeTranslation(0, 0, forward));
      triangles.push(...(await readModel(optic, zones, place)).triangles);
    }
    const { alpha, room } = draw(triangles, rooms[gun]);
    rooms[gun] ??= room;
    // The normal gun was drawn only to know how much room it takes.
    if (only && list === "marks") continue;
    const png = encodePng(alpha);
    total += png.length;
    await writeFile(new URL(`${name}.png`, OUT), png);
    (lists[list] ??= {})[name] = await hashMarkSources({ model, optic, forward });
    count += 1;
  }
  for (const [list, hashes] of Object.entries(lists)) {
    await writeFile(new URL(`${list}.json`, OUT), `${JSON.stringify(hashes, null, 2)}\n`);
  }
  console.log(`${count} marks, ${(total / 1024).toFixed(1)} KB`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
  await closeLoader();
}
