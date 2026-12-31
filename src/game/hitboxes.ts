import * as THREE from "three";
import savedFits from "./hitbox-fits.json";
import { normalizeBoneName } from "./scene/CharacterModel";

/**
 * Pose-following hitboxes for any skinned humanoid.
 *
 * In the game no bullet and no fist asks them: those meet the drawn triangles
 * (scene/runtime/drawn-body.ts), because the corners of the boxes stand up to
 * 11 cm beside a round trunk. They give a body its bounds, its outline for the
 * aim assist and the part each bone belongs to, and `raycast` is the coarse test
 * for a body whose triangles are not there.
 *
 * `HitboxRig.fromObject(root)` finds the skeleton, works out which bone is
 * which from the bone names (Mixamo, gt_rig, Unreal and most `left/right`,
 * `_l/_r` styles), and fits shapes per body part to the mesh in its bind
 * pose, from the vertices each bone mostly drives: two overlapping ellipsoids
 * for the head (jaw and face, skull; so the back, top, sides and chin are all
 * covered), a capsule for the neck, two capsules per limb part (each over half
 * its length with its own radius and centre line, as limbs taper), and boxes
 * in the bone's own frame for the chest, stomach, pelvis, hands and feet.
 * Sizes come from vertex percentiles (head: 1st-99th extents, grown 3%; limb
 * radii: 85th; boxes: 4th-96th, the stomach a little longer so the trunk has no
 * gap in any pose), measured against the drawn mesh with the dev
 * coverage check (`__hitboxDebug.coverage`, scene/hitbox-coverage.ts). The
 * fit is cached per geometry, so clones of one model share it.
 *
 * The game's own two bodies wear loose clothes, and these shapes must not grow
 * with cloth. They are therefore measured once on the bodies
 * under the clothes (`scripts/characters/measure-hitboxes.mjs`) and kept in
 * `hitbox-fits.json`; any other humanoid is measured as it comes.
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

/** What one aims at on a body, upright in the world: a box from the chest to the hips, and a round head. */
export type BodyOutline = {
  /** Middle of the box, and half its width as seen from the asker's side and half its height. */
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  halfHeight: number;
  headX: number;
  headY: number;
  headZ: number;
  headRadius: number;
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
const NECK_RADIUS_PERCENTILE = 0.8;
/** Limb capsules: radius percentile of each slice, and slices per limb part (they taper). */
const LIMB_RADIUS_PERCENTILE = 0.85;
const LIMB_SEGMENTS = 2;
/** Head ellipsoid: semi-axes from the 1st-99th percentile extents, grown a little for the corners. */
const HEAD_EXTENT_PERCENTILE = 0.01;
const HEAD_ELLIPSOID_GROW = 1.03;
/**
 * The head as two overlapping ellipsoids by height (neck -> head axis): jaw
 * and face below, skull above, so the chin and the back of the skull are both
 * inside without one big ellipsoid bulging over the neck.
 */
const HEAD_SLICES: ReadonlyArray<readonly [number, number]> = [[0, 0.5], [0.35, 1]];
const CAPSULE_END_PERCENTILE = 0.005;
const BOX_LOW_PERCENTILE = 0.04;
/**
 * How far the stomach box reaches into the chest and the pelvis, in metres:
 * the boxes only touch in the bind pose, and a straight back pulls them apart.
 * The stomach is the narrowest of the three, so the outline stays as it is.
 */
const TRUNK_OVERLAP = 0.05;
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
    /** A box, or the ellipsoid inside that box (head). */
    kind: "box" | "ellipsoid";
    boneName: string;
    /** Centre, axes and half extents (ellipsoid: semi-axes) in the bone's local space. */
    center: THREE.Vector3;
    rotation: THREE.Quaternion;
    half: THREE.Vector3;
  };

type RigFit = {
  shapes: ShapeFit[];
  /** Bounding sphere of every vertex, in the hips bone's local space. */
  boundsBone: string;
  boundsCenter: THREE.Vector3;
  boundsRadius: number;
  /** Bone name -> part whose vertices it drives (tools: which part a mesh triangle is). */
  boneParts: Array<[string, HitboxPart]>;
};

/** A shape bound to a live bone, with its world-space state after update(). */
export type HitboxShape = {
  part: HitboxPart;
  zone: HitboxZone;
  kind: "capsule" | "box" | "ellipsoid";
  bone: THREE.Bone;
  // capsule (local)
  localA: THREE.Vector3;
  localB: THREE.Vector3;
  localRadius: number;
  // box and ellipsoid (local)
  localCenter: THREE.Vector3;
  half: THREE.Vector3;
  /**
   * Shape space -> bone space: capsule (midpoint, +Y along the axis), box
   * (centre) or ellipsoid (centre, scaled so the ellipsoid is the unit sphere).
   */
  localMatrix: THREE.Matrix4;
  /** Capsule segment length in bone units (debug drawing). */
  localLength: number;
  // world state
  worldA: THREE.Vector3;
  worldB: THREE.Vector3;
  worldRadius: number;
  /** Bone-space -> world for this frame (boxes and debug drawing). */
  boneWorld: THREE.Matrix4;
  /** World -> shape space (centre at origin), boxes and ellipsoids. */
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

/**
 * Principal axes of a point cloud (flat xyz list) as a rotation whose x, y, z
 * columns are the axes (Jacobi eigen-decomposition of the covariance).
 */
function principalAxes(xyz: number[]): THREE.Quaternion {
  const n = xyz.length / 3;
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (let i = 0; i < xyz.length; i += 3) {
    mx += xyz[i];
    my += xyz[i + 1];
    mz += xyz[i + 2];
  }
  mx /= n;
  my /= n;
  mz /= n;
  const a = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < xyz.length; i += 3) {
    const d = [xyz[i] - mx, xyz[i + 1] - my, xyz[i + 2] - mz];
    for (let r = 0; r < 3; r += 1) for (let c = 0; c < 3; c += 1) a[r][c] += d[r] * d[c];
  }
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 32; sweep += 1) {
    let off = 0;
    for (let p = 0; p < 2; p += 1) {
      for (let q = p + 1; q < 3; q += 1) {
        off += Math.abs(a[p][q]);
        if (Math.abs(a[p][q]) < 1e-14) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < 3; k += 1) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < 3; k += 1) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < 3; k += 1) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
    if (off < 1e-12) break;
  }
  const x = new THREE.Vector3(v[0][0], v[1][0], v[2][0]).normalize();
  const y = new THREE.Vector3(v[0][1], v[1][1], v[2][1]).normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** One shape of `hitbox-fits.json`: numbers in the bone's local space. */
type SavedShape = { part: string; kind: string; boneName: string; radius?: number } & Partial<Record<"a" | "b" | "center" | "rotation" | "half", number[]>>;

/** The shapes measured on this body without its clothes, or null for a body we have none of. */
function savedShapes(meshes: THREE.SkinnedMesh[]): ShapeFit[] | null {
  const fits: Record<string, SavedShape[]> = savedFits;
  const name = Object.keys(fits).find((key) => meshes.some((mesh) => mesh.name.startsWith(key) || mesh.parent?.name.startsWith(key)));
  if (!name) return null;
  const vector = (values: number[] = []) => new THREE.Vector3().fromArray(values);
  return fits[name].map((shape) => (shape.kind === "capsule"
    ? { part: shape.part as HitboxPart, kind: "capsule", boneName: shape.boneName, a: vector(shape.a), b: vector(shape.b), radius: shape.radius ?? 0 }
    : {
      part: shape.part as HitboxPart,
      kind: shape.kind as "box" | "ellipsoid",
      boneName: shape.boneName,
      center: vector(shape.center),
      rotation: new THREE.Quaternion().fromArray(shape.rotation ?? [0, 0, 0, 1]),
      half: vector(shape.half),
    }));
}

function buildFit(meshes: THREE.SkinnedMesh[], skeleton: Skeleton, saved: ShapeFit[] | null): RigFit | null {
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

  /**
   * Capsules along the axisFrom -> axisTo direction through the part's
   * vertices: `segments` capsules over consecutive slices of the part's
   * length (limbs taper, so each slice gets its own radius and centre line).
   */
  const fitCapsule = (
    part: HitboxPart,
    bone: THREE.Bone | undefined,
    axisFrom: THREE.Bone | undefined,
    axisTo: THREE.Bone | undefined,
    radiusPercentile: number,
    segments = 1,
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
    const ts = new Float64Array(count);
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i += 1) {
      ts[i] = p.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]).dot(axis);
    }
    const sortedT = Float64Array.from(ts).sort();
    const tMin = percentile(sortedT, CAPSULE_END_PERCENTILE);
    const tMax = percentile(sortedT, 1 - CAPSULE_END_PERCENTILE);
    const scale = new THREE.Vector3().setFromMatrixColumn(boneBind.inverse, 0).length();
    const centroid = new THREE.Vector3();
    for (let k = 0; k < segments; k += 1) {
      const lo = tMin + ((tMax - tMin) * k) / segments;
      const hi = tMin + ((tMax - tMin) * (k + 1)) / segments;
      // The slice's own centre line (a calf sits behind the shin bone).
      centroid.set(0, 0, 0);
      let n = 0;
      for (let i = 0; i < count; i += 1) {
        if (ts[i] < lo || ts[i] > hi) continue;
        centroid.x += points[i * 3];
        centroid.y += points[i * 3 + 1];
        centroid.z += points[i * 3 + 2];
        n += 1;
      }
      if (n < MIN_PART_VERTICES) continue;
      centroid.multiplyScalar(1 / n);
      const tc = centroid.dot(axis);
      const ds: number[] = [];
      for (let i = 0; i < count; i += 1) {
        if (ts[i] < lo || ts[i] > hi) continue;
        p.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]).sub(centroid);
        ds.push(p.addScaledVector(axis, -p.dot(axis)).length());
      }
      const radius = percentile(sortedOf(ds), radiusPercentile);
      // Outer ends pull in by the radius so the round cap ends at the skin;
      // inner ends meet the next slice.
      let t0 = k === 0 ? lo + radius : lo;
      let t1 = k === segments - 1 ? hi - radius : hi;
      if (t1 < t0) t0 = t1 = (t0 + t1) * 0.5;
      const a = centroid.clone().addScaledVector(axis, t0 - tc).applyMatrix4(boneBind.inverse);
      const b = centroid.clone().addScaledVector(axis, t1 - tc).applyMatrix4(boneBind.inverse);
      shapes.push({ part, kind: "capsule", boneName: bone.name, a, b, radius: radius * scale });
    }
  };

  /**
   * A box (or the ellipsoid in it) over the part's vertices, in the bone's
   * axes, or in the vertices' principal axes with `principal` (a head leans:
   * its long axis runs from the chin to the back of the skull).
   */
  const fitBox = (
    part: HitboxPart,
    bone: THREE.Bone | undefined,
    kind: "box" | "ellipsoid" = "box",
    lowPercentile = BOX_LOW_PERCENTILE,
    grow = 1,
    principal = false,
    /** Only the vertices between these fractions of the part's length along `axis` (bind space). */
    slice: { axis: THREE.Vector3; from: number; to: number } | null = null,
    /** Metres added at both ends of the box's axis closest to `along` (bind space). */
    overlap: { along: THREE.Vector3; by: number } | null = null,
  ) => {
    const points = buckets.get(part);
    if (!bone || !points || points.length < MIN_PART_VERTICES * 3) return;
    const boneBind = bindOf(bone);
    if (!boneBind) return;
    let tLo = -Infinity;
    let tHi = Infinity;
    const p = new THREE.Vector3();
    if (slice) {
      const ts: number[] = [];
      for (let i = 0; i < points.length; i += 3) ts.push(p.set(points[i], points[i + 1], points[i + 2]).dot(slice.axis));
      const sorted = sortedOf(ts);
      const t0 = percentile(sorted, CAPSULE_END_PERCENTILE);
      const t1 = percentile(sorted, 1 - CAPSULE_END_PERCENTILE);
      tLo = slice.from <= 0 ? -Infinity : t0 + (t1 - t0) * slice.from;
      tHi = slice.to >= 1 ? Infinity : t0 + (t1 - t0) * slice.to;
    }
    const local: number[] = [];
    for (let i = 0; i < points.length; i += 3) {
      p.set(points[i], points[i + 1], points[i + 2]);
      if (slice) {
        const t = p.dot(slice.axis);
        if (t < tLo || t > tHi) continue;
      }
      p.applyMatrix4(boneBind.inverse);
      local.push(p.x, p.y, p.z);
    }
    if (local.length < MIN_PART_VERTICES * 3) return;
    const rotation = principal ? principalAxes(local) : new THREE.Quaternion();
    const toAxes = rotation.clone().invert();
    const xs: number[] = [];
    const ys: number[] = [];
    const zs: number[] = [];
    for (let i = 0; i < local.length; i += 3) {
      p.set(local[i], local[i + 1], local[i + 2]).applyQuaternion(toAxes);
      xs.push(p.x);
      ys.push(p.y);
      zs.push(p.z);
    }
    const lo = new THREE.Vector3();
    const hi = new THREE.Vector3();
    const sx = sortedOf(xs);
    const sy = sortedOf(ys);
    const sz = sortedOf(zs);
    const highPercentile = 1 - lowPercentile;
    lo.set(percentile(sx, lowPercentile), percentile(sy, lowPercentile), percentile(sz, lowPercentile));
    hi.set(percentile(sx, highPercentile), percentile(sy, highPercentile), percentile(sz, highPercentile));
    if (overlap) {
      p.copy(overlap.along).transformDirection(boneBind.inverse).applyQuaternion(toAxes);
      const [x, y, z] = [Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)];
      const axis = x > y && x > z ? 0 : y > z ? 1 : 2;
      const by = overlap.by * new THREE.Vector3().setFromMatrixColumn(boneBind.inverse, 0).length();
      lo.setComponent(axis, lo.getComponent(axis) - by);
      hi.setComponent(axis, hi.getComponent(axis) + by);
    }
    shapes.push({
      part,
      kind,
      boneName: bone.name,
      center: lo.clone().add(hi).multiplyScalar(0.5).applyQuaternion(rotation),
      rotation,
      half: hi.clone().sub(lo).multiplyScalar(0.5 * grow),
    });
  };

  // The head is close to an ellipsoid: one over its whole extent covers the
  // face, the back and the top without the corners a box would add.
  const neckBind = bindOf(neck);
  const headBind = bindOf(head);
  if (neckBind && headBind) {
    const up = new THREE.Vector3().subVectors(headBind.pos, neckBind.pos).normalize();
    for (const [from, to] of HEAD_SLICES) {
      fitBox("head", head, "ellipsoid", HEAD_EXTENT_PERCENTILE, HEAD_ELLIPSOID_GROW, false, { axis: up, from, to });
    }
  }
  fitCapsule("neck", neck, neck, head, NECK_RADIUS_PERCENTILE);
  fitBox("chest", spine[spine.length - 1] ?? neck);
  const hipsAt = bindOf(hips);
  fitBox(
    "stomach",
    stomachBones[stomachBones.length - 1],
    "box",
    BOX_LOW_PERCENTILE,
    1,
    false,
    null,
    hipsAt && neckBind ? { along: new THREE.Vector3().subVectors(neckBind.pos, hipsAt.pos).normalize(), by: TRUNK_OVERLAP } : null,
  );
  fitBox("pelvis", hips);
  for (const side of ["L", "R"] as const) {
    const upperArm = limbs[`upperArm${side}`];
    const lowerArm = limbs[`lowerArm${side}`];
    const hand = limbs[`hand${side}`];
    const upperLeg = limbs[`upperLeg${side}`];
    const lowerLeg = limbs[`lowerLeg${side}`];
    const foot = limbs[`foot${side}`];
    fitCapsule(`upperArm${side}`, upperArm, upperArm, lowerArm, LIMB_RADIUS_PERCENTILE, LIMB_SEGMENTS);
    fitCapsule(`lowerArm${side}`, lowerArm, lowerArm, hand, LIMB_RADIUS_PERCENTILE, LIMB_SEGMENTS);
    fitBox(`hand${side}`, hand);
    fitCapsule(`upperLeg${side}`, upperLeg, upperLeg, lowerLeg, LIMB_RADIUS_PERCENTILE, LIMB_SEGMENTS);
    fitCapsule(`lowerLeg${side}`, lowerLeg, lowerLeg, foot, LIMB_RADIUS_PERCENTILE, LIMB_SEGMENTS);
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
  const boneParts: Array<[string, HitboxPart]> = [];
  for (const [bone, part] of bucketOfBone) boneParts.push([bone.name, part]);
  return { shapes: saved ?? shapes, boundsBone: hips.name, boundsCenter, boundsRadius, boneParts };
}

/** The shapes of `hitbox-fits.json`, measured on a body without its clothes. For the script that writes the file. */
export function measureHitboxes(root: THREE.Object3D): SavedShape[] {
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(child as THREE.SkinnedMesh);
  });
  const skeleton = meshes.length > 0 ? resolveSkeleton(meshes[0].skeleton.bones) : null;
  const fit = skeleton && buildFit(meshes, skeleton, null);
  const short = (values: number[]) => values.map((value) => Number(value.toFixed(5)));
  return (fit?.shapes ?? []).map((shape) => (shape.kind === "capsule"
    ? { part: shape.part, kind: shape.kind, boneName: shape.boneName, a: short(shape.a.toArray()), b: short(shape.b.toArray()), radius: short([shape.radius])[0] }
    : {
      part: shape.part,
      kind: shape.kind,
      boneName: shape.boneName,
      center: short(shape.center.toArray()),
      rotation: short(shape.rotation.toArray()),
      half: short(shape.half.toArray()),
    }));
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
    // Starts inside: a swinging arm can close over the place a bullet flies on from.
    const along = Math.min(Math.max(baoa / baba, 0), 1);
    if (oaoa - 2 * along * baoa + along * along * baba <= r * r) return 0;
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

/** Ray vs unit sphere at the origin; `dir` need not be unit (t is in its units). Entry t or -1. */
function rayUnitSphere(origin: THREE.Vector3, dir: THREE.Vector3): number {
  const a = dir.dot(dir);
  const b = origin.dot(dir);
  const c = origin.dot(origin) - 1;
  const h = b * b - a * c;
  if (h < 0 || a < 1e-12) return -1;
  const t = (-b - Math.sqrt(h)) / a;
  if (t >= 0) return t;
  return c <= 0 ? 0 : -1;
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
  private readonly partByBone = new Map<THREE.Object3D, HitboxPart>();
  private readonly outlineShapes: readonly HitboxShape[];

  private constructor(mesh: THREE.SkinnedMesh, fit: RigFit, bonesByName: Map<string, THREE.Bone>) {
    this.mesh = mesh;
    this.boundsBone = bonesByName.get(fit.boundsBone)!;
    this.boundsCenter = fit.boundsCenter;
    this.boundsRadius = fit.boundsRadius;
    for (const [name, part] of fit.boneParts) {
      const bone = bonesByName.get(name);
      if (bone) this.partByBone.set(bone, part);
    }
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
      } else if (shape.kind === "box") {
        localMatrix.compose(shape.center, shape.rotation, _one);
      } else {
        localMatrix.compose(shape.center, shape.rotation, shape.half);
      }
      this.shapes.push({
        part: shape.part,
        zone: HITBOX_PART_ZONE[shape.part],
        kind: shape.kind,
        bone,
        localA: shape.kind === "capsule" ? shape.a : new THREE.Vector3(),
        localB: shape.kind === "capsule" ? shape.b : new THREE.Vector3(),
        localRadius: shape.kind === "capsule" ? shape.radius : 0,
        localCenter: shape.kind === "capsule" ? new THREE.Vector3() : shape.center,
        half: shape.kind === "capsule" ? new THREE.Vector3() : shape.half,
        localMatrix,
        localLength,
        worldA: new THREE.Vector3(),
        worldB: new THREE.Vector3(),
        worldRadius: 0,
        boneWorld: new THREE.Matrix4(),
        worldToBox: new THREE.Matrix4(),
      });
    }
    this.outlineShapes = this.shapes.filter(({ part }) => part === "head" || part === "chest" || part === "pelvis");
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
      fit = buildFit(sameSkeleton, skeleton, savedShapes(sameSkeleton));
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

  /** The sphere outside which `raycast` meets nothing, in the world. */
  getWorldBounds(out: THREE.Sphere): THREE.Sphere {
    this.updateBounds();
    out.center.copy(this.worldBoundsCenter);
    out.radius = this.worldBoundsRadius;
    return out;
  }

  /**
   * A sphere around the whole character in its posed state, in the skinned
   * meshes' local space (what three.js culls with). It follows the hips, and
   * its radius is half the diagonal of the arms-out bind pose, so with `pad`
   * (local units) it holds every pose of the clips.
   */
  getMeshBounds(out: THREE.Sphere, pad: number): THREE.Sphere {
    _m.multiplyMatrices(this.mesh.bindMatrixInverse, this.boundsBone.matrixWorld);
    out.center.copy(this.boundsCenter).applyMatrix4(_m);
    out.radius = this.boundsRadius * matrixScale(_m) + pad;
    return out;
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
   * The outline of the body as last drawn, for the aim assist: reads the bones and
   * changes nothing. `sideX`, `sideZ`: to the side of who looks, length 1. False
   * when a part is missing.
   */
  getOutline(sideX: number, sideZ: number, out: BodyOutline): boolean {
    this.updatePre();
    let heads = 0;
    let trunk = 0;
    let low = Infinity;
    let high = -Infinity;
    let headLow = Infinity;
    let headHigh = -Infinity;
    let headWide = 0;
    out.x = out.z = out.headX = out.headZ = out.halfWidth = 0;
    for (const { part, bone, localMatrix, half } of this.outlineShapes) {
      this.boneToWorld(bone, _m);
      const e = _m.multiply(localMatrix).elements;
      if (part === "head") {
        // The axes of an ellipsoid already have their lengths.
        const up = Math.hypot(e[1], e[5], e[9]);
        headLow = Math.min(headLow, e[13] - up);
        headHigh = Math.max(headHigh, e[13] + up);
        headWide = Math.max(headWide, Math.hypot(e[0] * sideX + e[2] * sideZ, e[4] * sideX + e[6] * sideZ, e[8] * sideX + e[10] * sideZ));
        out.headX += e[12];
        out.headZ += e[14];
        heads += 1;
        continue;
      }
      const up = Math.abs(e[1]) * half.x + Math.abs(e[5]) * half.y + Math.abs(e[9]) * half.z;
      low = Math.min(low, e[13] - up);
      high = Math.max(high, e[13] + up);
      out.x += e[12];
      out.z += e[14];
      trunk += 1;
      if (part !== "chest") continue;
      out.halfWidth = Math.abs(e[0] * sideX + e[2] * sideZ) * half.x +
        Math.abs(e[4] * sideX + e[6] * sideZ) * half.y + Math.abs(e[8] * sideX + e[10] * sideZ) * half.z;
    }
    if (heads === 0 || trunk < 2) return false;
    out.x /= trunk;
    out.z /= trunk;
    out.y = (low + high) / 2;
    out.halfHeight = (high - low) / 2;
    out.headX /= heads;
    out.headZ /= heads;
    out.headY = (headLow + headHigh) / 2;
    out.headRadius = ((headHigh - headLow) / 2 + headWide) / 2;
    return true;
  }

  /**
   * Nearest shape hit along the ray within maxDistance (ray direction must be
   * unit length). Updates the rig first unless `skipUpdate`. Writes `out` and
   * returns true on a hit.
   */
  raycast(ray: THREE.Ray, maxDistance: number, out: HitboxHit, skipUpdate = false): boolean {
    if (!skipUpdate) {
      this.updateBounds();
      const reach = raySphere(ray.origin, ray.direction, this.worldBoundsCenter, this.worldBoundsRadius);
      if (reach < 0 || reach > maxDistance) return false;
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
        // Linear part only, not normalised: t along the shape-space ray is the world t.
        _ld.copy(ray.direction).applyMatrix3(_normalMatrix.setFromMatrix4(shape.worldToBox));
        t = shape.kind === "box" ? rayBoxLocal(_lo, _ld, shape.half) : rayUnitSphere(_lo, _ld);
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
    } else if (best.kind === "ellipsoid") {
      // Unit-sphere normal, back to world by the inverse transpose.
      _lo.copy(out.point).applyMatrix4(best.worldToBox);
      _normalMatrix.setFromMatrix4(best.worldToBox).transpose();
      out.normal.copy(_lo).applyMatrix3(_normalMatrix).normalize();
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

  /** The part whose vertices `bone` drives (walks up to a mapped ancestor); null if none. */
  partOfBone(bone: THREE.Object3D): HitboxPart | null {
    let node: THREE.Object3D | null = bone;
    while (node) {
      const part = this.partByBone.get(node);
      if (part) return part;
      node = node.parent;
    }
    return null;
  }

  /** A bone of this part, for what hangs on it. */
  getBone(part: HitboxPart): THREE.Object3D | null {
    for (const [bone, its] of this.partByBone) if (its === part) return bone;
    return null;
  }

  /** World-space centre of a part (its shapes' mean, for tests and tools); false if the part is missing. */
  getPartCenter(part: HitboxPart, out: THREE.Vector3): boolean {
    this.update();
    let count = 0;
    out.set(0, 0, 0);
    for (const shape of this.shapes) {
      if (shape.part !== part) continue;
      if (shape.kind === "capsule") out.add(_q.addVectors(shape.worldA, shape.worldB).multiplyScalar(0.5));
      else out.add(_q.copy(shape.localCenter).applyMatrix4(shape.boneWorld));
      count += 1;
    }
    if (count > 0) out.multiplyScalar(1 / count);
    return count > 0;
  }
}
