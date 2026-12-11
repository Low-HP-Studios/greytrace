import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";
import { type ArmChain, getBindMatrices, solveArmIK } from "./arm-ik";
import {
  focusGunCollision,
  gunCollisionStats,
  gunDistance,
  SDF_FAR,
  prepareGunCollision,
  type GunCollision,
} from "../../weapons/gun-collision";
import {
  IK_DEBUG_ENABLED,
  type FingerSide,
  recordFingerFit,
  recordFingerFitCost,
  recordJitterFrame,
  registerFingerFitOptions,
} from "./ik-debug";
import type { StanceSkeleton } from "./weapon-stance";
import { ikCorrections } from "./ik-corrections";

/**
 * Runtime finger fit. The arm IK puts the palms on the gun; the finger bones
 * still carry the clips' curls (make_anims.py GRIP_CURL, HANDGUARD_CURL,
 * PISTOL_SUPPORT_CURL), made for one generic grip and handguard. After the arm
 * IK every finger is fitted to the gun in the hand, joint by joint from the
 * knuckle: each phalanx turns about the clip's own flexion axis until its skin
 * touches the gun's collision grid (weapons/gun-collision.ts), a thin gap
 * kept. A clip pose that already penetrates opens until it is clear; one that
 * floats closes until it touches, by a bounded angle (no contact within the
 * bound: the clip curl stays). Thumbs too. The right index lies along the
 * frame unless the trigger is in use (firing, just fired, aiming): then it
 * swings down in line with the other fingers and curls onto the trigger.
 *
 * The skin is the body mesh's own finger vertices (a dozen or so per
 * phalanx, taken once from the bind pose and carried rigidly by their
 * phalanx bone), so what is tested is what is drawn.
 *
 * First the palm: if the palm's own skin (and the finger roots) sinks into
 * the gun past a little give, the hand is moved out along the gun's surface
 * normal and the arm re-solved, so the knuckles start outside the gun and
 * the fingers can wrap it instead of being straightened out of it.
 *
 * Joint angles ease (opening fast, closing slower) and are scaled by each
 * hand's IK weight, so a hand leaving or arriving on the gun blends. No
 * allocations per frame.
 */
/** Debug switches (?ikdebug: __ikDebug.fingers.options): the fit, the palm push, the support hand keeping out of the strong hand. */
export const fingerFitOptions = { enabled: true, palm: true, hands: true };
registerFingerFitOptions(fingerFitOptions);

const DEG = Math.PI / 180;
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;
/** Skin gap kept between a finger and the gun (metres). */
const CONTACT_GAP = 0.0008;
/** Search: the scan step for clearing, and (curling) conservative advancement steps, until a step is this small. */
const SCAN_STEP = 6 * DEG;
const ADVANCE_STEPS = 8;
/** Advancement tries this many safe steps at once, then bisects (this many times) if that touched. */
const ADVANCE_BOLD = 3;
const BISECT_STEPS = 4;
const ADVANCE_DONE = 0.4 * DEG;
/** The search starts this far open of last frame's answer (when that start is clear of the gun). */
const WARM_BACK = 12 * DEG;
/** Each joint (knuckle, middle, last) curls from this far open of the clip, at most this far past it. */
const FINGER_OPEN = [50 * DEG, 60 * DEG, 60 * DEG];
const FINGER_CLOSE = [22 * DEG, 25 * DEG, 25 * DEG];
const THUMB_OPEN = [30 * DEG, 45 * DEG, 45 * DEG];
const THUMB_CLOSE = [10 * DEG, 25 * DEG, 30 * DEG];
/** Right index off the trigger: lies along the frame, barely closes. */
const INDEX_REST_CLOSE = 6 * DEG;
/** Right index on the trigger: curl added to the clip's straight finger. */
const TRIGGER_CURL = [24 * DEG, 50 * DEG, 30 * DEG];
/**
 * A pose that cannot be cleared within the opening bound opens only as far as
 * gets within this much (metres) of the best clearance found: skin at the
 * knuckle that the joint barely moves does not straighten the whole finger.
 */
const CLEAR_SLACK = 0.0008;
/** Skin within this share of a phalanx from its joint is not used to fit that joint (it barely moves). */
const FIT_FROM_SHARE = 0.25;
/** Easing of the joint angles (1/s): opening (clear the gun quickly), closing. */
const OPEN_RATE = 40;
const CLOSE_RATE = 16;
const TRIGGER_RATE = 18;
/**
 * The thumb's base joint (a saddle joint) also turns sideways, up to this,
 * about whatever axis takes its deepest skin out of the gun: a thumb laid
 * through the receiver wraps round it instead.
 */
const THUMB_ESCAPE_MAX = 35 * DEG;
/** Each frame the escape turn eases back by this factor while the thumb stays clear. */
const ESCAPE_RELAX = 0.85;
/** Repair turn of an earlier joint when a finger's tip end cannot clear (see repairFinger). */
const REPAIR_MAX = 30 * DEG;
/** Skin points kept per phalanx (evenly picked from the mesh's vertices). */
const MAX_POINTS = 10;
/** Palm skin points kept (hand bone vertices). */
const MAX_PALM_POINTS = 40;
/** A hand reaches this far from its wrist (metres, with room to spare): grids further off are skipped. */
const HAND_REACH = 0.2;
/** The palm may press this far into the gun (soft tissue) before the hand is moved out (metres) ... */
const PALM_GIVE = 0.0015;
/** ... by at most this much. */
const PALM_MAX_PUSH = 0.025;
/** Push-and-re-solve passes (each re-measures the palm after the arm moved). */
const PALM_PASSES = 3;
/** Step for the gun surface normal (finite differences of the distance grid). */
const NORMAL_STEP = 0.0015;

type Finger = {
  /** 0 thumb ... 4 pinky. */
  index: number;
  bones: [THREE.Bone, THREE.Bone, THREE.Bone];
  /** Flexion axis of each joint in its own bone frame (positive closes). */
  axisLocal: [THREE.Vector3, THREE.Vector3, THREE.Vector3];
  /** Skin points: xyz in their phalanx bone's frame, the phalanx (0-2), and whether they fit that joint. */
  points: Float32Array;
  phalanx: Uint8Array;
  fits: Uint8Array;
  count: number;
  /** Index finger: the first phalanx's rest direction in the hand frame (trigger swing). */
  restDirHand: THREE.Vector3 | null;
  open: number[];
  close: number[];
  base: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
  written: [THREE.Quaternion, THREE.Quaternion, THREE.Quaternion];
  hasWritten: boolean;
  /** Applied (eased) curl per joint, radians, on top of the clip; last frame's fitted turns (search hints). */
  delta: Float32Array;
  hint: Float32Array;
  /** Last frame's repair turns (repairFinger). */
  repair: Float32Array;
  /** Index: applied swing about the palm normal (radians). */
  swing: number;
  /** Thumb: applied (eased) escape turn of its base joint, a rotation vector in that bone's frame, and its target. */
  escape: THREE.Vector3;
  escapeTarget: THREE.Vector3;
};

type HandFit = {
  side: FingerSide;
  hand: THREE.Bone;
  /** Palm skin points in the hand bone's frame. */
  palm: Float32Array;
  palmCount: number;
  /** Last frame's palm push (world, metres; diagnostics). */
  push: number;
  /** Palm normal (out of the palm, towards what it holds), hand frame. */
  palmNHand: THREE.Vector3;
  fingers: Finger[];
  trigger: number;
  /** Every finger bone, thumb to pinky, knuckle to tip (diagnostics). */
  allBones: THREE.Bone[];
  /**
   * The hand as capsules (another hand wrapping it keeps out of them): each
   * one an end point in a bone's frame from that bone's origin, and a radius.
   * Built from the skin points: the 80th percentile of their distance to the bone.
   */
  capsules: HandCapsule[];
};

type HandCapsule = { bone: THREE.Bone; end: THREE.Vector3; radius: number };

type FingerRig = { right: HandFit | null; left: HandFit | null };

const rigs = new WeakMap<THREE.Object3D, FingerRig | null>();

function findBone(model: THREE.Object3D, name: string): THREE.Bone | null {
  const wanted = name.toLowerCase();
  let found: THREE.Bone | null = null;
  model.traverse((child) => {
    if (found || !(child as THREE.Bone).isBone) return;
    if (normalizeBoneName(child.name).toLowerCase() === wanted) found = child as THREE.Bone;
  });
  return found;
}

function bindPos(bind: Map<THREE.Bone, THREE.Matrix4>, bone: THREE.Bone) {
  return new THREE.Vector3().setFromMatrixPosition(bind.get(bone)!);
}

function bindQuatInverse(bind: Map<THREE.Bone, THREE.Matrix4>, bone: THREE.Bone) {
  const q = new THREE.Quaternion();
  bind.get(bone)!.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return q.invert();
}

/**
 * The fingers' skin points from the skinned meshes: every vertex bound mostly
 * to a phalanx bone, in that bone's frame (bone inverse x bind matrix), with
 * how far along the phalanx it sits. Up to MAX_POINTS per phalanx.
 */
function collectSkinPoints(model: THREE.Object3D, chains: THREE.Bone[][], hand: THREE.Bone) {
  const where = new Map<THREE.Bone, { finger: number; seg: number }>();
  chains.forEach((bones, finger) => bones.forEach((bone, seg) => where.set(bone, { finger, seg })));
  where.set(hand, { finger: -1, seg: 0 });
  const found: { local: THREE.Vector3; share: number }[][][] = chains.map(() => [[], [], []]);
  const palm: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  const toBone = new THREE.Matrix4();
  model.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const position = mesh.geometry.attributes.position;
    const skinIndex = mesh.geometry.attributes.skinIndex;
    const skinWeight = mesh.geometry.attributes.skinWeight;
    if (!position || !skinIndex || !skinWeight) return;
    const { bones, boneInverses } = mesh.skeleton;
    const seen = new Set<string>();
    for (let i = 0; i < position.count; i += 1) {
      let best = -1;
      let bestWeight = 0;
      for (let c = 0; c < skinIndex.itemSize; c += 1) {
        const w = skinWeight.getComponent(i, c);
        if (w > bestWeight) {
          bestWeight = w;
          best = skinIndex.getComponent(i, c);
        }
      }
      const hit = best >= 0 ? where.get(bones[best]) : undefined;
      if (!hit) continue;
      // Split vertices (UV seams, normals) once.
      const key = `${best}:${position.getX(i).toFixed(5)},${position.getY(i).toFixed(5)},${position.getZ(i).toFixed(5)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      toBone.multiplyMatrices(boneInverses[best], mesh.bindMatrix);
      v.fromBufferAttribute(position, i).applyMatrix4(toBone);
      if (hit.finger < 0) {
        palm.push(v.clone());
        continue;
      }
      // Bone frames point +Y along the phalanx; the share is measured against the next joint.
      const chain = chains[hit.finger];
      const next = hit.seg < 2 ? chain[hit.seg + 1].position.length() : chain[2].position.length();
      found[hit.finger][hit.seg].push({ local: v.clone(), share: v.y / Math.max(next, 1e-6) });
    }
  });
  const fingers = found.map((phalanges) => phalanges.map((list) => {
    if (list.length <= MAX_POINTS) return list;
    // Spread the kept points along the phalanx.
    list.sort((a, b) => a.share - b.share);
    const kept = [];
    for (let i = 0; i < MAX_POINTS; i += 1) kept.push(list[Math.floor((i + 0.5) * list.length / MAX_POINTS)]);
    return kept;
  }));
  const keptPalm = palm.length <= MAX_PALM_POINTS
    ? palm
    : Array.from({ length: MAX_PALM_POINTS }, (_, i) => palm[Math.floor((i + 0.5) * palm.length / MAX_PALM_POINTS)]);
  return { fingers, palm: keptPalm };
}

/** Distance from p to the segment from the origin to end. */
function segmentDistance(p: THREE.Vector3, end: THREE.Vector3) {
  const t = THREE.MathUtils.clamp(p.dot(end) / Math.max(end.lengthSq(), 1e-12), 0, 1);
  return Math.hypot(p.x - end.x * t, p.y - end.y * t, p.z - end.z * t);
}

/** 80th percentile of the points' distance to the nearest of the segments (origin to each end). */
function capsuleRadius(points: THREE.Vector3[], ends: THREE.Vector3[]) {
  if (points.length === 0) return 0.007;
  const distances = points.map((point) => Math.min(...ends.map((end) => segmentDistance(point, end)))).sort((a, b) => a - b);
  return Math.max(0.005, distances[Math.min(distances.length - 1, Math.floor(distances.length * 0.8))]);
}

function createHandFit(
  model: THREE.Object3D,
  bind: Map<THREE.Bone, THREE.Matrix4>,
  side: "Left" | "Right",
): HandFit | null {
  const hand = findBone(model, `${side}Hand`);
  if (!hand || !bind.has(hand)) return null;
  const bonesOf = FINGERS.map((name) => [1, 2, 3].map((i) => findBone(model, `${side}Hand${name}${i}`)));
  if (bonesOf.some((list) => list.some((bone) => !bone || !bind.has(bone)))) return null;
  const chains = bonesOf as THREE.Bone[][];
  if (chains.some((bones) => bones[1].parent !== bones[0] || bones[2].parent !== bones[1])) return null;
  const sign = side === "Left" ? 1 : -1;
  const wrist = bindPos(bind, hand);
  const d = bindPos(bind, chains[2][0]).sub(wrist).normalize();
  const lateral = bindPos(bind, chains[1][0]).sub(bindPos(bind, chains[4][0]));
  lateral.addScaledVector(d, -lateral.dot(d)).normalize();
  const n = new THREE.Vector3().crossVectors(d, lateral).multiplyScalar(sign);
  const handInverse = bindQuatInverse(bind, hand);
  const { fingers: skin, palm } = collectSkinPoints(model, chains, hand);

  const fingers: Finger[] = [];
  chains.forEach((bones, index) => {
    const p = bones.map((bone) => bindPos(bind, bone));
    // make_anims.py: finger flexion about d1 x n; the thumb about
    // t1 x (n/2 - l/2 + 0.3 d) (both: positive turns towards the palm side).
    const axisBind = new THREE.Vector3();
    if (index === 0) {
      const t1 = p[1].clone().sub(p[0]).normalize();
      const towards = n.clone().multiplyScalar(0.5).addScaledVector(lateral, -0.5).addScaledVector(d, 0.3).normalize();
      axisBind.crossVectors(t1, towards).normalize();
    } else {
      axisBind.crossVectors(p[1].clone().sub(p[0]).normalize(), n).normalize();
    }
    const count = skin[index].reduce((sum, list) => sum + list.length, 0);
    if (count === 0) return;
    const points = new Float32Array(count * 3);
    const phalanx = new Uint8Array(count);
    const fits = new Uint8Array(count);
    let k = 0;
    skin[index].forEach((list, seg) => {
      for (const point of list) {
        point.local.toArray(points, k * 3);
        phalanx[k] = seg;
        fits[k] = point.share >= FIT_FROM_SHARE ? 1 : 0;
        k += 1;
      }
    });
    const thumb = index === 0;
    fingers.push({
      index,
      bones: bones as Finger["bones"],
      axisLocal: bones.map((bone) => axisBind.clone().applyQuaternion(bindQuatInverse(bind, bone))) as Finger["axisLocal"],
      points,
      phalanx,
      fits,
      count,
      restDirHand: index === 1 && side === "Right"
        ? p[1].clone().sub(p[0]).normalize().applyQuaternion(handInverse)
        : null,
      open: thumb ? THUMB_OPEN : FINGER_OPEN,
      close: thumb ? THUMB_CLOSE : FINGER_CLOSE,
      base: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()],
      written: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()],
      hasWritten: false,
      delta: new Float32Array(3),
      hint: new Float32Array(3),
      repair: new Float32Array(3),
      swing: 0,
      escape: new THREE.Vector3(),
      escapeTarget: new THREE.Vector3(),
    });
  });
  if (fingers.length === 0) return null;
  const palmPoints = new Float32Array(palm.length * 3);
  palm.forEach((point, i) => point.toArray(palmPoints, i * 3));
  const capsules: HandCapsule[] = [];
  for (const finger of fingers) {
    for (let j = 0; j < 3; j += 1) {
      const local: THREE.Vector3[] = [];
      for (let i = 0; i < finger.count; i += 1) {
        if (finger.phalanx[i] === j) local.push(new THREE.Vector3().fromArray(finger.points, i * 3));
      }
      // To the next joint; the last phalanx to its furthest skin along the bone (+Y).
      const end = j < 2
        ? finger.bones[j + 1].position.clone()
        : new THREE.Vector3(0, Math.max(0.005, ...local.map((point) => point.y)), 0);
      capsules.push({ bone: finger.bones[j], end, radius: capsuleRadius(local, [end]) });
    }
  }
  // Palm: from the wrist to each finger's knuckle (those on the hand bone).
  const knuckles = fingers.filter((finger) => finger.index > 0 && finger.bones[0].parent === hand)
    .map((finger) => finger.bones[0].position.clone());
  if (knuckles.length > 0) {
    const radius = capsuleRadius(palm, knuckles);
    for (const end of knuckles) capsules.push({ bone: hand, end, radius });
  }
  return {
    side: side === "Left" ? "left" : "right",
    hand,
    palm: palmPoints,
    palmCount: palm.length,
    push: 0,
    palmNHand: n.clone().applyQuaternion(handInverse).normalize(),
    fingers,
    trigger: 0,
    allBones: fingers.flatMap((finger) => finger.bones),
    capsules,
  };
}

function getRig(model: THREE.Object3D): FingerRig | null {
  let rig = rigs.get(model);
  if (rig === undefined) {
    const bind = getBindMatrices(model);
    const right = createHandFit(model, bind, "Right");
    const left = createHandFit(model, bind, "Left");
    rig = right || left ? { right, left } : null;
    rigs.set(model, rig);
    if (IK_DEBUG_ENABLED) (window as unknown as { __fingerRig: FingerRig | null }).__fingerRig = rig;
  }
  return rig;
}

// ── Per frame ──

/** The finger being fitted: world joint positions and flexion axes, and its skin points in the world. */
const _joint = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _axis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _world = new Float32Array(MAX_POINTS * 3 * 3);
const _q = new THREE.Quaternion();
const _handQuat = new THREE.Quaternion();
const _jointQuat = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _c = new THREE.Vector3();
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _swingQuat = new THREE.Quaternion();
let _finger: Finger | null = null;
let _collision: GunCollision | null = null;

/** Capsules of the other hand (world: a, b, radius), when the hand being fitted wraps it. */
const MAX_CAPSULES = 24;
/** Wrists closer than this: the support hand may touch the strong hand. */
const HANDS_NEAR = 0.2;
const _caps = new Float32Array(MAX_CAPSULES * 7);
let _capCount = 0;

/** Loads `hand`'s capsules in the world (its bones' world matrices must be current). */
function loadCapsules(hand: HandFit) {
  _capCount = 0;
  hand.hand.matrixWorld.decompose(_tmpPos, _jointQuat, _tmpScale);
  const scale = _tmpScale.x;
  for (const capsule of hand.capsules) {
    if (_capCount >= MAX_CAPSULES) break;
    const k = _capCount * 7;
    _v.setFromMatrixPosition(capsule.bone.matrixWorld);
    _w.copy(capsule.end).applyMatrix4(capsule.bone.matrixWorld);
    _caps[k] = _v.x;
    _caps[k + 1] = _v.y;
    _caps[k + 2] = _v.z;
    _caps[k + 3] = _w.x - _v.x;
    _caps[k + 4] = _w.y - _v.y;
    _caps[k + 5] = _w.z - _v.z;
    _caps[k + 6] = capsule.radius * scale;
    _capCount += 1;
  }
}

/** Signed distance to the loaded capsules (SDF_FAR when none). */
function capsuleDistance(x: number, y: number, z: number) {
  let best = SDF_FAR;
  for (let c = 0; c < _capCount; c += 1) {
    const k = c * 7;
    const px = x - _caps[k];
    const py = y - _caps[k + 1];
    const pz = z - _caps[k + 2];
    const dx = _caps[k + 3];
    const dy = _caps[k + 4];
    const dz = _caps[k + 5];
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz + 1e-12)));
    const d = Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - _caps[k + 6];
    if (d < best) best = d;
  }
  return best;
}

/** What the fingers keep out of: the gun, and the other hand's capsules when loaded. */
function fitDistance(x: number, y: number, z: number) {
  const d = gunDistance(_collision!, x, y, z);
  return _capCount > 0 ? Math.min(d, capsuleDistance(x, y, z)) : d;
}

/** Rodrigues: rotates v about the unit axis k by the angle with (cos, sin), into out. */
function rotate(v: THREE.Vector3, k: THREE.Vector3, cos: number, sin: number, out: THREE.Vector3) {
  const dot = k.x * v.x + k.y * v.y + k.z * v.z;
  const cx = k.y * v.z - k.z * v.y;
  const cy = k.z * v.x - k.x * v.z;
  const cz = k.x * v.y - k.y * v.x;
  const t = dot * (1 - cos);
  return out.set(
    v.x * cos + cx * sin + k.x * t,
    v.y * cos + cy * sin + k.y * t,
    v.z * cos + cz * sin + k.z * t,
  );
}

/** Loads the finger's world joints, axes and skin points (bones' world matrices must be current). */
function loadFinger(finger: Finger) {
  _finger = finger;
  for (let j = 0; j < 3; j += 1) {
    finger.bones[j].matrixWorld.decompose(_joint[j], _jointQuat, _tmpScale);
    _axis[j].copy(finger.axisLocal[j]).applyQuaternion(_jointQuat).normalize();
  }
  const { points, phalanx, count } = finger;
  for (let i = 0; i < count; i += 1) {
    _v.fromArray(points, i * 3).applyMatrix4(finger.bones[phalanx[i]].matrixWorld);
    _v.toArray(_world, i * 3);
  }
}

/** Turns phalanx j and everything beyond it about joint j's axis (scratch state only). */
function turnFrom(j: number, angle: number) {
  if (Math.abs(angle) < 1e-7) return;
  const finger = _finger!;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pivot = _joint[j];
  const k = _axis[j];
  for (let i = 0; i < finger.count; i += 1) {
    if (finger.phalanx[i] < j) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _w).add(pivot).toArray(_world, i * 3);
  }
  for (let i = j + 1; i < 3; i += 1) {
    _v.subVectors(_joint[i], pivot);
    rotate(_v, k, c, s, _w);
    _joint[i].addVectors(pivot, _w);
    rotate(_axis[i], k, c, s, _w);
    _axis[i].copy(_w);
  }
}

/** Least clearance (metres) of phalanx j's skin turned by `angle` about its joint; `all` includes the skin by the joint. */
function clearance(j: number, angle: number, all = false): number {
  const finger = _finger!;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pivot = _joint[j];
  const k = _axis[j];
  let least = Infinity;
  let lever = 0;
  for (let i = 0; i < finger.count; i += 1) {
    // Phalanx j (its root skin by the knuckle only past the first joint: that is the palm's),
    // and the root of the next one (the next joint's skin moves with joint j).
    const phalanx = finger.phalanx[i];
    if (all ? phalanx !== j : !(phalanx === j ? j > 0 || finger.fits[i] : phalanx === j + 1 && !finger.fits[i])) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _c);
    // Distance from the joint's axis: how far the point moves per radian.
    const along = _c.dot(k);
    lever = Math.max(lever, _c.lengthSq() - along * along);
    _c.add(pivot);
    // The phalanx's own root skin (already fitted by the joint before) may come right up to the gun.
    const d = fitDistance(_c.x, _c.y, _c.z) + (phalanx === j && !finger.fits[i] && !all ? CONTACT_GAP : 0);
    if (d < least) least = d;
  }
  _lever = Math.sqrt(lever);
  return least;
}

/** Set by clearance(): the largest distance of the tested skin from the joint's axis (metres). */
let _lever = 0;

/**
 * The fitted turn of joint j (radians from the clip, + closes): from `open`
 * short of the clip, curl until the phalanx touches the gun, at most `close`
 * past the clip. No contact anywhere in that range: the clip curl (eased
 * back to it when contact comes only near the bound). Touching even fully
 * open: the least opening that gets near the best clearance.
 */
function fitJoint(j: number, open: number, close: number, hint: number): number {
  // Warm start a little open of last frame's answer (if that is clear), else fully open.
  let at = Math.max(-open, Math.min(hint, close) - WARM_BACK);
  let c = clearance(j, at);
  if (c < CONTACT_GAP && at > -open) {
    at = -open;
    c = clearance(j, at);
  }
  if (c < CONTACT_GAP) return leastBad(j, open, close, hint, _fullSearch);
  // Conservative advancement: no skin point moves further than lever x angle,
  // so turning by (clearance - gap) / lever cannot pass through the gun. A
  // bolder step is tried first; if it touches, bisect back to the contact.
  for (let i = 0; i < ADVANCE_STEPS; i += 1) {
    const step = (c - CONTACT_GAP) / Math.max(_lever, 0.005);
    if (step < ADVANCE_DONE) break;
    const probe = Math.min(at + step * ADVANCE_BOLD, close);
    const cp = clearance(j, probe);
    if (cp >= CONTACT_GAP) {
      if (probe >= close) return 0;
      at = probe;
      c = cp;
      continue;
    }
    let bad = probe;
    for (let b = 0; b < BISECT_STEPS; b += 1) {
      const mid = (at + bad) * 0.5;
      if (clearance(j, mid) >= CONTACT_GAP) at = mid;
      else bad = mid;
    }
    break;
  }
  // Contact only near the closing bound: ease back to the clip curl (no jump when it goes out of reach).
  const fadeFrom = close * 0.7;
  return at <= fadeFrom ? at : at * (close - at) / (close - fadeFrom);
}

/**
 * Phalanx j cannot clear the gun from fully open: the least turn either way
 * (opening, or curling up to `close`) that gets within CLEAR_SLACK of the
 * best clearance. On a `full` frame the whole range is scanned; otherwise
 * last frame's answer (`hint`) and its neighbours are compared, so the
 * answer follows the pose.
 */
function leastBad(j: number, open: number, close: number, hint: number, full: boolean): number {
  if (j > 0) _stuck = true;
  let count = 0;
  if (full) {
    // Candidates by growing turn: 0, -s, +s, -2s, +2s ... within [-open, close].
    _scanAt[count++] = 0;
    for (let x = SCAN_STEP; count < _scanAt.length - 1 && (x < open + SCAN_STEP || x < close + SCAN_STEP); x += SCAN_STEP) {
      if (x - SCAN_STEP < open) _scanAt[count++] = -Math.min(x, open);
      if (x - SCAN_STEP < close) _scanAt[count++] = Math.min(x, close);
    }
  } else {
    const from = Math.max(-open, Math.min(close, hint));
    _scanAt[count++] = from;
    _scanAt[count++] = Math.max(-open, from - SCAN_STEP * 0.5);
    _scanAt[count++] = Math.min(close, from + SCAN_STEP * 0.5);
    if (from !== 0) _scanAt[count++] = 0;
  }
  for (let i = 0; i < count; i += 1) _scanClear[i] = clearance(j, _scanAt[i]);
  let best = -Infinity;
  let atClip = -Infinity;
  for (let i = 0; i < count; i += 1) {
    best = Math.max(best, _scanClear[i]);
    if (_scanAt[i] === 0) atClip = _scanClear[i];
  }
  if (best - atClip < CLEAR_SLACK) return 0;
  // The least turn near the best.
  let pick = 0;
  let pickSize = Infinity;
  for (let i = 0; i < count; i += 1) {
    if (_scanClear[i] >= best - CLEAR_SLACK && Math.abs(_scanAt[i]) < pickSize) {
      pick = _scanAt[i];
      pickSize = Math.abs(pick);
    }
  }
  return pick;
}

const _scanAt = new Float32Array(32);
/** Frame count; full searches for stuck fingers run every FULL_SEARCH_EVERY frames, staggered per finger. */
let _frame = 0;
let _fullSearch = true;
const FULL_SEARCH_EVERY = 8;
const _scanClear = new Float32Array(32);
/** Set when a later joint of the finger being fitted could not clear the gun (repairFinger then runs). */
let _stuck = false;

/** Least clearance of phalanx j and everything beyond it (the root skin of the first phalanx left to the palm) turned about joint j. */
function downstreamClearance(j: number, angle: number): number {
  const finger = _finger!;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pivot = _joint[j];
  const k = _axis[j];
  let least = Infinity;
  for (let i = 0; i < finger.count; i += 1) {
    const phalanx = finger.phalanx[i];
    if (phalanx < j || (phalanx === 0 && !finger.fits[i])) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _c).add(pivot);
    least = Math.min(least, fitDistance(_c.x, _c.y, _c.z));
  }
  return least;
}

/**
 * After the pass from the knuckle, a finger whose later phalanges still
 * cannot clear the gun (the joint before them left no room) has an earlier
 * joint turned, the least either way within REPAIR_MAX, until the rest of
 * the finger clears (or, failing that, the turn that helps most). The turn
 * goes into `turned`. A full search runs on `full` frames; between them only
 * last frame's turn (`last`) and its neighbours are tried.
 */
function repairFinger(open: number[], close: number[], turned: Float32Array, last: Float32Array, full: boolean) {
  turned.fill(0);
  const start = downstreamClearance(1, 0);
  if (start >= CONTACT_GAP - 0.0003) return;
  let bestJ = -1;
  let bestAt = 0;
  let best = start + CLEAR_SLACK;
  const consider = (j: number, at: number) => {
    if (at < -open[j] || at > close[j] || at === 0) return false;
    const c = downstreamClearance(j, at);
    if (c > best) {
      best = c;
      bestJ = j;
      bestAt = at;
    }
    return c >= CONTACT_GAP;
  };
  let done = false;
  if (!full) {
    for (let j = 1; j >= 0 && !done; j -= 1) {
      if (last[j] === 0) continue;
      done = consider(j, last[j]) || consider(j, last[j] - SCAN_STEP) || consider(j, last[j] + SCAN_STEP);
    }
  }
  for (let j = 1; j >= 0 && !done && (full || bestJ < 0); j -= 1) {
    for (let x = SCAN_STEP; x <= REPAIR_MAX + 1e-6 && !done; x += SCAN_STEP) {
      done = consider(j, -x) || consider(j, x);
    }
  }
  if (bestJ < 0) return;
  turned[bestJ] = bestAt;
  turnFrom(bestJ, bestAt);
}

/** Restores the clip pose under last frame's fit (if the mixer left a bone alone), else takes the new clip pose. */
function takeBase(finger: Finger) {
  for (let j = 0; j < 3; j += 1) {
    const bone = finger.bones[j];
    if (finger.hasWritten && bone.quaternion.equals(finger.written[j])) bone.quaternion.copy(finger.base[j]);
    else finger.base[j].copy(bone.quaternion);
  }
}

function damp(current: number, target: number, rate: number, dt: number) {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** Swing of the index's first phalanx about the palm normal from its rest line (radians), hand frame. */
function indexSwing(hand: HandFit, finger: Finger) {
  _v.subVectors(_joint[1], _joint[0]).applyQuaternion(_q.copy(_handQuat).invert());
  _v.addScaledVector(hand.palmNHand, -_v.dot(hand.palmNHand));
  const rest = finger.restDirHand!;
  _w.copy(rest).addScaledVector(hand.palmNHand, -rest.dot(hand.palmNHand));
  return Math.atan2(_c.crossVectors(_w, _v).dot(hand.palmNHand), _w.dot(_v));
}

const _escapeAxis = new THREE.Vector3();
const _escapeLocal = new THREE.Vector3();
const _deepest = new THREE.Vector3();

/** Least clearance of the finger's skin (beyond its root) turned about joint 0 by `angle` about the world axis k. */
function turnedClearance(k: THREE.Vector3, angle: number) {
  const finger = _finger!;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pivot = _joint[0];
  let least = Infinity;
  let lever = 0;
  for (let i = 0; i < finger.count; i += 1) {
    if (finger.phalanx[i] === 0 && !finger.fits[i]) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _c);
    lever = Math.max(lever, _c.lengthSq());
    _c.add(pivot);
    least = Math.min(least, fitDistance(_c.x, _c.y, _c.z));
  }
  _lever = Math.sqrt(lever);
  return least;
}

/**
 * Thumb base joint: if the thumb's skin is in the gun, the turn (radians,
 * about `outAxis`, world) that takes its deepest point out along the gun's
 * surface normal, the least that clears it (or gets near the best).
 */
function escapeTurn(outAxis: THREE.Vector3): number {
  const finger = _finger!;
  let least = Infinity;
  for (let i = 0; i < finger.count; i += 1) {
    if (finger.phalanx[i] === 0 && !finger.fits[i]) continue;
    _v.fromArray(_world, i * 3);
    const d = fitDistance(_v.x, _v.y, _v.z);
    if (d < least) {
      least = d;
      _deepest.copy(_v);
    }
  }
  if (least >= CONTACT_GAP || !gunNormal(_deepest, _gradient)) return 0;
  outAxis.subVectors(_deepest, _joint[0]).cross(_gradient);
  if (outAxis.lengthSq() < 1e-12) return 0;
  outAxis.normalize();
  // From inside, a turn of (gap - clearance) / lever is the least that could clear: step by it.
  let at = 0;
  let c = least;
  let best = least;
  let bestAt = 0;
  _lever = _deepest.distanceTo(_joint[0]);
  for (let i = 0; i < ADVANCE_STEPS && at < THUMB_ESCAPE_MAX; i += 1) {
    at = Math.min(THUMB_ESCAPE_MAX, at + Math.max((CONTACT_GAP - c) / Math.max(_lever, 0.01), SCAN_STEP * 0.25));
    c = turnedClearance(outAxis, at);
    if (c >= CONTACT_GAP) return at;
    if (c > best + CLEAR_SLACK) {
      best = c;
      bestAt = at;
    }
  }
  return bestAt;
}

/** Least clearance of the thumb with its base joint turned by `turn` (a rotation vector in that bone's frame). */
function escapedClearance(turn: THREE.Vector3) {
  const angle = turn.length();
  if (angle < 1e-6) return turnedClearance(_escapeAxis.set(1, 0, 0), 0);
  _escapeAxis.copy(turn).divideScalar(angle).applyQuaternion(_jointQuat);
  return turnedClearance(_escapeAxis, angle);
}

/**
 * The thumb's base joint turn out of the gun, kept from frame to frame: last
 * frame's turn eased back a little if that is still clear, else kept, else
 * grown by escapeTurn from there. Then the eased turn is applied to the
 * scratch state. _jointQuat must hold the bone's world rotation.
 */
function thumbEscape(finger: Finger, collision: GunCollision | null, weight: number, dt: number) {
  finger.bones[0].matrixWorld.decompose(_tmpPos, _jointQuat, _tmpScale);
  const target = finger.escapeTarget;
  if (!collision) {
    target.set(0, 0, 0);
  } else if (escapedClearance(_escapeLocal.copy(target).multiplyScalar(ESCAPE_RELAX)) >= CONTACT_GAP) {
    target.multiplyScalar(ESCAPE_RELAX);
  } else if (escapedClearance(target) < CONTACT_GAP) {
    const angle = target.length();
    if (angle > 1e-6) turnWhole(_escapeAxis.copy(target).divideScalar(angle).applyQuaternion(_jointQuat), angle);
    const more = escapeTurn(_escapeAxis);
    if (more > 0) {
      target.add(_escapeLocal.copy(_escapeAxis).applyQuaternion(_q.copy(_jointQuat).invert()).multiplyScalar(more));
      if (target.length() > THUMB_ESCAPE_MAX) target.setLength(THUMB_ESCAPE_MAX);
    }
    loadFinger(finger);
  }
  _escapeLocal.copy(target).multiplyScalar(weight);
  const e = finger.escape;
  const rate = _escapeLocal.lengthSq() > e.lengthSq() ? OPEN_RATE : CLOSE_RATE;
  e.set(
    damp(e.x, _escapeLocal.x, rate, dt),
    damp(e.y, _escapeLocal.y, rate, dt),
    damp(e.z, _escapeLocal.z, rate, dt),
  );
  const angle = e.length();
  if (angle > 1e-6) turnWhole(_escapeAxis.copy(e).divideScalar(angle).applyQuaternion(_jointQuat), angle);
}

/** Turns the whole finger's scratch state about joint 0 by the world rotation (axis k, angle). */
function turnWhole(k: THREE.Vector3, angle: number) {
  if (Math.abs(angle) < 1e-7) return;
  const finger = _finger!;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pivot = _joint[0];
  for (let i = 0; i < finger.count; i += 1) {
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _w).add(pivot).toArray(_world, i * 3);
  }
  for (let i = 0; i < 3; i += 1) {
    if (i > 0) {
      _v.subVectors(_joint[i], pivot);
      rotate(_v, k, c, s, _w);
      _joint[i].addVectors(pivot, _w);
    }
    rotate(_axis[i], k, c, s, _w);
    _axis[i].copy(_w);
  }
}

const _gradient = new THREE.Vector3();
const _pushDir = new THREE.Vector3();
const _pushTotal = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _wristQuat = new THREE.Quaternion();
const _pole = new THREE.Vector3(0, -1, 0);

/** Outward surface normal of the gun at a point (gradient of the distance grid); false if flat. */
function gunNormal(p: THREE.Vector3, out: THREE.Vector3) {
  const h = NORMAL_STEP;
  out.set(
    fitDistance(p.x + h, p.y, p.z) - fitDistance(p.x - h, p.y, p.z),
    fitDistance(p.x, p.y + h, p.z) - fitDistance(p.x, p.y - h, p.z),
    fitDistance(p.x, p.y, p.z + h) - fitDistance(p.x, p.y, p.z - h),
  );
  const length = out.length();
  if (length < 1e-9) return false;
  out.divideScalar(length);
  return true;
}

let _palmLeast = Infinity;
const _palmWorld = new Float32Array((MAX_PALM_POINTS + 5 * MAX_POINTS) * 3);
const _palmDepth = new Float32Array(MAX_PALM_POINTS + 5 * MAX_POINTS);
let _palmCount = 0;

function addPalmPoint(p: THREE.Vector3) {
  if (_palmCount >= _palmDepth.length) return;
  const d = fitDistance(p.x, p.y, p.z);
  if (d < _palmLeast) _palmLeast = d;
  p.toArray(_palmWorld, _palmCount * 3);
  _palmDepth[_palmCount] = -d - PALM_GIVE;
  _palmCount += 1;
}

/**
 * How far the palm skin and the finger roots (the skin by the knuckles) sink
 * into the gun past the give (metres), and the way out (unit, world): the
 * gun's normal at the deepest points, weighted by depth.
 */
function palmDepth(hand: HandFit, out: THREE.Vector3): number {
  out.set(0, 0, 0);
  _palmLeast = Infinity;
  _palmCount = 0;
  const matrix = hand.hand.matrixWorld;
  const wrap = _collision!.wrapGrip && hand.side === "right";
  for (let i = 0; i < hand.palmCount; i += 1) addPalmPoint(_v.fromArray(hand.palm, i * 3).applyMatrix4(matrix));
  for (let f = 0; f < hand.fingers.length; f += 1) {
    const finger = hand.fingers[f];
    for (let i = 0; i < finger.count; i += 1) {
      // Wrapping (a slim grip, or the other hand): the first phalanges too.
      if (finger.phalanx[i] !== 0 || (finger.fits[i] && !(wrap && finger.index >= 2) && !(_capCount > 0 && finger.index >= 1))) continue;
      addPalmPoint(_v.fromArray(finger.points, i * 3).applyMatrix4(finger.bones[0].matrixWorld));
    }
  }
  let deepest = 0;
  for (let i = 0; i < _palmCount; i += 1) deepest = Math.max(deepest, _palmDepth[i]);
  if (deepest <= 0) return 0;
  for (let i = 0; i < _palmCount; i += 1) {
    const depth = _palmDepth[i];
    if (depth < deepest * 0.6) continue;
    if (gunNormal(_v.fromArray(_palmWorld, i * 3), _gradient)) out.addScaledVector(_gradient, depth);
  }
  if (out.lengthSq() < 1e-14) return 0;
  out.normalize();
  return deepest;
}

/** Moves a hand whose palm sinks into the gun out along the gun's surface, re-solving its arm (two passes). */
function palmContact(hand: HandFit, chain: ArmChain, weight: number) {
  _pushTotal.set(0, 0, 0);
  for (let pass = 0; pass < PALM_PASSES; pass += 1) {
    const depth = palmDepth(hand, _pushDir);
    if (depth < 0.0003) break;
    const step = Math.min(depth, PALM_MAX_PUSH - _pushTotal.length()) * weight;
    if (step <= 1e-5) break;
    _pushTotal.addScaledVector(_pushDir, step);
    hand.hand.matrixWorld.decompose(_wrist, _wristQuat, _tmpScale);
    _wrist.addScaledVector(_pushDir, step);
    // keepElbow 1: the elbow stays in the plane the stance solve gave it.
    solveArmIK(chain, _wrist, _wristQuat, _pole, 1, 1);
  }
  hand.push = _pushTotal.length();
  if (hand.side === "right") ikCorrections.pushRight = hand.push * 1000;
  else ikCorrections.pushLeft = hand.push * 1000;
}

function fitHand(
  hand: HandFit,
  chain: ArmChain | null,
  collision: GunCollision | null,
  weight: number,
  palmWeight: number,
  triggerTarget: number,
  dt: number,
) {
  const fingers = hand.fingers;
  for (let f = 0; f < fingers.length; f += 1) takeBase(fingers[f]);
  hand.trigger = damp(hand.trigger, hand.side === "right" ? triggerTarget : 0, TRIGGER_RATE, dt);
  if (hand.side === "right") ikCorrections.trigger = hand.trigger;
  let active = weight > 1e-3;
  for (let f = 0; f < fingers.length && !active; f += 1) {
    const delta = fingers[f].delta;
    active = Math.abs(delta[0]) + Math.abs(delta[1]) + Math.abs(delta[2]) + Math.abs(fingers[f].swing) > 1e-4;
  }
  hand.hand.updateMatrixWorld(true);
  hand.push = 0;
  if (!active || !fingerFitOptions.enabled) {
    for (let f = 0; f < fingers.length; f += 1) {
      const finger = fingers[f];
      finger.hasWritten = false;
      finger.delta.fill(0);
      finger.swing = 0;
      finger.escape.set(0, 0, 0);
      finger.escapeTarget.set(0, 0, 0);
    }
    return;
  }
  _collision = collision;
  if (collision) {
    hand.hand.getWorldPosition(_tmpPos);
    focusGunCollision(collision, _tmpPos, HAND_REACH);
  }
  if (collision && chain && palmWeight * weight > 1e-3 && fingerFitOptions.palm) {
    palmContact(hand, chain, palmWeight * weight);
  }
  hand.hand.matrixWorld.decompose(_tmpPos, _handQuat, _tmpScale);

  for (let f = 0; f < fingers.length; f += 1) {
    const finger = fingers[f];
    const trigger = finger.restDirHand ? hand.trigger * weight : 0;
    loadFinger(finger);
    // Trigger finger: undo the clip's swing up along the frame (about the palm normal).
    if (finger.restDirHand) {
      finger.swing = -indexSwing(hand, finger) * trigger;
      if (finger.swing !== 0) {
        finger.bones[0].quaternion.premultiply(_swingQuat.setFromAxisAngle(hand.palmNHand, finger.swing));
        finger.bones[0].updateMatrixWorld(true);
        loadFinger(finger);
      }
    }
    // Thumb: its base joint turns out of the gun first (eased, as a rotation vector in its own frame).
    if (finger.index === 0) thumbEscape(finger, collision, weight, dt);
    _stuck = false;
    _fullSearch = (_frame + f) % FULL_SEARCH_EVERY === 0;
    _repair.fill(0);
    for (let j = 0; j < 3; j += 1) {
      const offset = trigger * TRIGGER_CURL[j];
      turnFrom(j, offset);
      _offset[j] = offset;
      _fitted[j] = 0;
      _close[j] = finger.restDirHand
        ? THREE.MathUtils.lerp(INDEX_REST_CLOSE, finger.close[j], trigger)
        : finger.close[j];
      if (collision) {
        _fitted[j] = fitJoint(j, finger.open[j], _close[j], finger.hint[j]);
        finger.hint[j] = _fitted[j];
        turnFrom(j, _fitted[j]);
      }
    }
    if (_stuck) ikCorrections.stuck += 1;
    if (finger.index === 0) ikCorrections.escape += finger.escape.length() / DEG;
    if (collision && _stuck) {
      repairFinger(finger.open, _close, _repair, finger.repair, (_frame + f) % FULL_SEARCH_EVERY === 0);
      for (let j = 0; j < 2; j += 1) _fitted[j] += _repair[j];
    }
    finger.repair.set(_repair);
    for (let j = 0; j < 3; j += 1) {
      const target = _offset[j] + _fitted[j] * weight;
      const current = finger.delta[j];
      finger.delta[j] = damp(current, target, target < current ? OPEN_RATE : CLOSE_RATE, dt);
    }
    // Write: each joint turns about its own flexion axis, in its own frame.
    for (let j = 0; j < 3; j += 1) {
      const bone = finger.bones[j];
      bone.quaternion.copy(finger.base[j]);
      if (j === 0 && finger.swing !== 0) bone.quaternion.premultiply(_swingQuat.setFromAxisAngle(hand.palmNHand, finger.swing));
      if (j === 0 && finger.index === 0) {
        const angle = finger.escape.length();
        if (angle > 1e-6) bone.quaternion.multiply(_q.setFromAxisAngle(_escapeLocal.copy(finger.escape).divideScalar(angle), angle));
      }
      bone.quaternion.multiply(_q.setFromAxisAngle(finger.axisLocal[j], finger.delta[j]));
      finger.written[j].copy(bone.quaternion);
    }
    finger.hasWritten = true;
    finger.bones[0].updateMatrixWorld(true);
  }
}

const _gaps = new Float32Array(5);
const _offset = new Float32Array(3);
const _fitted = new Float32Array(3);
const _close = [0, 0, 0];
const _repair = new Float32Array(3);
let _costStart = 0;

/** Each finger's least skin clearance as posed now (diagnostics). */
function measureHand(hand: HandFit) {
  _gaps.fill(Infinity);
  hand.hand.getWorldPosition(_tmpPos);
  focusGunCollision(_collision!, _tmpPos, HAND_REACH);
  for (let f = 0; f < hand.fingers.length; f += 1) {
    const finger = hand.fingers[f];
    loadFinger(finger);
    let least = Infinity;
    for (let j = 0; j < 3; j += 1) least = Math.min(least, clearance(j, 0, true));
    _gaps[finger.index] = least;
  }
  palmDepth(hand, _pushDir);
  recordFingerFit(hand.side, _gaps, _palmLeast, hand.push);
}

/**
 * Fits the hands of a gt_rig character to the gun in them, after the arm IK:
 * palms out of the gun, then the fingers onto it. `collision` null (no gun
 * in the hands) eases the fingers back to the clips. `trigger` (0-1): the
 * right index goes onto the trigger. Weights are the arm IK weights;
 * `leftPalm` (0-1) lets the left palm be moved (off while a reload hand
 * carries a magazine or works the gun). The arms' world matrices must be current.
 */
export function applyFingerFit(
  skeleton: StanceSkeleton,
  collision: GunCollision | null,
  rightWeight: number,
  leftWeight: number,
  leftPalm: number,
  trigger: number,
  dt: number,
) {
  const rig = getRig(skeleton.model);
  if (!rig) return;
  if (IK_DEBUG_ENABLED) {
    _costStart = performance.now();
    gunCollisionStats.lookups = 0;
  }
  if (collision) prepareGunCollision(collision);
  _frame += 1;
  _capCount = 0;
  if (rig.right) fitHand(rig.right, skeleton.right, collision, rightWeight, 1, trigger, dt);
  const wraps = wrapsRightHand(rig, collision, rightWeight);
  ikCorrections.capsules = wraps ? 1 : 0;
  if (wraps) loadCapsules(rig.right!);
  if (rig.left) fitHand(rig.left, skeleton.left, collision, leftWeight, leftPalm, 0, dt);
  _capCount = 0;
  if (!IK_DEBUG_ENABLED) return;
  recordFingerFitCost(performance.now() - _costStart, gunCollisionStats.lookups);
  if (!collision) return;
  _collision = collision;
  if (rig.right && rightWeight >= 0.99) measureHand(rig.right);
  if (wraps) loadCapsules(rig.right!);
  if (rig.left && leftWeight >= 0.99) measureHand(rig.left);
  _capCount = 0;
}

/**
 * A pistol's support hand wraps the strong hand: its fingers and palm then
 * keep out of the right hand's capsules as well as the gun. Brings the right
 * hand's world matrices up to date when so.
 */
function wrapsRightHand(rig: FingerRig, collision: GunCollision | null, rightWeight: number) {
  if (!collision?.wrapGrip || !rig.right || !rig.left || rightWeight < 1e-3) return false;
  if (!fingerFitOptions.enabled || !fingerFitOptions.hands) return false;
  rig.right.hand.updateMatrixWorld(true);
  rig.left.hand.getWorldPosition(_tmpPos);
  return rig.right.hand.getWorldPosition(_v).distanceTo(_tmpPos) < HANDS_NEAR;
}

/**
 * ?ikdebug: records the hands on the gun this frame (wrist relative to
 * `gun`, finger joints) for the jitter diagnostic. Call after the finger fit.
 */
export function recordHandJitter(skeleton: StanceSkeleton, gun: THREE.Object3D, dt: number) {
  if (!IK_DEBUG_ENABLED) return;
  const rig = getRig(skeleton.model);
  recordJitterFrame(
    gun,
    rig?.right?.hand ?? skeleton.right?.hand ?? null,
    rig?.left?.hand ?? skeleton.left?.hand ?? null,
    rig?.right?.allBones ?? null,
    rig?.left?.allBones ?? null,
    dt,
  );
}
