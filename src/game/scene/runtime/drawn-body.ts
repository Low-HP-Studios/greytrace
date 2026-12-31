import * as THREE from "three";
import { createHitboxHit, HITBOX_PART_ZONE, type HitboxHit, type HitboxPart, type HitboxRig } from "../../hitboxes";
import { isPlateGone, LOOSE_FROM } from "../robot-look";
import type { RestPlace } from "../robot-wounds";
import { settleSkeleton } from "./target-anim-lod";

/**
 * The test of a bullet or a fist against a body: its own triangles, as they were
 * last drawn. Nothing is hit that nobody sees, and whatever is seen is hit. The
 * shapes of `hitboxes.ts` cannot do that: a trunk is round and its shoulders
 * slope, so the corners of a box round it stood up to 11 cm beside it, and up
 * close a shot past the chest still hit.
 *
 * The bones are taken from what the skeleton gave the graphics card
 * (`boneMatrices`), not from the bones themselves, which some of the frame's
 * code moves before the bullets fly. The mesh is the one worn at the moment, so
 * a far body is tested as the far mesh that is drawn.
 *
 * No cost per frame. The triangles lie in clusters of one body part. For a new
 * pose each cluster gets a ball: a skinned point is a mean of where its bones
 * would put it, so it lies in any ball round all of those. Only clusters whose
 * ball the ray meets have their points worked out. No objects are made after
 * the body has been loaded.
 */

/** Triangles of one cluster at most, and so its points. */
const CLUSTER_TRIANGLES = 48;
/** Rays through the seam of two triangles must not pass between them. */
const EDGE = 1e-5;
const FLOATS_PER_BALL = 4;

type Shape = {
  /** Rest pose with the mesh's bind matrix; four bones a point. */
  points: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
  /** Corners of the triangles, cluster by cluster. */
  corners: Uint32Array;
  clusters: number;
  /** Per cluster, and one more: where its triangles, points and balls begin. */
  triangleStart: Uint32Array;
  pointStart: Uint32Array;
  ballStart: Uint32Array;
  /** Points of the clusters (numbers of `points`); a corner names a place in its cluster's list. */
  pointOf: Uint32Array;
  /** Per cluster and bone: the ball round the points that bone moves, in the rest pose. */
  ballBone: Uint16Array;
  balls: Float32Array;
  parts: HitboxPart[];
  /** The clusters from here on are what a robot loses when it is badly hurt: no shot meets them then. */
  looseFrom: number;
};

/** Clones of a body share its geometry, so this is worked out once per mesh. */
const shapes = new WeakMap<THREE.BufferGeometry, Shape>();

function createShape(mesh: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, rig: HitboxRig): Shape {
  const position = geometry.getAttribute("position");
  const skinIndex = geometry.getAttribute("skinIndex");
  const skinWeight = geometry.getAttribute("skinWeight");
  const index = geometry.getIndex();
  const { count } = position;
  const points = new Float32Array(count * 3);
  const joints = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  const parts: HitboxPart[] = [];
  const partOf: HitboxPart[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < count; i += 1) {
    v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).toArray(points, i * 3);
    let best = 0;
    for (let k = 0; k < 4; k += 1) {
      joints[i * 4 + k] = skinIndex.getComponent(i, k);
      weights[i * 4 + k] = skinWeight.getComponent(i, k);
      if (weights[i * 4 + k] > weights[i * 4 + best]) best = k;
    }
    partOf[i] = rig.partOfBone(mesh.skeleton.bones[joints[i * 4 + best]]) ?? "chest";
  }

  const total = Math.floor((index?.count ?? count) / 3);
  const cornerOf = (triangle: number, k: number) => index ? index.getX(triangle * 3 + k) : triangle * 3 + k;
  const byPart = new Map<HitboxPart, number[]>();
  const look = geometry.getAttribute("_look");
  const loose: number[] = [];
  const middles = new Float32Array(total * 3);
  for (let t = 0; t < total; t += 1) {
    const [a, b, c] = [cornerOf(t, 0), cornerOf(t, 1), cornerOf(t, 2)];
    for (let axis = 0; axis < 3; axis += 1) {
      middles[t * 3 + axis] = (points[a * 3 + axis] + points[b * 3 + axis] + points[c * 3 + axis]) / 3;
    }
    if (look && Math.round(look.getZ(a) * 15) >= LOOSE_FROM) {
      loose.push(t);
      continue;
    }
    const part = partOf[b] === partOf[c] ? partOf[b] : partOf[a];
    const list = byPart.get(part);
    if (list) list.push(t);
    else byPart.set(part, [t]);
  }

  const corners = new Uint32Array(total * 3);
  const triangleStart = [0];
  const pointStart = [0];
  const ballStart = [0];
  const pointOf: number[] = [];
  const ballBone: number[] = [];
  const balls: number[] = [];
  let written = 0;

  const addCluster = (part: HitboxPart, triangles: readonly number[]) => {
    const places = new Map<number, number>();
    const boxes = new Map<number, THREE.Box3>();
    for (const triangle of triangles) {
      for (let k = 0; k < 3; k += 1) {
        const point = cornerOf(triangle, k);
        let place = places.get(point);
        if (place === undefined) {
          place = places.size;
          places.set(point, place);
          pointOf.push(point);
        }
        corners[written] = place;
        written += 1;
      }
    }
    for (const point of places.keys()) {
      v.fromArray(points, point * 3);
      for (let k = 0; k < 4; k += 1) {
        if (weights[point * 4 + k] <= 0) continue;
        const bone = joints[point * 4 + k];
        const box = boxes.get(bone) ?? new THREE.Box3();
        boxes.set(bone, box.expandByPoint(v));
      }
    }
    for (const [bone, box] of boxes) {
      const middle = box.getCenter(new THREE.Vector3());
      ballBone.push(bone);
      balls.push(middle.x, middle.y, middle.z, box.max.distanceTo(middle));
    }
    parts.push(part);
    triangleStart.push(written / 3);
    pointStart.push(pointOf.length);
    ballStart.push(ballBone.length);
  };
  const split = (part: HitboxPart, triangles: number[]) => {
    if (triangles.length <= CLUSTER_TRIANGLES) {
      addCluster(part, triangles);
      return;
    }
    const box = new THREE.Box3();
    for (const triangle of triangles) box.expandByPoint(v.fromArray(middles, triangle * 3));
    const size = box.getSize(v);
    const axis = size.x > size.y && size.x > size.z ? 0 : size.y > size.z ? 1 : 2;
    triangles.sort((a, b) => middles[a * 3 + axis] - middles[b * 3 + axis]);
    const half = triangles.length >> 1;
    const rest = triangles.splice(half);
    split(part, triangles);
    split(part, rest);
  };
  for (const [part, triangles] of byPart) split(part, triangles);
  const looseFrom = parts.length;
  if (loose.length > 0) split(partOf[cornerOf(loose[0], 0)], loose);

  return {
    points, joints, weights, corners, parts, looseFrom,
    clusters: parts.length,
    triangleStart: Uint32Array.from(triangleStart),
    pointStart: Uint32Array.from(pointStart),
    ballStart: Uint32Array.from(ballStart),
    pointOf: Uint32Array.from(pointOf),
    ballBone: Uint16Array.from(ballBone),
    balls: Float32Array.from(balls),
  };
}

function shapeOf(mesh: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, rig: HitboxRig): Shape {
  let shape = shapes.get(geometry);
  if (!shape) {
    shape = createShape(mesh, geometry, rig);
    shapes.set(geometry, shape);
  }
  return shape;
}

/** One mesh of a body in the pose it was last asked in. */
type Piece = {
  mesh: THREE.SkinnedMesh;
  shape: Shape | null;
  /** The bones the balls below were worked out for. */
  bones: Float32Array;
  balls: Float32Array;
};

/** The points of the cluster looked at: no more than three for each triangle. */
const _points = new Float32Array(CLUSTER_TRIANGLES * 9);
/** The corners of the triangle hit, for its normal. */
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

/** What the last ray met: the three points of the triangle and where in it, for the place on the resting body. */
const _met = { shape: null as Shape | null, mesh: null as THREE.SkinnedMesh | null, a: 0, b: 0, c: 0, u: 0, v: 0 };
const _here = new THREE.Ray();
const _hereHit = createHitboxHit();
/** A hit is looked for again from this far before its place to as far behind it (metres). */
const BEFORE = 0.05;

/** Copies the bones; false when they were the same already. The skeleton's own list is longer than its bones. */
function takeBones(from: Float32Array, to: Float32Array): boolean {
  let changed = false;
  for (let i = 0; i < to.length; i += 1) {
    if (to[i] === from[i]) continue;
    to[i] = from[i];
    changed = true;
  }
  return changed;
}

function placeBalls(shape: Shape, bones: Float32Array, out: Float32Array): void {
  const { ballStart, ballBone, balls } = shape;
  for (let cluster = 0; cluster < shape.clusters; cluster += 1) {
    const from = ballStart[cluster];
    const to = ballStart[cluster + 1];
    let x = 0;
    let y = 0;
    let z = 0;
    for (let pass = 0; pass < 2; pass += 1) {
      let radius = 0;
      let sumX = 0;
      let sumY = 0;
      let sumZ = 0;
      for (let i = from; i < to; i += 1) {
        const m = ballBone[i] * 16;
        const bx = balls[i * 4];
        const by = balls[i * 4 + 1];
        const bz = balls[i * 4 + 2];
        const px = bones[m] * bx + bones[m + 4] * by + bones[m + 8] * bz + bones[m + 12];
        const py = bones[m + 1] * bx + bones[m + 5] * by + bones[m + 9] * bz + bones[m + 13];
        const pz = bones[m + 2] * bx + bones[m + 6] * by + bones[m + 10] * bz + bones[m + 14];
        if (pass === 0) {
          sumX += px;
          sumY += py;
          sumZ += pz;
        } else {
          const scale = Math.hypot(bones[m], bones[m + 1], bones[m + 2]);
          radius = Math.max(radius, Math.hypot(px - x, py - y, pz - z) + balls[i * 4 + 3] * scale);
        }
      }
      if (pass === 0) {
        x = sumX / (to - from);
        y = sumY / (to - from);
        z = sumZ / (to - from);
      } else {
        const at = cluster * FLOATS_PER_BALL;
        out[at] = x;
        out[at + 1] = y;
        out[at + 2] = z;
        out[at + 3] = radius * 1.001;
      }
    }
  }
}

/** Where the points of a cluster are drawn, into `_points`. */
function placePoints(shape: Shape, cluster: number, bones: Float32Array): void {
  const { points, joints, weights, pointOf, pointStart } = shape;
  const from = pointStart[cluster];
  const to = pointStart[cluster + 1];
  for (let i = from; i < to; i += 1) {
    const point = pointOf[i];
    const px = points[point * 3];
    const py = points[point * 3 + 1];
    const pz = points[point * 3 + 2];
    let x = 0;
    let y = 0;
    let z = 0;
    for (let k = point * 4; k < point * 4 + 4; k += 1) {
      const weight = weights[k];
      if (weight === 0) continue;
      const m = joints[k] * 16;
      x += weight * (bones[m] * px + bones[m + 4] * py + bones[m + 8] * pz + bones[m + 12]);
      y += weight * (bones[m + 1] * px + bones[m + 5] * py + bones[m + 9] * pz + bones[m + 13]);
      z += weight * (bones[m + 2] * px + bones[m + 6] * py + bones[m + 10] * pz + bones[m + 14]);
    }
    const at = (i - from) * 3;
    _points[at] = x;
    _points[at + 1] = y;
    _points[at + 2] = z;
  }
}

export class DrawnBody {
  private readonly pieces: Piece[];

  /** `levels`: all geometries each mesh may wear; what they need is worked out here, not at the first shot. */
  constructor(meshes: readonly THREE.SkinnedMesh[], private readonly rig: HitboxRig, levels: readonly (readonly THREE.BufferGeometry[])[]) {
    this.pieces = meshes.map((mesh, i) => {
      const most = Math.max(...levels[i].map((geometry) => shapeOf(mesh, geometry, rig).clusters));
      return {
        mesh,
        shape: null,
        bones: new Float32Array(mesh.skeleton.bones.length * 16),
        balls: new Float32Array(most * FLOATS_PER_BALL),
      };
    });
  }

  /** The first drawn surface along a ray with a direction of length 1; writes `out` only then. */
  raycast({ origin, direction }: THREE.Ray, maxDistance: number, out: HitboxHit): boolean {
    const { x: ox, y: oy, z: oz } = origin;
    const { x: dx, y: dy, z: dz } = direction;
    let nearest = maxDistance;
    let part: HitboxPart | null = null;
    for (let p = 0; p < this.pieces.length; p += 1) {
      const piece = this.pieces[p];
      const { mesh, balls } = piece;
      if (!mesh.visible) continue;
      settleSkeleton(mesh.skeleton);
      const bones = mesh.skeleton.boneMatrices as Float32Array;
      const shape = shapeOf(mesh, mesh.geometry, this.rig);
      const isPosed = takeBones(bones, piece.bones);
      if (isPosed || piece.shape !== shape) {
        piece.shape = shape;
        placeBalls(shape, bones, balls);
      }
      const clusters = shape.looseFrom < shape.clusters && isPlateGone(mesh.skeleton) ? shape.looseFrom : shape.clusters;
      for (let cluster = 0; cluster < clusters; cluster += 1) {
        const at = cluster * FLOATS_PER_BALL;
        const cx = balls[at] - ox;
        const cy = balls[at + 1] - oy;
        const cz = balls[at + 2] - oz;
        const radius = balls[at + 3];
        const along = cx * dx + cy * dy + cz * dz;
        if (along < -radius || along - radius > nearest) continue;
        if (cx * cx + cy * cy + cz * cz - along * along > radius * radius) continue;

        placePoints(shape, cluster, bones);
        const { corners, triangleStart } = shape;
        for (let i = triangleStart[cluster] * 3; i < triangleStart[cluster + 1] * 3; i += 3) {
          const a = corners[i] * 3;
          const b = corners[i + 1] * 3;
          const c = corners[i + 2] * 3;
          const ax = _points[a];
          const ay = _points[a + 1];
          const az = _points[a + 2];
          const ux = _points[b] - ax;
          const uy = _points[b + 1] - ay;
          const uz = _points[b + 2] - az;
          const vx = _points[c] - ax;
          const vy = _points[c + 1] - ay;
          const vz = _points[c + 2] - az;
          // Möller and Trumbore; both sides count, as both are drawn.
          const px = dy * vz - dz * vy;
          const py = dz * vx - dx * vz;
          const pz = dx * vy - dy * vx;
          const area = ux * px + uy * py + uz * pz;
          if (area === 0) continue;
          const tx = ox - ax;
          const ty = oy - ay;
          const tz = oz - az;
          const u = (tx * px + ty * py + tz * pz) / area;
          if (u < -EDGE || u > 1 + EDGE) continue;
          const qx = ty * uz - tz * uy;
          const qy = tz * ux - tx * uz;
          const qz = tx * uy - ty * ux;
          const v = (dx * qx + dy * qy + dz * qz) / area;
          if (v < -EDGE || u + v > 1 + EDGE) continue;
          const t = (vx * qx + vy * qy + vz * qz) / area;
          if (t < 0 || t > nearest) continue;
          nearest = t;
          part = shape.parts[cluster];
          _a.set(ax, ay, az);
          _b.set(ux, uy, uz);
          _c.set(vx, vy, vz);
          const first = shape.pointStart[cluster];
          _met.shape = shape;
          _met.mesh = mesh;
          _met.a = shape.pointOf[first + corners[i]];
          _met.b = shape.pointOf[first + corners[i + 1]];
          _met.c = shape.pointOf[first + corners[i + 2]];
          _met.u = u;
          _met.v = v;
        }
      }
    }
    if (part === null) return false;
    out.part = part;
    out.zone = HITBOX_PART_ZONE[part];
    out.distance = nearest;
    out.point.copy(direction).multiplyScalar(nearest).add(origin);
    out.normal.crossVectors(_b, _c).normalize();
    if (out.normal.dot(direction) > 0) out.normal.negate();
    return true;
  }

  /** Where on the resting body `point` of the drawn one is, which something came to along `way` (length 1). False: nowhere. */
  locate(point: THREE.Vector3, way: THREE.Vector3, out: RestPlace): boolean {
    _here.direction.copy(way);
    _here.origin.copy(point).addScaledVector(way, -BEFORE);
    if (!this.raycast(_here, BEFORE * 2, _hereHit)) return false;
    const { shape, mesh, a, b, c, u, v } = _met;
    const { points, joints, weights } = shape!;
    _a.fromArray(points, a * 3);
    _b.fromArray(points, b * 3).sub(_a);
    _c.fromArray(points, c * 3).sub(_a);
    out.point.copy(_a).addScaledVector(_b, u).addScaledVector(_c, v);
    out.normal.crossVectors(_b, _c).normalize();
    let bone = a * 4;
    for (let k = bone + 1; k < a * 4 + 4; k += 1) if (weights[k] > weights[bone]) bone = k;
    // The bone turns the resting body into the drawn one, so its rows turn the world's down back.
    const m = joints[bone] * 16;
    const bones = mesh!.skeleton.boneMatrices as Float32Array;
    out.down.set(-bones[m + 1], -bones[m + 5], -bones[m + 9]).normalize();
    return true;
  }
}
