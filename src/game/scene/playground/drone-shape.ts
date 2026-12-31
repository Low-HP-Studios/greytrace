import * as THREE from "three";
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { HitboxZone } from "../../hitboxes";
import { DRONE_SHADE } from "./drone-shade";

/**
 * The shape of a drone of the range, made by code: two brackets of armour plates
 * round a bright ball in a dark ring, a fan in a duct on each side. Metres, its
 * face to -Z, the middle of its frame at 0. Ours from the first line.
 *
 * What is drawn is what is hit: `DroneBody` tests a bullet against these same
 * triangles. The ball is its head.
 *
 * How open each point is to the sky (`droneShade`) takes thousands of rays, so it
 * is worked out ahead: node scripts/drones/bake-shade.mjs, after every change here.
 */

/** In the order of `PARTS` in drone-look.ts. */
export const DRONE_PART = { shell: 0, side: 1, frame: 2, metal: 3, ball: 4, rubber: 5, blade: 6 } as const;
type Part = keyof typeof DRONE_PART;

export const DRONE_BALL = { z: -0.03, radius: 0.108 } as const;
/** Its fans: the middle of the left and right one, and how the axis leans out and ahead. */
export const DRONE_FAN = { x: 0.448, y: 0.012, z: 0.105, out: 0.2, ahead: 0.12 } as const;
/** All of it lies within this of its middle. */
export const DRONE_REACH = 0.62;
/** Half of what one sees of the brackets: the fans are thin. */
export const DRONE_HALF_SIZE = { width: 0.32, height: 0.29 } as const;

/** What a drone falls apart into. */
export type DronePiece = "bracket" | "fan" | "chip";

type XY = readonly [number, number];
type Lump = { geometry: THREE.BufferGeometry; piece: DronePiece | "rest"; side: number };

/** Swept back to the sides and to top and bottom, so every plate faces the light in its own way. */
function sweep(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const at = geometry.getAttribute("position");
  for (let i = 0; i < at.count; i += 1) {
    at.setZ(i, at.getZ(i) + 0.32 * Math.abs(at.getX(i)) + 0.16 * Math.abs(at.getY(i)));
  }
  return geometry;
}

/** Names the part and how worn each corner is; every triangle has its own three points from here on. */
function finish(geometry: THREE.BufferGeometry, part: Part, crease = 0, wear?: Float32Array): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  flat.deleteAttribute("uv");
  const shaped = crease > 0 ? toCreasedNormals(flat, crease) : flat;
  if (crease === 0) shaped.computeVertexNormals();
  const { count } = shaped.getAttribute("position");
  shaped.setAttribute("dronePart", new THREE.BufferAttribute(new Float32Array(count).fill(DRONE_PART[part]), 1));
  shaped.setAttribute("droneWear", new THREE.BufferAttribute(wear ?? new Float32Array(count), 1));
  return shaped;
}

/** A plate cut from a sheet, with a chamfer that is worn down to the metal in places. */
function plate(outline: readonly XY[], from: number, to: number, part: Part, holes: readonly (readonly XY[])[] = [], bevel = 0.009) {
  const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const hole of holes) shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: to - from - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, steps: 1,
  });
  geometry.translate(0, 0, from + bevel);
  geometry.computeVertexNormals();
  const normal = geometry.getAttribute("normal");
  const wear = new Float32Array(normal.count);
  for (let i = 0; i < normal.count; i += 1) {
    const facing = Math.abs(normal.getZ(i));
    wear[i] = facing > 0.2 && facing < 0.95 ? 1 : 0;
  }
  return finish(sweep(geometry), part, 0, wear);
}

const mirrored = (outline: readonly XY[], x: number, y: number): XY[] => {
  const points = outline.map(([a, b]): XY => [a * x, b * y]);
  return x * y < 0 ? points.reverse() : points;
};

const UP_PLATE: readonly XY[] = [[0.058, 0.2], [0.112, 0.178], [0.163, 0.106], [0.259, 0.137], [0.168, 0.25], [0.058, 0.286]];
const SIDE_PLATE: readonly XY[] = [[0.17, -0.094], [0.186, -0.07], [0.186, 0.07], [0.17, 0.094], [0.27, 0.124], [0.303, 0.084], [0.303, -0.084], [0.27, -0.124]];
/** Under the plates: it shows dark in the gaps between them. */
const RIB: readonly XY[] = [
  [0.02, 0.21], [0.12, 0.184], [0.194, 0.074], [0.194, -0.074], [0.12, -0.184], [0.02, -0.21],
  [0.02, -0.276], [0.16, -0.24], [0.292, -0.08], [0.292, 0.08], [0.16, 0.24], [0.02, 0.276],
];
const SLOTS = [-0.04, 0, 0.04];

function slot(y: number, side: number): XY[] {
  return mirrored([[0.212, y - 0.012], [0.212, y + 0.012], [0.28, y + 0.012], [0.28, y - 0.012]], side, 1);
}

/** The head of a bolt on the face of a plate. */
function bolt(x: number, y: number, z: number, radius = 0.0095) {
  const geometry = new THREE.CylinderGeometry(radius, radius * 1.12, 0.007, 6);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(x, y, z - 0.003);
  return finish(sweep(geometry), "metal", 0.5);
}

function addBracket(lumps: Lump[], side: number) {
  const add = (geometry: THREE.BufferGeometry) => lumps.push({ geometry, piece: "bracket", side });
  add(plate(mirrored(UP_PLATE, side, 1), -0.108, 0.078, "shell"));
  add(plate(mirrored(UP_PLATE, side, -1), -0.108, 0.078, "shell"));
  add(plate(mirrored(SIDE_PLATE, side, 1), -0.122, 0.092, "side", SLOTS.map((y) => slot(y, side))));
  add(plate(mirrored(RIB, side, 1), -0.086, 0.062, "frame", [], 0.004));
  for (const up of [-1, 1]) {
    add(bolt(side * 0.083, up * 0.243, -0.108));
    add(bolt(side * 0.208, up * 0.157, -0.108));
  }
  for (const up of [-1, 1]) add(bolt(side * 0.284, up * 0.062, -0.122, 0.0075));
}

/** Turned round the axis of the ball; `profile` is radius and depth. */
function turned(profile: readonly XY[], part: Part, segments: number, crease = 0.6) {
  const geometry = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), segments);
  geometry.rotateX(Math.PI / 2);
  return finish(geometry, part, crease);
}

function addMiddle(lumps: Lump[]) {
  const add = (geometry: THREE.BufferGeometry) => lumps.push({ geometry, piece: "rest", side: 1 });
  const ball = new THREE.SphereGeometry(DRONE_BALL.radius, 28, 18);
  ball.rotateX(Math.PI / 2);
  ball.translate(0, 0, DRONE_BALL.z);
  const round = finish(ball, "ball", 3);
  add(round);
  // The ring that holds it, a lip of rubber round the ball and the wall behind both.
  add(turned([[0.121, 0.03], [0.121, -0.088], [0.126, -0.096], [0.15, -0.092], [0.163, -0.074], [0.163, 0.03]], "frame", 32));
  add(turned([[0.105, -0.052], [0.112, -0.082], [0.123, -0.084], [0.123, -0.052]], "rubber", 32));
  add(turned([[0, 0.02], [0.2, 0.012], [0.212, 0.03], [0.205, 0.075], [0.15, 0.16], [0.118, 0.176], [0, 0.176]], "frame", 8, 0.3));
  // Four claws hold the ring, corner to corner.
  for (let k = 0; k < 4; k += 1) {
    const turn = Math.PI / 4 + (k * Math.PI) / 2;
    const claw = new THREE.BoxGeometry(0.058, 0.03, 0.05);
    claw.translate(0.171, 0, -0.058);
    claw.rotateZ(turn);
    add(finish(claw, "metal"));
  }
  // The two clips that join the brackets, over and under it.
  for (const up of [-1, 1]) {
    const clip: readonly XY[] = [[-0.05, 0.196], [0.05, 0.196], [0.05, 0.276], [0.034, 0.303], [-0.034, 0.303], [-0.05, 0.276]];
    add(plate(mirrored(clip, 1, up), -0.142, 0.098, "frame", [], 0.007));
    add(bolt(0, up * 0.25, -0.142, 0.013));
  }
  // Under it a keel with an eye for the ground, over it a short fin.
  const keel = new THREE.CylinderGeometry(0.03, 0.022, 0.05, 12);
  keel.translate(0, -0.318, 0.03);
  add(finish(keel, "metal", 0.6));
  // The back: fins that cool it.
  for (let k = -2; k <= 2; k += 1) {
    const fin = new THREE.BoxGeometry(0.012, 0.17 - Math.abs(k) * 0.02, 0.05);
    fin.translate(k * 0.036, 0, 0.19);
    add(finish(fin, "metal"));
  }
}

const FAN_TURN = [-1, 1].map((side) => new THREE.Matrix4()
  .makeTranslation(side * DRONE_FAN.x, DRONE_FAN.y, DRONE_FAN.z)
  .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-DRONE_FAN.ahead, 0, side * DRONE_FAN.out, "ZXY"))));

function addFan(lumps: Lump[], side: number) {
  const place = FAN_TURN[side < 0 ? 0 : 1];
  const add = (geometry: THREE.BufferGeometry, piece: Lump["piece"] = "fan") =>
    lumps.push({ geometry: geometry.applyMatrix4(place), piece, side });
  const ring = (profile: readonly XY[], part: Part) => {
    const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 28);
    return finish(geometry, part, 0.6);
  };
  add(ring([[0.101, 0.03], [0.099, -0.03], [0.104, -0.037], [0.113, -0.036], [0.117, -0.02], [0.117, 0]], "frame"));
  // Its upper half in the colour of the plates, one step out.
  add(ring([[0.115, -0.002], [0.123, 0.002], [0.123, 0.022], [0.116, 0.037], [0.106, 0.041], [0.101, 0.034], [0.101, 0.024]], "side"));
  const floor = new THREE.CylinderGeometry(0.101, 0.101, 0.008, 28);
  floor.translate(0, -0.016, 0);
  add(finish(floor, "rubber", 0.6));
  const hub = new THREE.CylinderGeometry(0.018, 0.026, 0.044, 12);
  hub.translate(0, 0.002, 0);
  add(finish(hub, "metal", 0.6));
  for (let k = 0; k < 3; k += 1) {
    const spoke = new THREE.BoxGeometry(0.082, 0.012, 0.012);
    spoke.translate(0.06, -0.026, 0);
    spoke.rotateY((k * Math.PI * 2) / 3 + 0.5);
    add(finish(spoke, "metal"));
  }
  for (let k = 0; k < 5; k += 1) {
    const blade = new THREE.BoxGeometry(0.076, 0.0035, 0.03);
    blade.rotateX(0.5);
    blade.translate(0.057, 0.008, 0);
    blade.rotateY((k * Math.PI * 2) / 5);
    add(finish(blade, "blade"), "rest");
  }
  // The arm from the bracket, and the block it is screwed to.
  const arm: readonly XY[] = [[0.262, -0.036], [0.262, 0.036], [0.3, 0.036], [0.352, 0.021], [0.352, -0.021], [0.3, -0.036]];
  const beam = plate(mirrored(arm, side, 1), -0.04, 0.05, "frame", [], 0.006);
  lumps.push({ geometry: beam, piece: "fan", side });
}

function makeLumps(): Lump[] {
  const lumps: Lump[] = [];
  addMiddle(lumps);
  for (const side of [-1, 1]) {
    addBracket(lumps, side);
    addFan(lumps, side);
  }
  return lumps;
}

/** Of a list of bytes in letters. */
function readShade(text: string): Uint8Array {
  const letters = atob(text);
  return Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
}

function merge(lumps: readonly Lump[]): THREE.BufferGeometry {
  const merged = mergeGeometries(lumps.map(({ geometry }) => geometry), false);
  if (!merged) throw new Error("The parts of the drone do not fit together");
  return merged;
}

/** Points that lie at one place and face one way share their shade: for each point its number in the list. */
export function shadePlaces(geometry: THREE.BufferGeometry): { places: Uint16Array; count: number } {
  const at = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const numbers = new Map<string, number>();
  const places = new Uint16Array(at.count);
  const round = (value: number) => Math.round(value * 2000);
  for (let i = 0; i < at.count; i += 1) {
    const key = [at.getX(i), at.getY(i), at.getZ(i)].map(round).join() + [normal.getX(i), normal.getY(i), normal.getZ(i)].map((n) => Math.round(n * 20)).join();
    let place = numbers.get(key);
    if (place === undefined) numbers.set(key, place = numbers.size);
    places[i] = place;
  }
  return { places, count: numbers.size };
}

function shade(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const { places, count } = shadePlaces(geometry);
  const list = readShade(DRONE_SHADE);
  const fits = list.length === count;
  if (!fits) console.warn("[Drones] The shade is of another shape: run scripts/drones/bake-shade.mjs");
  const values = new Float32Array(places.length);
  for (let i = 0; i < places.length; i += 1) values[i] = fits ? list[places[i]] / 255 : 1;
  return geometry.setAttribute("droneShade", new THREE.BufferAttribute(values, 1));
}

/** All of it as one mesh. */
export function createDroneGeometry(): THREE.BufferGeometry {
  return shade(merge(makeLumps()));
}

/** The right half of what flies off when it breaks, round its own middle; the left one is the same, turned over. */
export function createPieceGeometry(whole: THREE.BufferGeometry, piece: DronePiece): { geometry: THREE.BufferGeometry; middle: THREE.Vector3 } {
  if (piece === "chip") {
    const chip = plate([[-0.05, -0.03], [0.045, -0.036], [0.06, 0.01], [0.01, 0.04], [-0.045, 0.028]], -0.012, 0.012, "shell", [], 0.005);
    chip.setAttribute("droneShade", new THREE.BufferAttribute(new Float32Array(chip.getAttribute("position").count).fill(1), 1));
    return { geometry: chip, middle: new THREE.Vector3() };
  }
  // Cut out of the whole, so it keeps its shade.
  const lumps = makeLumps();
  const keep: number[] = [];
  let from = 0;
  for (const { geometry, piece: own, side } of lumps) {
    const { count } = geometry.getAttribute("position");
    if (own === piece && side > 0) for (let i = 0; i < count; i += 1) keep.push(from + i);
    from += count;
  }
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(whole.attributes)) {
    if ((attribute as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) continue;
    const { itemSize } = attribute;
    const values = new Float32Array(keep.length * itemSize);
    keep.forEach((point, i) => {
      for (let k = 0; k < itemSize; k += 1) values[i * itemSize + k] = attribute.getComponent(point, k);
    });
    geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  geometry.computeBoundingBox();
  const middle = geometry.boundingBox!.getCenter(new THREE.Vector3());
  geometry.translate(-middle.x, -middle.y, -middle.z);
  return { geometry, middle };
}

// ── What a bullet meets ──────────────────────────────────────

/** Triangles of one cluster at most. */
const CLUSTER = 32;
/** Rays through the seam of two triangles must not pass between them. */
const EDGE = 1e-5;

/** Written by `DroneBody.raycast`, in the frame of the drone. */
export type DroneHit = { distance: number; zone: HitboxZone; normal: THREE.Vector3 };

/** The drawn triangles in clusters with a ball round each. The blades are left out: the floor of the duct is right under them. */
export class DroneBody {
  /** Corner a and the two edges from it, nine numbers a triangle. */
  private readonly triangles: Float32Array;
  private readonly balls: Float32Array;
  private readonly start: Uint32Array;
  private readonly zones: HitboxZone[] = [];

  constructor(geometry: THREE.BufferGeometry) {
    const at = geometry.getAttribute("position");
    const part = geometry.getAttribute("dronePart");
    const groups: Record<HitboxZone, number[]> = { head: [], body: [], leg: [] };
    const middles: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 3) {
      const middle = new THREE.Vector3();
      for (let k = 0; k < 3; k += 1) middle.add(v.fromBufferAttribute(at, i + k));
      middles.push(middle.divideScalar(3));
      if (part.getX(i) === DRONE_PART.blade) continue;
      groups[part.getX(i) === DRONE_PART.ball ? "head" : "body"].push(i / 3);
    }
    const triangles: number[] = [];
    const balls: number[] = [];
    const start = [0];
    const box = new THREE.Box3();
    const split = (zone: HitboxZone, list: number[]) => {
      if (list.length > CLUSTER) {
        box.makeEmpty();
        for (const triangle of list) box.expandByPoint(middles[triangle]);
        const size = box.getSize(v);
        const axis = size.x > size.y && size.x > size.z ? "x" : size.y > size.z ? "y" : "z";
        list.sort((a, b) => middles[a][axis] - middles[b][axis]);
        const half = list.length >> 1;
        split(zone, list.slice(0, half));
        split(zone, list.slice(half));
        return;
      }
      if (list.length === 0) return;
      box.makeEmpty();
      for (const triangle of list) {
        const corners = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(at, triangle * 3 + k));
        for (const corner of corners) box.expandByPoint(corner);
        corners[1].sub(corners[0]);
        corners[2].sub(corners[0]);
        for (const corner of corners) triangles.push(corner.x, corner.y, corner.z);
      }
      const middle = box.getCenter(v);
      balls.push(middle.x, middle.y, middle.z, box.max.distanceTo(middle));
      this.zones.push(zone);
      start.push(triangles.length);
    };
    split("head", groups.head);
    split("body", groups.body);
    this.triangles = Float32Array.from(triangles);
    this.balls = Float32Array.from(balls);
    this.start = Uint32Array.from(start);
  }

  /** The first surface along a ray in the drone's own frame, `way` of length 1; writes `out` only then. No objects. */
  raycast(from: THREE.Vector3, way: THREE.Vector3, maxDistance: number, out: DroneHit): boolean {
    const { x: ox, y: oy, z: oz } = from;
    const { x: dx, y: dy, z: dz } = way;
    const { triangles, balls, start } = this;
    let nearest = maxDistance;
    let hit = -1;
    let zone: HitboxZone = "body";
    for (let cluster = 0; cluster < this.zones.length; cluster += 1) {
      const b = cluster * 4;
      const cx = balls[b] - ox;
      const cy = balls[b + 1] - oy;
      const cz = balls[b + 2] - oz;
      const radius = balls[b + 3];
      const along = cx * dx + cy * dy + cz * dz;
      if (along < -radius || along - radius > nearest) continue;
      if (cx * cx + cy * cy + cz * cz - along * along > radius * radius) continue;
      for (let i = start[cluster]; i < start[cluster + 1]; i += 9) {
        // Möller and Trumbore; both sides count.
        const ux = triangles[i + 3];
        const uy = triangles[i + 4];
        const uz = triangles[i + 5];
        const vx = triangles[i + 6];
        const vy = triangles[i + 7];
        const vz = triangles[i + 8];
        const px = dy * vz - dz * vy;
        const py = dz * vx - dx * vz;
        const pz = dx * vy - dy * vx;
        const area = ux * px + uy * py + uz * pz;
        if (area === 0) continue;
        const tx = ox - triangles[i];
        const ty = oy - triangles[i + 1];
        const tz = oz - triangles[i + 2];
        const u = (tx * px + ty * py + tz * pz) / area;
        if (u < -EDGE || u > 1 + EDGE) continue;
        const qx = ty * uz - tz * uy;
        const qy = tz * ux - tx * uz;
        const qz = tx * uy - ty * ux;
        const w = (dx * qx + dy * qy + dz * qz) / area;
        if (w < -EDGE || u + w > 1 + EDGE) continue;
        const t = (vx * qx + vy * qy + vz * qz) / area;
        if (t < 0 || t > nearest) continue;
        nearest = t;
        hit = i;
        zone = this.zones[cluster];
      }
    }
    if (hit < 0) return false;
    out.distance = nearest;
    out.zone = zone;
    out.normal.set(
      triangles[hit + 4] * triangles[hit + 8] - triangles[hit + 5] * triangles[hit + 7],
      triangles[hit + 5] * triangles[hit + 6] - triangles[hit + 3] * triangles[hit + 8],
      triangles[hit + 3] * triangles[hit + 7] - triangles[hit + 4] * triangles[hit + 6],
    ).normalize();
    if (out.normal.dot(way) > 0) out.normal.negate();
    return true;
  }
}
