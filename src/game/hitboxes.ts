import * as THREE from "three";
import { normalizeBoneName } from "./scene/CharacterModel";

/**
 * Pose-following hitboxes for any skinned humanoid.
 *
 * `HitboxRig.fromObject(root)` finds the skeleton, works out which bone is
 * which from the bone names (Mixamo, gt_rig, Unreal and most `left/right`,
 * `_l/_r` styles), and fits one shape per body part to the mesh in its bind
 * pose: the vertices each bone mostly drives give a capsule (head, neck, arms,
 * legs) or a box in the bone's own frame (chest, stomach, pelvis, hands, feet).
 * The shapes sit a little inside the skin (radius at the 80th percentile of
 * the part's vertices for head and neck, 60th for the tapering limbs; boxes
 * trim 4% per side), so a shot that hits a hitbox also hits the visible body.
 * The fit is cached per geometry, so clones of one model share it.
 *
 * Each shape rides on one bone. `update()` reads the bones' world matrices
 * (as last rendered, so the hitboxes match what the player saw) and moves the
 * shapes; `raycast()` tests a ray against every shape analytically and returns
 * the nearest hit. Neither allocates.
 *
 * Zones follow the weapon catalog's damage table: head, body (neck, torso,
 * arms and hands, as in most tactical shooters) and leg (legs and feet).
 *
 * ```ts
 * const rig = HitboxRig.fromObject(characterRoot); // null if no humanoid skeleton
 * const hit = createHitboxHit();
 * if (rig && rig.raycast(ray, maxDistance, hit)) {
 *   hit.zone; hit.part; hit.distance; hit.point; hit.normal;
 * }
 * ```
 */

export type HitboxZone = "head" | "body" | "leg";

export type HitboxPart =
  | "head"
  | "neck"
  | "chest"
  | "stomach"
  | "pelvis"
  | "upperArmL"
  | "upperArmR"
  | "lowerArmL"
  | "lowerArmR"
  | "handL"
  | "handR"
  | "upperLegL"
  | "upperLegR"
  | "lowerLegL"
  | "lowerLegR"
  | "footL"
  | "footR";

/** Damage zone of each part (catalog.ts damage steps have head/body/leg). */
export const HITBOX_PART_ZONE: Record<HitboxPart, HitboxZone> = {
  head: "head",
  neck: "body",
  chest: "body",
  stomach: "body",
  pelvis: "body",
  upperArmL: "body",
  upperArmR: "body",
  lowerArmL: "body",
  lowerArmR: "body",
  handL: "body",
  handR: "body",
  upperLegL: "leg",
  upperLegR: "leg",
  lowerLegL: "leg",
  lowerLegR: "leg",
  footL: "leg",
  footR: "leg",
};

export type HitboxHit = {
  part: HitboxPart;
  zone: HitboxZone;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
};

export function createHitboxHit(): HitboxHit {
  return {
    part: "chest",
    zone: "body",
    distance: 0,
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
  };
}

/** Fit tuning: the share of a part's vertices that lie inside its shape. */
const CAPSULE_RADIUS_PERCENTILE = 0.8;
/** Limbs taper, so a lower percentile keeps the capsule inside the thin end. */
const LIMB_RADIUS_PERCENTILE = 0.6;
const CAPSULE_END_PERCENTILE = 0.005;
const BOX_LOW_PERCENTILE = 0.04;
const BOX_HIGH_PERCENTILE = 0.96;
const MIN_PART_VERTICES = 8;

type ShapeFit =
  | {
    part: HitboxPart;
    kind: "capsule";
    boneName: string;
    /** Segment ends and radius in the bone's local space. */
    a: THREE.Vector3;
    b: THREE.Vector3;
    radius: number;
  }
  | {
    part: HitboxPart;
    kind: "box";
    boneName: string;
    /** Box centre and half extents in the bone's local space (bone axes). */
    center: THREE.Vector3;
    half: THREE.Vector3;
  };

type RigFit = {
  shapes: ShapeFit[];
  /** Bounding sphere of every vertex, in the hips bone's local space. */
  boundsBone: string;
  boundsCenter: THREE.Vector3;
  boundsRadius: number;
};

/** A shape bound to a live bone, with its world-space state after update(). */
export type HitboxShape = {
  part: HitboxPart;
  zone: HitboxZone;
  kind: "capsule" | "box";
  bone: THREE.Bone;
  // capsule (local)
  localA: THREE.Vector3;
  localB: THREE.Vector3;
  localRadius: number;
  // box (local)
  localCenter: THREE.Vector3;
  half: THREE.Vector3;
  /** Shape space -> bone space: capsule (midpoint, +Y along the axis) or box centre. */
  localMatrix: THREE.Matrix4;
  /** Capsule segment length in bone units (debug drawing). */
  localLength: number;
  // world state
  worldA: THREE.Vector3;
  worldB: THREE.Vector3;
  worldRadius: number;
  /** Bone-space -> world for this frame (boxes and debug drawing). */
  boneWorld: THREE.Matrix4;
  /** World -> box space (centre at origin), boxes only. */
  worldToBox: THREE.Matrix4;
};

// ── Bone naming ──────────────────────────────────────────────

type LimbKey =
  | "shoulder"
  | "upperArm"
  | "lowerArm"
  | "hand"
  | "upperLeg"
  | "lowerLeg"
  | "foot"
  | "toe";

const LIMB_BASES: Record<string, LimbKey> = {
  shoulder: "shoulder",
  clavicle: "shoulder",
  arm: "upperArm",
  upperarm: "upperArm",
  uparm: "upperArm",
  forearm: "lowerArm",
  lowerarm: "lowerArm",
  hand: "hand",
  wrist: "hand",
  upleg: "upperLeg",
  upperleg: "upperLeg",
  thigh: "upperLeg",
  leg: "lowerLeg",
  lowerleg: "lowerLeg",
  calf: "lowerLeg",
  shin: "lowerLeg",
  foot: "foot",
  ankle: "foot",
  toebase: "toe",
  toe: "toe",
  toes: "toe",
  ball: "toe",
};

function canonicalName(name: string): string {
  return normalizeBoneName(name).toLowerCase().replace(/[^a-z0-9]/g, "");
}

function parseLimb(name: string): { side: "L" | "R"; limb: LimbKey } | null {
  const tries: Array<[string, "L" | "R"]> = [];
  if (name.startsWith("left")) tries.push([name.slice(4), "L"]);
  if (name.startsWith("right")) tries.push([name.slice(5), "R"]);
  if (name.endsWith("left")) tries.push([name.slice(0, -4), "L"]);
  if (name.endsWith("right")) tries.push([name.slice(0, -5), "R"]);
  if (name.startsWith("l")) tries.push([name.slice(1), "L"]);
  if (name.startsWith("r")) tries.push([name.slice(1), "R"]);
  if (name.endsWith("l")) tries.push([name.slice(0, -1), "L"]);
  if (name.endsWith("r")) tries.push([name.slice(0, -1), "R"]);
  for (const [base, side] of tries) {
    const limb = LIMB_BASES[base];
    if (limb) return { side, limb };
  }
  return null;
}

type Skeleton = {
  hips: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  spine: THREE.Bone[];
  limbs: Partial<Record<`${LimbKey}${"L" | "R"}`, THREE.Bone>>;
};

function resolveSkeleton(bones: THREE.Bone[]): Skeleton | null {
  let hips: THREE.Bone | null = null;
  let neck: THREE.Bone | null = null;
  let head: THREE.Bone | null = null;
  const limbs: Skeleton["limbs"] = {};
  for (const bone of bones) {
    const name = canonicalName(bone.name);
    if (!hips && (name === "hips" || name === "pelvis")) hips = bone;
    else if (!neck && (name === "neck" || name === "neck01")) neck = bone;
    else if (!head && name === "head") head = bone;
    else {
      const limb = parseLimb(name);
      if (limb) {
        const key = `${limb.limb}${limb.side}` as const;
        if (!limbs[key]) limbs[key] = bone;
      }
    }
  }
  if (!hips || !neck || !head) return null;
  // Spine chain: from the neck's parent down to (not including) the hips.
  const spine: THREE.Bone[] = [];
  let cursor = neck.parent;
  while (cursor && cursor !== hips && (cursor as THREE.Bone).isBone) {
    spine.unshift(cursor as THREE.Bone);
    cursor = cursor.parent;
  }
  if (cursor !== hips) return null;
  return { hips, neck, head, spine, limbs };
}

// ── Fitting (bind pose, once per geometry) ───────────────────

const p3 = new THREE.Vector3();
const fitCache = new WeakMap<THREE.BufferGeometry, RigFit | null>();

function percentile(sorted: Float64Array | number[], q: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))));
  return sorted[index];
}

function sortedOf(values: number[]): Float64Array {
  const array = Float64Array.from(values);
  array.sort();
  return array;
}

type BucketKey = HitboxPart;

function buildFit(meshes: THREE.SkinnedMesh[], skeleton: Skeleton): RigFit | null {
  const { hips, neck, head, spine, limbs } = skeleton;
  // Which bucket (part) each bone's vertices belong to.
  const bucketOfBone = new Map<THREE.Object3D, BucketKey>();
  const upperStart = spine.length <= 1 ? 0 : Math.max(1, Math.round(spine.length * 0.6));
  const chestBones = spine.slice(upperStart);
  const stomachBones = spine.slice(0, upperStart);
  bucketOfBone.set(hips, "pelvis");
  for (const bone of stomachBones) bucketOfBone.set(bone, "stomach");
  for (const bone of chestBones) bucketOfBone.set(bone, "chest");
  bucketOfBone.set(neck, "neck");
  bucketOfBone.set(head, "head");
  for (const side of ["L", "R"] as const) {
    const set = (key: LimbKey, part: HitboxPart) => {
      const bone = limbs[`${key}${side}`];
      if (bone) bucketOfBone.set(bone, part);
    };
    set("shoulder", "chest");
    set("upperArm", `upperArm${side}`);
    set("lowerArm", `lowerArm${side}`);
    set("hand", `hand${side}`);
    set("upperLeg", `upperLeg${side}`);
    set("lowerLeg", `lowerLeg${side}`);
    set("foot", `foot${side}`);
    set("toe", `foot${side}`);
  }

  // Bind-pose vertex positions (skeleton bind space) per bucket.
  const buckets = new Map<BucketKey, number[]>();
  const all: number[] = [];
  const bindPos = new Map<THREE.Bone, { pos: THREE.Vector3; inverse: THREE.Matrix4 }>();
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    if (!position || !skinIndex || !skinWeight) continue;
    const bones = mesh.skeleton.bones;
    const inverses = mesh.skeleton.boneInverses;
    for (let i = 0; i < bones.length; i += 1) {
      if (!bindPos.has(bones[i])) {
        const inverse = inverses[i].clone();
        const pos = new THREE.Vector3().setFromMatrixPosition(inverse.clone().invert());
        bindPos.set(bones[i], { pos, inverse });
      }
    }
    const ownerCache = new Map<number, BucketKey | null>();
    const ownerOf = (jointIndex: number): BucketKey | null => {
      const cached = ownerCache.get(jointIndex);
      if (cached !== undefined) return cached;
      let node: THREE.Object3D | null = bones[jointIndex] ?? null;
      let owner: BucketKey | null = null;
      while (node) {
        const bucket = bucketOfBone.get(node);
        if (bucket) {
          owner = bucket;
          break;
        }
        node = node.parent;
      }
      ownerCache.set(jointIndex, owner);
      return owner;
    };
    for (let i = 0; i < position.count; i += 1) {
      let bestWeight = -1;
      let bestJoint = 0;
      for (let k = 0; k < skinIndex.itemSize; k += 1) {
        const weight = skinWeight.getComponent(i, k);
        if (weight > bestWeight) {
          bestWeight = weight;
          bestJoint = skinIndex.getComponent(i, k);
        }
      }
      const owner = ownerOf(bestJoint);
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      all.push(v.x, v.y, v.z);
      if (!owner) continue;
      let list = buckets.get(owner);
      if (!list) {
        list = [];
        buckets.set(owner, list);
      }
      list.push(v.x, v.y, v.z);
    }
  }
  if (all.length === 0) return null;

  const bindOf = (bone: THREE.Bone) => bindPos.get(bone) ?? null;
  const shapes: ShapeFit[] = [];

  const fitCapsule = (
    part: HitboxPart,
    bone: THREE.Bone | undefined,
    axisFrom: THREE.Bone | undefined,
    axisTo: THREE.Bone | undefined,
    radiusPercentile = LIMB_RADIUS_PERCENTILE,
  ) => {
    const points = buckets.get(part);
    if (!bone || !axisFrom || !axisTo || !points || points.length < MIN_PART_VERTICES * 3) return;
    const boneBind = bindOf(bone);
    const from = bindOf(axisFrom);
    const to = bindOf(axisTo);
    if (!boneBind || !from || !to) return;
    const axis = new THREE.Vector3().subVectors(to.pos, from.pos);
    if (axis.lengthSq() < 1e-10) return;
    axis.normalize();
    const count = points.length / 3;
    const centroid = new THREE.Vector3();
    for (let i = 0; i < points.length; i += 3) {
      centroid.x += points[i];
      centroid.y += points[i + 1];
      centroid.z += points[i + 2];
    }
    centroid.multiplyScalar(1 / count);
    const ts: number[] = [];
    const ds: number[] = [];
    const p = new THREE.Vector3();
    for (let i = 0; i < points.length; i += 3) {
      p.set(points[i], points[i + 1], points[i + 2]).sub(centroid);
      const t = p.dot(axis);
      ts.push(t);
      ds.push(p.addScaledVector(axis, -t).length());
    }
    const sortedT = sortedOf(ts);
    const radius = percentile(sortedOf(ds), radiusPercentile);
    let t0 = percentile(sortedT, CAPSULE_END_PERCENTILE) + radius;
    let t1 = percentile(sortedT, 1 - CAPSULE_END_PERCENTILE) - radius;
    if (t1 < t0) t0 = t1 = (t0 + t1) * 0.5;
    const a = centroid.clone().addScaledVector(axis, t0).applyMatrix4(boneBind.inverse);
    const b = centroid.clone().addScaledVector(axis, t1).applyMatrix4(boneBind.inverse);
    const scale = new THREE.Vector3().setFromMatrixColumn(boneBind.inverse, 0).length();
    shapes.push({ part, kind: "capsule", boneName: bone.name, a, b, radius: radius * scale });
  };

  const fitBox = (part: HitboxPart, bone: THREE.Bone | undefined) => {
    const points = buckets.get(part);
    if (!bone || !points || points.length < MIN_PART_VERTICES * 3) return;
    const boneBind = bindOf(bone);
    if (!boneBind) return;
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    const p = new THREE.Vector3();
    for (let i = 0; i < points.length; i += 3) {
      p.set(points[i], points[i + 1], points[i + 2]).applyMatrix4(boneBind.inverse);
      xs.push(p.x);
      ys.push(p.y);
      zs.push(p.z);
    }
    const lo = new THREE.Vector3();
    const hi = new THREE.Vector3();
    const sx = sortedOf(xs);
    const sy = sortedOf(ys);
    const sz = sortedOf(zs);
    lo.set(percentile(sx, BOX_LOW_PERCENTILE), percentile(sy, BOX_LOW_PERCENTILE), percentile(sz, BOX_LOW_PERCENTILE));
    hi.set(percentile(sx, BOX_HIGH_PERCENTILE), percentile(sy, BOX_HIGH_PERCENTILE), percentile(sz, BOX_HIGH_PERCENTILE));
    shapes.push({
      part,
      kind: "box",
      boneName: bone.name,
      center: lo.clone().add(hi).multiplyScalar(0.5),
      half: hi.clone().sub(lo).multiplyScalar(0.5),
    });
  };

  fitCapsule("head", head, neck, head, CAPSULE_RADIUS_PERCENTILE);
  fitCapsule("neck", neck, neck, head, CAPSULE_RADIUS_PERCENTILE);
  fitBox("chest", spine[spine.length - 1] ?? neck);
  fitBox("stomach", stomachBones[stomachBones.length - 1]);
  fitBox("pelvis", hips);
  for (const side of ["L", "R"] as const) {
    const upperArm = limbs[`upperArm${side}`];
    const lowerArm = limbs[`lowerArm${side}`];
    const hand = limbs[`hand${side}`];
    const upperLeg = limbs[`upperLeg${side}`];
    const lowerLeg = limbs[`lowerLeg${side}`];
    const foot = limbs[`foot${side}`];
    fitCapsule(`upperArm${side}`, upperArm, upperArm, lowerArm);
    fitCapsule(`lowerArm${side}`, lowerArm, lowerArm, hand);
    fitBox(`hand${side}`, hand);
    fitCapsule(`upperLeg${side}`, upperLeg, upperLeg, lowerLeg);
    fitCapsule(`lowerLeg${side}`, lowerLeg, lowerLeg, foot);
    fitBox(`foot${side}`, foot);
  }
  if (shapes.length === 0) return null;

  // Whole-body bounding sphere in the hips' local space (broad phase).
  const hipsBind = bindOf(hips);
  if (!hipsBind) return null;
  const box = new THREE.Box3();
  for (let i = 0; i < all.length; i += 3) {
    box.expandByPoint(p3.set(all[i], all[i + 1], all[i + 2]).applyMatrix4(hipsBind.inverse));
  }
  const boundsCenter = box.getCenter(new THREE.Vector3());
  const boundsRadius = box.getSize(new THREE.Vector3()).length() * 0.5;
  return { shapes, boundsBone: hips.name, boundsCenter, boundsRadius };
}

// ── Runtime ──────────────────────────────────────────────────

const _m = new THREE.Matrix4();
const _pre = new THREE.Matrix4();
const _center = new THREE.Vector3();
const _ba = new THREE.Vector3();
const _oa = new THREE.Vector3();
const _oc = new THREE.Vector3();
const _q = new THREE.Vector3();
const _lo = new THREE.Vector3();
const _ld = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

function matrixScale(matrix: THREE.Matrix4): number {
  const e = matrix.elements;
  return Math.cbrt(
    Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]) * Math.hypot(e[8], e[9], e[10]),
  );
}

/** Ray vs sphere: entry distance, or -1. `dir` is unit length. */
function raySphere(origin: THREE.Vector3, dir: THREE.Vector3, center: THREE.Vector3, radius: number): number {
  _oc.subVectors(origin, center);
  const b = _oc.dot(dir);
  const c = _oc.lengthSq() - radius * radius;
  const h = b * b - c;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : (c <= 0 ? 0 : -1);
}

/** Ray vs capsule (segment a-b, radius r): entry distance, or -1. `dir` is unit length. */
export function rayCapsule(origin: THREE.Vector3, dir: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number): number {
  let best = -1;
  _ba.subVectors(b, a);
  _oa.subVectors(origin, a);
  const baba = _ba.dot(_ba);
  if (baba > 1e-12) {
    const bard = _ba.dot(dir);
    const baoa = _ba.dot(_oa);
    const rdoa = dir.dot(_oa);
    const oaoa = _oa.dot(_oa);
    const qa = baba - bard * bard;
    if (qa > 1e-12) {
      const qb = baba * rdoa - baoa * bard;
      const qc = baba * oaoa - baoa * baoa - r * r * baba;
      const h = qb * qb - qa * qc;
      if (h >= 0) {
        const t = (-qb - Math.sqrt(h)) / qa;
        const y = baoa + t * bard;
        if (t >= 0 && y > 0 && y < baba) best = t;
      }
    }
  }
  const ta = raySphere(origin, dir, a, r);
  if (ta >= 0 && (best < 0 || ta < best)) best = ta;
  if (baba > 1e-12) {
    const tb = raySphere(origin, dir, b, r);
    if (tb >= 0 && (best < 0 || tb < best)) best = tb;
  }
  return best;
}

let _boxFace = 0;
/** Ray vs unit-centred box (half extents) in box space; `dir` need not be unit. Entry t or -1. */
function rayBoxLocal(origin: THREE.Vector3, dir: THREE.Vector3, half: THREE.Vector3): number {
  let tmin = -Infinity;
  let tmax = Infinity;
  let face = 0;
  for (let axis = 0; axis < 3; axis += 1) {
    const o = axis === 0 ? origin.x : axis === 1 ? origin.y : origin.z;
    const d = axis === 0 ? dir.x : axis === 1 ? dir.y : dir.z;
    const h = axis === 0 ? half.x : axis === 1 ? half.y : half.z;
    if (Math.abs(d) < 1e-12) {
      if (o < -h || o > h) return -1;
      continue;
    }
    let t1 = (-h - o) / d;
    let t2 = (h - o) / d;
    let sign = -1;
    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      face = (axis + 1) * sign;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  _boxFace = face;
  return tmin >= 0 ? tmin : 0;
}

export class HitboxRig {
  readonly shapes: HitboxShape[];
  /** The skinned mesh whose bind matrices place the bones in world space. */
  private readonly mesh: THREE.SkinnedMesh;
  private readonly boundsBone: THREE.Bone;
  private readonly boundsCenter: THREE.Vector3;
  private readonly boundsRadius: number;
  readonly worldBoundsCenter = new THREE.Vector3();
  worldBoundsRadius = 0;

  private constructor(mesh: THREE.SkinnedMesh, fit: RigFit, bonesByName: Map<string, THREE.Bone>) {
    this.mesh = mesh;
    this.boundsBone = bonesByName.get(fit.boundsBone)!;
    this.boundsCenter = fit.boundsCenter;
    this.boundsRadius = fit.boundsRadius;
    this.shapes = [];
    for (const shape of fit.shapes) {
      const bone = bonesByName.get(shape.boneName);
      if (!bone) continue;
      const localMatrix = new THREE.Matrix4();
      let localLength = 0;
      if (shape.kind === "capsule") {
        _center.addVectors(shape.a, shape.b).multiplyScalar(0.5);
        _ba.subVectors(shape.b, shape.a);
        localLength = _ba.length();
        if (localLength > 1e-9) _quat.setFromUnitVectors(_up, _ba.normalize());
        else _quat.identity();
        localMatrix.compose(_center, _quat, _one);
      } else {
        localMatrix.makeTranslation(shape.center.x, shape.center.y, shape.center.z);
      }
      this.shapes.push({
        part: shape.part,
        zone: HITBOX_PART_ZONE[shape.part],
        kind: shape.kind,
        bone,
        localA: shape.kind === "capsule" ? shape.a : new THREE.Vector3(),
        localB: shape.kind === "capsule" ? shape.b : new THREE.Vector3(),
        localRadius: shape.kind === "capsule" ? shape.radius : 0,
        localCenter: shape.kind === "box" ? shape.center : new THREE.Vector3(),
        half: shape.kind === "box" ? shape.half : new THREE.Vector3(),
        localMatrix,
        localLength,
        worldA: new THREE.Vector3(),
        worldB: new THREE.Vector3(),
        worldRadius: 0,
        boneWorld: new THREE.Matrix4(),
        worldToBox: new THREE.Matrix4(),
      });
    }
  }

  /**
   * Builds the rig for a character: the first skinned mesh's skeleton (all of
   * the character's skinned meshes count for the fit). Null when there is no
   * skinned mesh or no hips/neck/head bones.
   */
  static fromObject(root: THREE.Object3D): HitboxRig | null {
    const meshes: THREE.SkinnedMesh[] = [];
    root.traverse((child) => {
      if ((child as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(child as THREE.SkinnedMesh);
    });
    if (meshes.length === 0) return null;
    const skeleton = resolveSkeleton(meshes[0].skeleton.bones);
    if (!skeleton) return null;
    const sameSkeleton = meshes.filter((mesh) => mesh.skeleton.bones.includes(skeleton.hips));
    const key = sameSkeleton[0].geometry;
    let fit = fitCache.get(key);
    if (fit === undefined) {
      fit = buildFit(sameSkeleton, skeleton);
      fitCache.set(key, fit);
    }
    if (!fit) return null;
    const bonesByName = new Map<string, THREE.Bone>();
    for (const bone of meshes[0].skeleton.bones) {
      if (!bonesByName.has(bone.name)) bonesByName.set(bone.name, bone);
    }
    if (!bonesByName.has(fit.boundsBone)) return null;
    return new HitboxRig(sameSkeleton[0], fit, bonesByName);
  }

  private boneToWorld(bone: THREE.Bone, out: THREE.Matrix4): THREE.Matrix4 {
    return out.multiplyMatrices(_pre, bone.matrixWorld);
  }

  private updatePre() {
    // world = meshWorld * bindMatrixInverse * boneWorld * (boneInverse * bindMatrix * v)
    _pre.multiplyMatrices(this.mesh.matrixWorld, this.mesh.bindMatrixInverse);
  }

  /** Broad phase: moves only the whole-body sphere. Returns its world radius. */
  updateBounds(): void {
    this.updatePre();
    this.boneToWorld(this.boundsBone, _m);
    this.worldBoundsCenter.copy(this.boundsCenter).applyMatrix4(_m);
    this.worldBoundsRadius = this.boundsRadius * matrixScale(_m);
  }

  /** Moves every shape to the bones' current world matrices. */
  update(): void {
    this.updateBounds();
    for (const shape of this.shapes) {
      this.boneToWorld(shape.bone, shape.boneWorld);
      if (shape.kind === "capsule") {
        shape.worldA.copy(shape.localA).applyMatrix4(shape.boneWorld);
        shape.worldB.copy(shape.localB).applyMatrix4(shape.boneWorld);
        shape.worldRadius = shape.localRadius * matrixScale(shape.boneWorld);
      } else {
        shape.worldToBox.multiplyMatrices(shape.boneWorld, shape.localMatrix).invert();
      }
    }
  }

  /**
   * Nearest shape hit along the ray within maxDistance (ray direction must be
   * unit length). Updates the rig first unless `skipUpdate`. Writes `out` and
   * returns true on a hit.
   */
  raycast(ray: THREE.Ray, maxDistance: number, out: HitboxHit, skipUpdate = false): boolean {
    if (!skipUpdate) {
      this.updateBounds();
      if (raySphere(ray.origin, ray.direction, this.worldBoundsCenter, this.worldBoundsRadius) < 0) return false;
      this.update();
    }
    let bestT = maxDistance;
    let best: HitboxShape | null = null;
    let bestFace = 0;
    for (const shape of this.shapes) {
      let t: number;
      if (shape.kind === "capsule") {
        t = rayCapsule(ray.origin, ray.direction, shape.worldA, shape.worldB, shape.worldRadius);
      } else {
        _lo.copy(ray.origin).applyMatrix4(shape.worldToBox);
        // Linear part only, not normalised: t along the box-space ray is the world t.
        _ld.copy(ray.direction).applyMatrix3(_normalMatrix.setFromMatrix4(shape.worldToBox));
        t = rayBoxLocal(_lo, _ld, shape.half);
      }
      if (t >= 0 && t <= bestT) {
        bestT = t;
        best = shape;
        bestFace = _boxFace;
      }
    }
    if (!best) return false;
    out.part = best.part;
    out.zone = best.zone;
    out.distance = bestT;
    out.point.copy(ray.direction).multiplyScalar(bestT).add(ray.origin);
    if (best.kind === "capsule") {
      _ba.subVectors(best.worldB, best.worldA);
      const len2 = _ba.lengthSq();
      const s = len2 > 1e-12
        ? THREE.MathUtils.clamp(_q.subVectors(out.point, best.worldA).dot(_ba) / len2, 0, 1)
        : 0;
      _q.copy(best.worldA).addScaledVector(_ba, s);
      out.normal.subVectors(out.point, _q).normalize();
    } else {
      const axis = Math.abs(bestFace) - 1;
      out.normal.set(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0)
        .multiplyScalar(bestFace < 0 ? -1 : 1);
      _m.multiplyMatrices(best.boneWorld, best.localMatrix);
      out.normal.applyMatrix3(_normalMatrix.getNormalMatrix(_m)).normalize();
    }
    if (out.normal.dot(ray.direction) > 0) out.normal.negate();
    return true;
  }

  /** World-space centre of a part (for tests and tools); false if the part is missing. */
  getPartCenter(part: HitboxPart, out: THREE.Vector3): boolean {
    this.update();
    for (const shape of this.shapes) {
      if (shape.part !== part) continue;
      if (shape.kind === "capsule") out.addVectors(shape.worldA, shape.worldB).multiplyScalar(0.5);
      else out.copy(shape.localCenter).applyMatrix4(shape.boneWorld);
      return true;
    }
    return false;
  }
}
