import * as THREE from "three";
import { normalizeBoneName } from "../CharacterModel";
import { type ArmChain, getBindMatrices, solveArmIK } from "./arm-ik";
import {
  focusGunCollision,
  gunCollisionStats,
  gunDistance,
  SDF_FAR,
  prepareGunCollision,
  prepareVolume,
  volumeDistance,
  type GunCollision,
  type SdfVolume,
} from "../../weapons/gun-collision";
import {
  IK_DEBUG_ENABLED,
  type FingerSide,
  recordFingerFit,
  recordFingerFitCost,
  recordJitterFrame,
  registerFingerFitOptions,
} from "./ik-debug";
import { type GunHandTargets, placeHeldPart, type StanceSkeleton } from "./weapon-stance";
import { ikCorrections } from "./ik-corrections";
import { smoothDamp } from "./smooth";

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
 * Stability: every search runs from this frame's clip pose (never from last
 * frame's answer), so a still pose gives the same fit every frame. The
 * results (joint curls, thumb escape, palm push, trigger) are then smoothed,
 * critically damped over 60-90 ms (opening faster than closing), and scaled
 * by each hand's IK weight, so a hand leaving or arriving on the gun blends.
 * No allocations per frame.
 */
/**
 * Debug switches (?ikdebug: __ikDebug.fingers.options): the fit, the palm push, the support hand keeping out of the strong hand.
 * The fit is off by default: in play it made the rifle thumbs dance and the pistol fingers look absent,
 * and the clips' own finger poses read better (2026-12-12). Turn it on from ?ikdebug to work on it.
 */
export const fingerFitOptions = { enabled: false, palm: true, hands: true };
registerFingerFitOptions(fingerFitOptions);

const DEG = Math.PI / 180;
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;
/** Skin gap kept between a finger and the gun (metres). */
const CONTACT_GAP = 0.0008;
/** Search: the scan step for clearing, and (curling) conservative advancement steps, until a step is this small. */
const SCAN_STEP = 6 * DEG;
const ADVANCE_STEPS = 16;
/** Advancement tries this many safe steps at once, then bisects (this many times) if that touched. */
const ADVANCE_BOLD = 3;
const BISECT_STEPS = 5;
const ADVANCE_DONE = 0.4 * DEG;
/** Each joint (knuckle, middle, last) curls from this far open of the clip, at most this far past it. */
const FINGER_OPEN = [50 * DEG, 60 * DEG, 60 * DEG];
const FINGER_CLOSE = [22 * DEG, 25 * DEG, 25 * DEG];
const THUMB_OPEN = [30 * DEG, 45 * DEG, 45 * DEG];
const THUMB_CLOSE = [10 * DEG, 25 * DEG, 30 * DEG];
/** The reload's left hand: open bounds (it holds a magazine or works a part, not the clip's grip). */
const FINGER_OPEN_RELOAD = [80 * DEG, 85 * DEG, 75 * DEG];
const THUMB_OPEN_RELOAD = [45 * DEG, 60 * DEG, 60 * DEG];
/** This frame's open bounds of the finger being fitted. */
const _open = [0, 0, 0];
/** Fitting a reload's left hand (fitHand). */
let _reloadFit = false;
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
/**
 * Smoothing of the fitted angles (critically damped, seconds of lag):
 * opening (clear the gun quickly), closing. Every search starts from the clip
 * pose, so a still pose gives the same answer every frame; the smoothing only
 * shapes how the fingers follow a moving one.
 */
const OPEN_TIME = 0.06;
const CLOSE_TIME = 0.09;
/** The reload's left hand opens faster (it moves quickly from part to part); the thumb's escape closes faster too. */
const RELOAD_OPEN_TIME = 0.025;
const RELOAD_CLOSE_TIME = 0.045;
const TRIGGER_TIME = 0.04;
/** Fastest a fitted joint turns (radians per second) ... */
const MAX_JOINT_SPEED = 300 * DEG;
/** ... the reload's left hand opens faster (it lets go of one part for the next). */
const RELOAD_OPEN_SPEED = 900 * DEG;
/**
 * Reload: a joint's target follows a closing fit only once it has closed
 * this much further (opening follows at once). The fit over a hand that
 * moves from part to part wanders a few degrees back and forth.
 */
const RELOAD_BACKLASH = 8 * DEG;
/** (The trigger finger going onto or off the trigger takes each frame's fit at once: see fitHand.) */
/** Palm push offset (rides the gun). */
const PUSH_TIME = 0.08;
/** ... the reload's left hand's faster (it rides the hand, which goes from part to part). */
const RELOAD_PUSH_TIME = 0.01;
/** Hands within HANDS_NEAR start wrapping; they stop past this (hysteresis). */
const HANDS_APART = 0.24;
/**
 * The thumb's base joint (a saddle joint) also turns sideways, up to this,
 * about the axis that takes its skin out of the gun (each point weighted by
 * the square of its depth, so the deepest lead): a thumb laid
 * through the receiver wraps round it instead.
 */
const THUMB_ESCAPE_MAX = 35 * DEG;
/**
 * ... the support thumb on a pistol (wrapping the strong hand) less: turned
 * further, it found a second way out past the strong thumb that curled its
 * tip into the frame, held some runs and not others.
 */
const SUPPORT_THUMB_ESCAPE_MAX = 20 * DEG;
/** This hand's thumb escape bound (fitHand). */
let _escapeMax = THUMB_ESCAPE_MAX;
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
/** ... by at most this much (the reload's left hand: more, off a magazine or a cylinder it holds). */
const PALM_MAX_PUSH = 0.025;
const RELOAD_MAX_PUSH = 0.07;
/** Push-and-re-solve passes (each re-measures the palm after the arm moved). */
const PALM_PASSES = 6;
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
  /** Applied (smoothed) curl per joint, radians, on top of the clip, and its rate (smoothDamp). */
  delta: Float32Array;
  deltaRate: Float32Array;
  /** This frame's fitted target per joint (radians, as delta; diagnostics). */
  target: Float32Array;
  /** Last frame's fitted turn per joint (fitJoint's answer, kept by keepFit), NaN when none. */
  lastFit: Float32Array;
  /** Last frame's whole fitted turn per joint (with the repair; see keepFinger), NaN when none. */
  lastTotal: Float32Array;
  /** Reload: each joint's target held with RELOAD_BACKLASH, NaN outside a reload. */
  reloadTarget: Float32Array;
  /** The fit could not clear this finger (a joint left at its least bad turn): palmSettle moves the hand by all its skin. */
  unclear: boolean;
  /**
   * Hysteresis of the discrete choices: the scan cell leastBad picked per
   * joint last frame (radians, 0 none), and the joint and direction
   * repairFinger turned (j * 2 + (dir > 0 ? 1 : 0) + 1, 0 none). A choice
   * is kept while it is still good; the angles are found afresh.
   */
  pick: Float32Array;
  repairKey: number;
  /** Last frame's contact turn per joint (freeContact), NaN when none. */
  track: Float32Array;
  /** Index: applied swing about the palm normal (radians). */
  swing: number;
  /** Strong thumb laid forward (thumbForward): this frame's turn of its base, in its parent's frame. */
  forward: THREE.Quaternion;
  hasForward: boolean;
  /** ... smoothed as a rotation vector (parent frame), and its rate. */
  forwardVec: THREE.Vector3;
  forwardRate: Float32Array;
  /** Thumb: applied (smoothed) escape turn of its base joint, a rotation vector in that bone's frame, and its rate. */
  escape: THREE.Vector3;
  escapeRate: Float32Array;
  escapeHeld: THREE.Vector3;
};

type HandFit = {
  side: FingerSide;
  hand: THREE.Bone;
  /** Palm skin points in the hand bone's frame. */
  palm: Float32Array;
  palmCount: number;
  /** This frame's palm push (metres; diagnostics). */
  push: number;
  /** Applied (smoothed) palm push in the gun's frame (metres, gun-root local axes), and its rate. */
  pushLocal: THREE.Vector3;
  pushRate: Float32Array;
  /** The same for the settle push after the fingers are fitted (palmSettle). */
  settleLocal: THREE.Vector3;
  settleRate: Float32Array;
  /**
   * The frame the pushes are kept in this frame (world rotation): the gun's
   * root, or (the reload's left hand, which carries a magazine or moves over
   * the gun) the hand's own, so a push follows the hand as it turns.
   */
  pushFrame: THREE.Quaternion;
  pushInHand: boolean;
  /** A part the hand carries (a reload's magazine): how far it was moved off the palm last frame (metres, along the palm normal). */
  heldOffset: number;
  /** Trigger blend's rate (smoothDamp). */
  triggerRate: Float32Array;
  /** Palm normal (out of the palm, towards what it holds), hand frame. */
  palmNHand: THREE.Vector3;
  fingers: Finger[];
  trigger: number;
  /** The trigger finger is going onto or off the trigger this frame (its knuckle sweeps the frame: not a palm contact). */
  triggerMoving: boolean;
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

type FingerRig = {
  right: HandFit | null;
  left: HandFit | null;
  wrapping: boolean;
  /** The gun fitted last frame: another gun starts the fit's hysteresis afresh (see forgetFits). */
  collision: GunCollision | null;
};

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
      deltaRate: new Float32Array(3),
      target: new Float32Array(3),
      lastFit: new Float32Array([NaN, NaN, NaN]),
      lastTotal: new Float32Array([NaN, NaN, NaN]),
      reloadTarget: new Float32Array([NaN, NaN, NaN]),
      unclear: false,
      pick: new Float32Array(3),
      track: new Float32Array([NaN, NaN, NaN]),
      repairKey: 0,
      swing: 0,
      forward: new THREE.Quaternion(),
      hasForward: false,
      forwardVec: new THREE.Vector3(),
      forwardRate: new Float32Array(3),
      escape: new THREE.Vector3(),
      escapeRate: new Float32Array(3),
      escapeHeld: new THREE.Vector3(),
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
    pushLocal: new THREE.Vector3(),
    pushRate: new Float32Array(3),
    settleLocal: new THREE.Vector3(),
    settleRate: new Float32Array(3),
    pushFrame: new THREE.Quaternion(),
    pushInHand: false,
    heldOffset: 0,
    triggerRate: new Float32Array(1),
    palmNHand: n.clone().applyQuaternion(handInverse).normalize(),
    fingers,
    trigger: 0,
    triggerMoving: false,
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
    rig = right || left ? { right, left, wrapping: false, collision: null } : null;
    rigs.set(model, rig);
    if (IK_DEBUG_ENABLED) {
      const target = window as unknown as {
        __fingerRig: FingerRig | null;
        __fingerProbe: () => unknown;
        __fingerCollision: () => GunCollision | null;
      };
      target.__fingerRig = rig;
      target.__fingerProbe = () => probeFingers(rig ?? null);
      target.__fingerCollision = () => _collision;
    }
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
  const near = _capCount > 0 ? Math.min(d, capsuleDistance(x, y, z)) : d;
  return _sweepOn ? Math.min(near, sweptDistance(x, y, z)) : near;
}

/**
 * Reload lookahead: the reload's left hand moves fast over the gun (a
 * magazine pushed home, the hand going onto the feed tray), faster than a
 * finger can turn. Its fingers are fitted against each grid (and the strong
 * hand) where they will be SWEEP_AHEAD from now as well, the hand's own
 * motion over that grid carried on, so they open before the gun reaches them
 * rather than being dragged through it. A part moving with the hand (the
 * magazine it carries or pushes) has no motion over it and so no lookahead.
 */
const SWEEP_AHEAD = 0.12;
/** The lookahead's longest reach (metres). */
const SWEEP_MAX = 0.08;
/** Smoothing of the hand's motion over each grid (seconds). */
const SWEEP_SMOOTH = 0.03;
/** Lookaheads shorter than this are skipped (metres). */
const SWEEP_MIN = 0.002;
type Sweep = {
  /** The hand bone in the frame (a grid's node, or the gun root) last frame, and its smoothed velocity there (per second). */
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  /** This frame's lookahead (world). */
  ahead: THREE.Vector3;
  has: boolean;
  on: boolean;
};
function makeSweep(): Sweep {
  return { prev: new THREE.Vector3(), vel: new THREE.Vector3(), ahead: new THREE.Vector3(), has: false, on: false };
}
const _sweeps = new Map<SdfVolume, Sweep>();
/** This frame's lookahead per grid, in the order of collision.volumes. */
const _sweepList: Sweep[] = [];
/** The strong hand's capsules move with the gun root. */
const _capSweep = makeSweep();
let _sweepOn = false;
const _sweepLocal = new THREE.Vector3();
const _sweepM3 = new THREE.Matrix3();
const _rootInverse = new THREE.Matrix4();

/** One frame's motion of the hand over a frame (its world matrix and inverse, length scale), into the sweep. */
function updateSweep(sweep: Sweep, matrix: THREE.Matrix4, inverse: THREE.Matrix4, scale: number, handPos: THREE.Vector3, dt: number, on: boolean) {
  _sweepLocal.copy(handPos).applyMatrix4(inverse);
  if (on && sweep.has && dt > 1e-4) {
    sweep.vel.lerp(_w.subVectors(_sweepLocal, sweep.prev).divideScalar(dt), 1 - Math.exp(-dt / SWEEP_SMOOTH));
  } else {
    sweep.vel.set(0, 0, 0);
  }
  sweep.prev.copy(_sweepLocal);
  sweep.has = on;
  sweep.ahead.copy(sweep.vel).multiplyScalar(SWEEP_AHEAD);
  const most = SWEEP_MAX / Math.max(scale, 1e-6);
  if (sweep.ahead.lengthSq() > most * most) sweep.ahead.setLength(most);
  sweep.ahead.applyMatrix3(_sweepM3.setFromMatrix4(matrix));
  sweep.on = on && sweep.ahead.lengthSq() > SWEEP_MIN * SWEEP_MIN;
  return sweep.on;
}

/** This frame's lookahead over every grid and the strong hand from the hand's world position (grids prepared this frame). */
function updateSweeps(collision: GunCollision, handPos: THREE.Vector3, dt: number, on: boolean) {
  let any = false;
  for (let v = 0; v < collision.volumes.length; v += 1) {
    const volume = collision.volumes[v];
    let sweep = _sweeps.get(volume);
    if (!sweep) {
      sweep = makeSweep();
      _sweeps.set(volume, sweep);
    }
    _sweepList[v] = sweep;
    any = updateSweep(sweep, volume.node.matrixWorld, volume.inverse, volume.scale, handPos, dt, on) || any;
  }
  _rootInverse.copy(collision.root.matrixWorld).invert();
  any = updateSweep(_capSweep, collision.root.matrixWorld, _rootInverse, 1, handPos, dt, on && _capCount > 0) || any;
  return any;
}

/** The least distance from the point carried half and all the way along each grid's (and the strong hand's) lookahead. */
function sweptDistance(x: number, y: number, z: number) {
  let best = SDF_FAR;
  const volumes = _collision!.volumes;
  for (let v = 0; v < volumes.length; v += 1) {
    const volume = volumes[v];
    const sweep = _sweepList[v];
    if (!volume.active || !sweep || !sweep.on) continue;
    const a = sweep.ahead;
    best = Math.min(
      best,
      volumeDistance(volume, x + a.x, y + a.y, z + a.z),
      volumeDistance(volume, x + a.x * 0.5, y + a.y * 0.5, z + a.z * 0.5),
    );
  }
  if (_capCount > 0 && _capSweep.on) {
    const a = _capSweep.ahead;
    best = Math.min(best, capsuleDistance(x + a.x, y + a.y, z + a.z), capsuleDistance(x + a.x * 0.5, y + a.y * 0.5, z + a.z * 0.5));
  }
  return best;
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

/**
 * Root skin guard (pistols, `guard`): the first phalanx's skin by the
 * knuckle is the palm's (the palm contact moves the hand to clear it; the
 * knuckle barely moves it). But a knuckle or thumb base turned far (a stuck
 * finger opening fully, the thumb escaping) does carry it, and on a pistol's
 * crowded grip it is carried into the gun or the other hand. So it may come
 * up to the surface, or sink PALM_GIVE past where the palm contact left it,
 * no further: per point, the clearance it is allowed to lose below the gap.
 * Without the guard (the long guns, as before) it does not count at all.
 * Call with the finger loaded in its clip pose (after the palm contact).
 */
function takeRootAllowance(guard: boolean) {
  const finger = _finger!;
  for (let i = 0; i < finger.count; i += 1) {
    if (finger.phalanx[i] !== 0 || finger.fits[i]) {
      _rootAllow[i] = 0;
      continue;
    }
    if (!guard) {
      _rootAllow[i] = ROOT_FREE;
      continue;
    }
    const d = fitDistance(_world[i * 3], _world[i * 3 + 1], _world[i * 3 + 2]);
    _rootAllow[i] = CONTACT_GAP + PALM_GIVE + Math.max(0, -d);
  }
}
/** Allowance that never constrains (metres). */
const ROOT_FREE = 1;
const _rootAllow = new Float32Array(MAX_POINTS * 3);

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
    // The knuckle's own root skin (the palm's) counts too, but only against
    // going deeper than the palm contact left it (see takeRootAllowance).
    const phalanx = finger.phalanx[i];
    if (all ? phalanx !== j : !(phalanx === j || (phalanx === j + 1 && !finger.fits[i]))) continue;
    const root = phalanx === j && !finger.fits[i] && !all;
    if (root && j === 0 && _rootAllow[i] >= ROOT_FREE) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _c);
    // Distance from the joint's axis: how far the point moves per radian.
    const along = _c.dot(k);
    lever = Math.max(lever, _c.lengthSq() - along * along);
    _c.add(pivot);
    // The phalanx's own root skin (already fitted by the joint before) may come right up to the gun.
    const d = fitDistance(_c.x, _c.y, _c.z) + (root ? (j > 0 ? CONTACT_GAP : _rootAllow[i]) : 0);
    if (d < least) least = d;
  }
  _lever = Math.sqrt(lever);
  return least;
}

/** fitJoint: the open clearance band (metres below / above the gap) over which the stuck and free answers blend. */
const STUCK_BLEND_BELOW = 0.0012;
const STUCK_BLEND_ABOVE = 0.0006;
/** freeContact: last frame's contact is looked for this far either side (radians). */
const TRACK_RANGE = 10 * DEG;
const TRACK_BISECT_STEPS = 9;
/** leastBad: a kept choice may fall this far (metres of clearance) below the switch point. */
const PICK_HYSTERESIS = 0.0004;

/** Set by clearance(): the largest distance of the tested skin from the joint's axis (metres). */
let _lever = 0;

/**
 * The fitted turn of joint j (radians from the clip, + closes): from `open`
 * short of the clip, curl until the phalanx touches the gun, at most `close`
 * past the clip. No contact anywhere in that range: the clip curl (eased
 * back to it when contact comes only near the bound). Touching even fully
 * open: the least opening that gets near the best clearance.
 */
function fitJoint(j: number, open: number, close: number): number {
  // Always from fully open: the answer depends on this frame's pose only.
  const cOpen = clearance(j, -open);
  // Near the edge between "clears when open" and "cannot clear" the two
  // answers are blended by the open clearance, so the fit does not jump
  // from one to the other when the pose drifts across it.
  const blend = THREE.MathUtils.smoothstep(cOpen, CONTACT_GAP - STUCK_BLEND_BELOW, CONTACT_GAP + STUCK_BLEND_ABOVE);
  if (blend >= 1) return fadeAtBound(freeContact(j, open, cOpen, close), close);
  const bad = leastBad(j, open, close);
  if (j > 0) _stuckWeight = Math.max(_stuckWeight, 1 - blend);
  _finger!.track[j] = NaN;
  if (blend <= 0) return bad;
  const good = cOpen >= CONTACT_GAP ? fadeAtBound(contactFrom(j, -open, cOpen, close), close) : -open;
  return bad + (good - bad) * blend;
}

const _savedWorld = new Float32Array(MAX_POINTS * 3 * 3);
const _savedJoint = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const _savedAxis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

/** Saves the finger's scratch state (before its joints are fitted), for keepFinger. */
function saveScratch() {
  _savedWorld.set(_world.subarray(0, _finger!.count * 3));
  for (let j = 0; j < 3; j += 1) {
    _savedJoint[j].copy(_joint[j]);
    _savedAxis[j].copy(_axis[j]);
  }
}

function restoreScratch() {
  _world.set(_savedWorld.subarray(0, _finger!.count * 3));
  for (let j = 0; j < 3; j += 1) {
    _joint[j].copy(_savedJoint[j]);
    _axis[j].copy(_savedAxis[j]);
  }
}

/**
 * Hysteresis of a finger that cannot clear the gun (or the other hand): a
 * jammed finger has many about equally bad ways to lie, and a swaying hand
 * moves the best of them from one to another far away (a knuckle opened
 * with the middle joint straight, or the other way round), and a finger at
 * the edge of clearing between a jammed and a clear way. Last frame's whole
 * fit (every joint, with its repair) is kept while it is about as good: if
 * this frame's fit leaves the finger in, unless that is less deep by
 * KEEP_BAND; if it clears, while the kept one is within KEEP_BAND of
 * clearing and no further off the surface. _fitted holds the
 * fresh fit, the scratch state the finger as fitted (saveScratch: as it was before).
 */
function keepFinger(finger: Finger, close: number[]) {
  const last = finger.lastTotal;
  if (Number.isNaN(last[0])) {
    for (let j = 0; j < 3; j += 1) last[j] = _fitted[j];
    return;
  }
  const fresh = downstreamClearance(0, 0);
  for (let j = 0; j < 3; j += 1) {
    _keepLo[j] = -_open[j] - REPAIR_MAX;
    _keepHi[j] = close[j] + REPAIR_MAX;
    _keep[j] = THREE.MathUtils.clamp(last[j], _keepLo[j], _keepHi[j]);
  }
  let kept = keptClearance();
  if (!keepable(kept, fresh)) {
    // Nudged: the least change of each joint (a few small turns either way) that is good enough.
    for (let j = 0; j < 3 && !keepable(kept, fresh); j += 1) {
      const from = _keep[j];
      let bestAt = from;
      let best = kept;
      for (let i = 0; i < KEEP_NUDGE.length; i += 1) {
        const at = from + KEEP_NUDGE[i];
        if (at < _keepLo[j] || at > _keepHi[j]) continue;
        _keep[j] = at;
        const c = keptClearance();
        if (keepable(c, fresh)) {
          bestAt = at;
          best = c;
          break;
        }
        if (c > best + 1e-5) {
          bestAt = at;
          best = c;
        }
      }
      _keep[j] = bestAt;
      kept = best;
    }
  }
  if (keepable(kept, fresh)) {
    for (let j = 0; j < 3; j += 1) _fitted[j] = _keep[j];
  }
  for (let j = 0; j < 3; j += 1) last[j] = _fitted[j];
}

/** keepFinger: a kept fit about as good as the fresh one (see there). */
function keepable(kept: number, fresh: number) {
  return fresh < CONTACT_GAP
    ? kept >= fresh - KEEP_BAND
    : kept >= CONTACT_GAP - KEEP_BAND && kept <= fresh + KEEP_BAND;
}

/** The finger's least clearance with its joints turned by _keep (from the saved scratch state). */
function keptClearance() {
  restoreScratch();
  for (let j = 0; j < 3; j += 1) turnFrom(j, _offset[j] + _keep[j]);
  return downstreamClearance(0, 0);
}

const _keep = new Float32Array(3);
const _keepLo = new Float32Array(3);
const _keepHi = new Float32Array(3);
/** keepFinger: turns tried on a kept joint (smallest first). */
const KEEP_NUDGE = [3 * DEG, -3 * DEG, 6 * DEG, -6 * DEG, 10 * DEG, -10 * DEG];

/** keepFit: last frame's turn is kept while its clearance is within this much (metres) of the fresh answer's. */
const KEEP_BAND = 0.0006;

/**
 * Hysteresis of a joint's answer as a whole: a hand swaying on the gun moves
 * a stuck finger's best turn between far apart, nearly equally bad turns (the
 * whole range is searched afresh), and a contact by fractions of a
 * millimetre. Last frame's turn is kept while it is still about as good:
 * no deeper than the fresh answer by KEEP_BAND, and, where the fresh answer
 * is clear of the gun, no further off it either (a finger stays on the
 * surface). The answer only moves when that wins real clearance.
 */
function keepFit(j: number, fresh: number, open: number, close: number) {
  const finger = _finger!;
  const last = finger.lastFit[j];
  let at = fresh;
  if (!Number.isNaN(last) && last >= -open - 1e-6 && last <= close + 1e-6 && Math.abs(last - fresh) > 1e-5) {
    const cFresh = clearance(j, fresh);
    const cLast = clearance(j, last);
    const deeper = Math.min(cFresh, CONTACT_GAP) - Math.min(cLast, CONTACT_GAP);
    const further = cFresh >= CONTACT_GAP - 1e-5 ? cLast - Math.max(cFresh, CONTACT_GAP) : 0;
    if (deeper <= KEEP_BAND && further <= KEEP_BAND) at = last;
  }
  finger.lastFit[j] = at;
  return at;
}

/** Contact near the closing bound: ease back to the clip curl (no jump when it goes out of reach). */
function fadeAtBound(at: number, close: number) {
  const fadeFrom = close * 0.7;
  return at <= fadeFrom ? at : at * (close - at) / (close - fadeFrom);
}

/**
 * The contact turn of a joint that is clear when open. Hysteresis: a sweep
 * from fully open can meet the gun at quite different turns when the skin
 * passes near an edge, so while last frame's contact is still a contact
 * (clear just before it, touching just after it, within TRACK_RANGE) it is
 * kept, refined to this frame's pose; otherwise the sweep from open decides.
 */
function freeContact(j: number, open: number, cOpen: number, close: number) {
  const finger = _finger!;
  const last = finger.track[j];
  if (!Number.isNaN(last)) {
    const lo = Math.max(-open, last - TRACK_RANGE);
    const hi = Math.min(close, last + TRACK_RANGE);
    if (hi < close && clearance(j, lo) >= CONTACT_GAP && clearance(j, hi) < CONTACT_GAP) {
      // Fine enough that the answer does not depend on where last frame's
      // bracket fell (no creep of a still pose from frame to frame).
      const at = refineCrossing(j, hi, lo, CONTACT_GAP, TRACK_BISECT_STEPS);
      finger.track[j] = at;
      return at;
    }
  }
  const at = contactFrom(j, -open, cOpen, close);
  finger.track[j] = at < close ? at : NaN;
  return at;
}

/** From `at` (clear by `c`), curl until the phalanx touches the gun, at most `close`. */
function contactFrom(j: number, at: number, c: number, close: number): number {
  // Conservative advancement: no skin point moves further than lever x angle,
  // so turning by (clearance - gap) / lever cannot pass through the gun. A
  // bolder step is tried first; if it touches, bisect back to the contact.
  for (let i = 0; i < ADVANCE_STEPS; i += 1) {
    const step = (c - CONTACT_GAP) / Math.max(_lever, 0.005);
    if (step < ADVANCE_DONE) break;
    const probe = Math.min(at + step * ADVANCE_BOLD, close);
    const cp = clearance(j, probe);
    if (cp >= CONTACT_GAP) {
      if (probe >= close) return close;
      at = probe;
      c = cp;
      continue;
    }
    let bad = probe;
    let cBad = cp;
    for (let b = 0; b < BISECT_STEPS; b += 1) {
      const mid = (at + bad) * 0.5;
      const cm = clearance(j, mid);
      if (cm >= CONTACT_GAP) {
        at = mid;
        c = cm;
      } else {
        bad = mid;
        cBad = cm;
      }
    }
    // Between the last clear and touching turns, where the clearance meets the
    // gap (linear): the answer moves smoothly with the pose, not in bisection steps.
    const span = c - cBad;
    if (span > 1e-7) at += (bad - at) * THREE.MathUtils.clamp((c - CONTACT_GAP) / span, 0, 1);
    break;
  }
  return at;
}

/**
 * Phalanx j cannot clear the gun from fully open: the least turn either way
 * (opening, or curling up to `close`) that gets within CLEAR_SLACK of the
 * best clearance. The whole range is scanned every frame (never from last
 * frame's answer), so a still pose keeps one answer.
 */
function leastBad(j: number, open: number, close: number): number {
  if (j > 0) _stuck = true;
  _unclear = true;
  const finger = _finger!;
  let count = 0;
  // Candidates by growing turn: 0, -s, +s, -2s, +2s ... within [-open, close].
  _scanAt[count++] = 0;
  for (let x = SCAN_STEP; count < _scanAt.length - 1 && (x < open + SCAN_STEP || x < close + SCAN_STEP); x += SCAN_STEP) {
    if (x - SCAN_STEP < open) _scanAt[count++] = -Math.min(x, open);
    if (x - SCAN_STEP < close) _scanAt[count++] = Math.min(x, close);
  }
  for (let i = 0; i < count; i += 1) _scanClear[i] = clearance(j, _scanAt[i]);
  let best = -Infinity;
  let atClip = -Infinity;
  for (let i = 0; i < count; i += 1) {
    best = Math.max(best, _scanClear[i]);
    if (_scanAt[i] === 0) atClip = _scanClear[i];
  }
  const good = best - CLEAR_SLACK;
  const last = finger.pick[j];
  // Hysteresis (PICK_HYSTERESIS metres of clearance): the clip curl, or last
  // frame's cell, is kept a little past the point where it would be dropped.
  if (atClip >= good + (last === 0 ? -PICK_HYSTERESIS : PICK_HYSTERESIS)) {
    finger.pick[j] = 0;
    return 0;
  }
  // The least turn near the best; last frame's cell while it is still near
  // the best (hysteresis: no flipping between two equally good cells).
  let pick = 0;
  let pickSize = Infinity;
  for (let i = 0; i < count; i += 1) {
    if (last !== 0 && Math.abs(_scanAt[i] - last) < 1e-6 && _scanClear[i] >= good - PICK_HYSTERESIS) {
      pick = _scanAt[i];
      break;
    }
    if (_scanClear[i] >= good && Math.abs(_scanAt[i]) < pickSize) {
      pick = _scanAt[i];
      pickSize = Math.abs(pick);
    }
  }
  finger.pick[j] = pick;
  // Refine towards the clip: where between the cell and its inner neighbour the clearance meets `good`.
  const inner = pick - Math.sign(pick) * Math.min(SCAN_STEP, Math.abs(pick));
  return refineCrossing(j, inner, pick, good);
}

/**
 * Between `from` (below `level`, or anything) and `to` (clearance at or above
 * `level`), the turn nearest `from` where joint j's clearance reaches
 * `level`: bisection, then linear between the bracket.
 */
function refineCrossing(j: number, from: number, to: number, level: number, steps = BISECT_STEPS) {
  let cFrom = clearance(j, from);
  if (cFrom >= level) return from;
  let cTo = clearance(j, to);
  for (let b = 0; b < steps; b += 1) {
    const mid = (from + to) * 0.5;
    const cm = clearance(j, mid);
    if (cm >= level) {
      to = mid;
      cTo = cm;
    } else {
      from = mid;
      cFrom = cm;
    }
  }
  const span = cTo - cFrom;
  return span > 1e-7 ? from + (to - from) * THREE.MathUtils.clamp((level - cFrom) / span, 0, 1) : to;
}

const _scanAt = new Float32Array(32);
const _scanClear = new Float32Array(32);
/** Set when a later joint of the finger being fitted could not clear the gun (repairFinger then runs). */
let _stuck = false;
/** Any joint of the finger being fitted was left at its least bad turn (see Finger.unclear). */
let _unclear = false;
/** How stuck (0-1, see fitJoint's blend) the later joints of the finger being fitted are: the repair is scaled by it. */
let _stuckWeight = 0;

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
    if (phalanx < j || (phalanx === 0 && !finger.fits[i] && _rootAllow[i] >= ROOT_FREE)) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _c).add(pivot);
    least = Math.min(least, fitDistance(_c.x, _c.y, _c.z) + (phalanx === 0 && !finger.fits[i] ? _rootAllow[i] : 0));
  }
  return least;
}

/**
 * After the pass from the knuckle, a finger whose later phalanges still
 * cannot clear the gun (the joint before them left no room) has an earlier
 * joint turned, the least either way within REPAIR_MAX, until the rest of
 * the finger clears (or, failing that, the turn that helps most). The turn
 * goes into `turned`. The whole range is tried every frame.
 */
function repairFinger(open: number[], close: number[], turned: Float32Array) {
  turned.fill(0);
  const finger = _finger!;
  const start = downstreamClearance(1, 0);
  if (start >= CONTACT_GAP - 0.0003) {
    finger.repairKey = 0;
    return;
  }
  // Every joint and direction: the first scan step that clears, else the best one.
  let firstKey = 0;
  let firstAt = 0;
  let keptAt = 0;
  let bestKey = 0;
  let bestAt = 0;
  let best = start + CLEAR_SLACK;
  for (let j = 1; j >= 0; j -= 1) {
    for (let dir = -1; dir <= 1; dir += 2) {
      const key = j * 2 + (dir > 0 ? 1 : 0) + 1;
      const limit = dir > 0 ? close[j] : open[j];
      for (let x = SCAN_STEP; x <= Math.min(REPAIR_MAX, limit) + 1e-6; x += SCAN_STEP) {
        const at = dir * x;
        const c = downstreamClearance(j, at);
        if (c >= CONTACT_GAP) {
          // Scan order as before: the later joint first, the smallest turn, opening before closing.
          if (firstKey === 0 || x < Math.abs(firstAt) - 1e-6 || (Math.abs(x - Math.abs(firstAt)) < 1e-6 && j > ((firstKey - 1) >> 1))) {
            firstKey = key;
            firstAt = at;
          }
          if (key === finger.repairKey) keptAt = at;
          break;
        }
        if (c > best) {
          best = c;
          bestKey = key;
          bestAt = at;
        }
      }
    }
  }
  let key = firstKey;
  let at = firstAt;
  if (keptAt !== 0) {
    key = finger.repairKey;
    at = keptAt;
  } else if (key === 0) {
    key = bestKey;
    at = bestAt;
  }
  finger.repairKey = key;
  if (key === 0) return;
  const j = (key - 1) >> 1;
  if (downstreamClearance(j, at) >= CONTACT_GAP) {
    // The least turn within the step that clears (moves smoothly with the pose).
    let from = at - Math.sign(at) * SCAN_STEP;
    let to = at;
    let cFrom = downstreamClearance(j, from);
    let cTo = downstreamClearance(j, to);
    for (let b = 0; b < BISECT_STEPS && cFrom < CONTACT_GAP; b += 1) {
      const mid = (from + to) * 0.5;
      const cm = downstreamClearance(j, mid);
      if (cm >= CONTACT_GAP) {
        to = mid;
        cTo = cm;
      } else {
        from = mid;
        cFrom = cm;
      }
    }
    const span = cTo - cFrom;
    at = cFrom >= CONTACT_GAP ? from : span > 1e-7 ? from + (to - from) * THREE.MathUtils.clamp((CONTACT_GAP - cFrom) / span, 0, 1) : to;
  }
  at *= _stuckWeight;
  turned[j] = at;
  turnFrom(j, at);
}

/** Restores the clip pose under last frame's fit (if the mixer left a bone alone), else takes the new clip pose. */
function takeBase(finger: Finger) {
  for (let j = 0; j < 3; j += 1) {
    const bone = finger.bones[j];
    if (finger.hasWritten && bone.quaternion.equals(finger.written[j])) bone.quaternion.copy(finger.base[j]);
    else finger.base[j].copy(bone.quaternion);
  }
}

/**
 * The trigger finger's rest line in the hand frame: the bind pose's (the
 * base grip's), turned back by the stance's grip turn as the gun now lies
 * in the hand (the hand turned on the grip carries the line with it; the
 * finger keeps its place on the gun). _handQuat must hold the hand's world rotation.
 */
function restLine(finger: Finger, out: THREE.Vector3) {
  out.copy(finger.restDirHand!);
  const collision = _collision;
  if (!collision) return out;
  collision.root.matrixWorld.decompose(_tmpPos, _gunQuat, _tmpScale);
  // World: hand -> gun root -> unturn -> back; hand frame: Hinv Wr U Wr^-1 H.
  _restTurn.copy(_handQuat).invert().multiply(_gunQuat).multiply(collision.gripUnturn);
  _gunQuat.invert();
  _restTurn.multiply(_gunQuat).multiply(_handQuat);
  return out.applyQuaternion(_restTurn);
}
const _restTurn = new THREE.Quaternion();

/** Swing of the index's first phalanx about the palm normal from its rest line (radians), hand frame. */
function indexSwing(hand: HandFit, finger: Finger) {
  _v.subVectors(_joint[1], _joint[0]).applyQuaternion(_q.copy(_handQuat).invert());
  _v.addScaledVector(hand.palmNHand, -_v.dot(hand.palmNHand));
  restLine(finger, _w);
  _w.addScaledVector(hand.palmNHand, -_w.dot(hand.palmNHand));
  return Math.atan2(_c.crossVectors(_w, _v).dot(hand.palmNHand), _w.dot(_v));
}

/** Thumbs forward (collision.thumbForward): the strong thumb's base turns at most this much. */
const THUMB_FORWARD_MAX = 75 * DEG;
const _gunQuat = new THREE.Quaternion();
const _thumbDir = new THREE.Vector3();
const _thumbAim = new THREE.Vector3();

/**
 * The strong thumb on a thumbs-forward gun (collision.thumbForward): the
 * clips' rifle grip wraps it up over the back of the grip, which an aimed
 * pistol's rear sight (or the Breach's comb) brings to the eye. Its base
 * turns (in the hand's frame) so the thumb, base to last joint, points
 * along the barrel and a little down, laid along the left of the frame
 * below the slide; the escape and the joint fit then keep it on the
 * surface. Found from this frame's clip pose only (_finger loaded); the turn
 * is in the base bone's parent frame, scaled by the hand's IK weight.
 */
function thumbForward(finger: Finger, collision: GunCollision | null, weight: number, dt: number) {
  _forwardTarget.set(0, 0, 0);
  if (collision) {
    collision.root.matrixWorld.decompose(_tmpPos, _gunQuat, _tmpScale);
    _thumbAim.set(0, -collision.thumbForward, 1).normalize().applyQuaternion(_gunQuat);
    finger.bones[0].parent!.matrixWorld.decompose(_tmpPos, _q, _tmpScale);
    _q.invert();
    _thumbAim.applyQuaternion(_q);
    _thumbDir.subVectors(_joint[2], _joint[0]).applyQuaternion(_q);
    if (_thumbDir.lengthSq() > 1e-12) {
      _thumbDir.normalize();
      _forwardFull.setFromUnitVectors(_thumbDir, _thumbAim);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(_forwardFull.w)));
      const sin = Math.sqrt(Math.max(0, 1 - _forwardFull.w * _forwardFull.w));
      if (angle > 1e-5 && sin > 1e-6) {
        const sign = _forwardFull.w < 0 ? -1 : 1;
        _forwardTarget.set(_forwardFull.x, _forwardFull.y, _forwardFull.z)
          .multiplyScalar(sign / sin * Math.min(angle, THUMB_FORWARD_MAX) * weight);
      }
    }
  }
  // Smoothed like the thumb's escape (a rotation vector), so a pose change turns it at a finger's pace.
  const e = finger.forwardVec;
  _turnFrom.copy(e);
  e.set(
    smoothDamp(e.x, _forwardTarget.x, finger.forwardRate, 0, CLOSE_TIME, dt),
    smoothDamp(e.y, _forwardTarget.y, finger.forwardRate, 1, CLOSE_TIME, dt),
    smoothDamp(e.z, _forwardTarget.z, finger.forwardRate, 2, CLOSE_TIME, dt),
  );
  capTurn(_turnFrom, e, finger.forwardRate, dt);
  const turn = e.length();
  if (turn < 1e-5) return;
  finger.forward.setFromAxisAngle(_thumbDir.copy(e).divideScalar(turn), turn);
  finger.hasForward = true;
}
const _forwardTarget = new THREE.Vector3();

const _forwardFull = new THREE.Quaternion();

const _escapeAxis = new THREE.Vector3();
const _escapeTurnLocal = new THREE.Vector3();
/** Escape passes per frame for the thumb (see thumbEscape). */
const ESCAPE_PASSES = 3;
/** Thumb escape backlash band (see thumbEscape). */
const ESCAPE_BAND = 4 * DEG;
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
    const root = finger.phalanx[i] === 0 && !finger.fits[i];
    if (root && _rootAllow[i] >= ROOT_FREE) continue;
    _v.fromArray(_world, i * 3).sub(pivot);
    rotate(_v, k, c, s, _c);
    if (!root) lever = Math.max(lever, _c.lengthSq());
    _c.add(pivot);
    least = Math.min(least, fitDistance(_c.x, _c.y, _c.z) + (root ? _rootAllow[i] : 0));
  }
  _lever = Math.sqrt(lever);
  return least;
}

/**
 * Thumb base joint: if the thumb's skin is in the gun, the turn (radians,
 * about `outAxis`, world) that takes it out along the gun's surface normal
 * (every skin point in the gun weighted by its depth), the least that clears
 * it (or gets near the best).
 */
function escapeTurn(outAxis: THREE.Vector3): number {
  const finger = _finger!;
  // The way out: every point in the gun pulls along the gun's normal there,
  // weighted by its depth (no single deepest point switching from frame to frame).
  outAxis.set(0, 0, 0);
  let least = Infinity;
  let lever = 0;
  for (let i = 0; i < finger.count; i += 1) {
    if (finger.phalanx[i] === 0 && !finger.fits[i]) continue;
    _v.fromArray(_world, i * 3);
    const d = fitDistance(_v.x, _v.y, _v.z);
    if (d < least) least = d;
    if (d >= CONTACT_GAP || !gunNormal(_v, _gradient)) continue;
    _deepest.subVectors(_v, _joint[0]);
    lever = Math.max(lever, _deepest.length());
    // Weighted by the square of the depth: the deepest points lead.
    outAxis.addScaledVector(_deepest.cross(_gradient).normalize(), (CONTACT_GAP - d) * (CONTACT_GAP - d));
  }
  if (least >= CONTACT_GAP || outAxis.lengthSq() < 1e-14) return 0;
  outAxis.normalize();
  // From inside, a turn of (gap - clearance) / lever is the least that could clear: step by it.
  let at = 0;
  let c = least;
  let best = least;
  let bestAt = 0;
  const reach = Math.max(lever, 0.01);
  for (let i = 0; i < ADVANCE_STEPS && at < _escapeMax; i += 1) {
    const prev = at;
    const prevC = c;
    at = Math.min(_escapeMax, at + Math.max((CONTACT_GAP - c) / reach, SCAN_STEP * 0.25));
    c = turnedClearance(outAxis, at);
    if (c >= CONTACT_GAP) {
      // Where between the last two turns the clearance reaches the gap (linear).
      const span = c - prevC;
      return span > 1e-7 ? prev + (at - prev) * THREE.MathUtils.clamp((CONTACT_GAP - prevC) / span, 0, 1) : at;
    }
    if (c > best + CLEAR_SLACK) {
      best = c;
      bestAt = at;
    }
  }
  return bestAt;
}

/**
 * The thumb's base joint turn out of the gun: found afresh every frame from
 * the clip pose (escapeTurn), as a rotation vector in the bone's frame, then
 * smoothed and applied to the scratch state. _jointQuat must hold the bone's
 * world rotation.
 */
function thumbEscape(finger: Finger, collision: GunCollision | null, weight: number, dt: number, capped: boolean) {
  finger.bones[0].matrixWorld.decompose(_tmpPos, _jointQuat, _tmpScale);
  _escapeLocal.set(0, 0, 0);
  if (collision) {
    // A few passes, each from the thumb as turned so far (a thumb against two
    // faces of the gun needs more than one way out); then the scratch state
    // goes back to the clip pose, and the smoothed turn is applied below.
    _q.copy(_jointQuat).invert();
    for (let pass = 0; pass < ESCAPE_PASSES; pass += 1) {
      const more = escapeTurn(_escapeAxis);
      if (!(more > 0)) break;
      turnWhole(_escapeAxis, more);
      _escapeLocal.add(_escapeTurnLocal.copy(_escapeAxis).applyQuaternion(_q).multiplyScalar(more));
      if (_escapeLocal.length() >= _escapeMax) {
        _escapeLocal.setLength(_escapeMax);
        break;
      }
    }
    _escapeLocal.multiplyScalar(weight);
    loadFinger(finger);
  }
  // Backlash: the held target only follows once the fresh one has moved more
  // than ESCAPE_BAND away, so the small wander of a sensitive escape (two gun
  // faces trading the lead) does not reach the thumb.
  const held = finger.escapeHeld;
  _escapeTurnLocal.subVectors(_escapeLocal, held);
  const off = _escapeTurnLocal.length();
  if (off > ESCAPE_BAND) held.addScaledVector(_escapeTurnLocal, (off - ESCAPE_BAND) / off);
  else if (_escapeLocal.lengthSq() < 1e-10) held.set(0, 0, 0);
  else if (collision && off > 1e-4 && escapeClearance(held) < Math.min(escapeClearance(_escapeLocal), CONTACT_GAP) - ESCAPE_KEEP) {
    // The held turn leaves the thumb in the gun where the fresh one would
    // not: no play then (the thumb would stay in by up to the band's sweep).
    held.copy(_escapeLocal);
  }
  _escapeLocal.copy(held);
  const e = finger.escape;
  _turnFrom.copy(e);
  const time = _escapeLocal.lengthSq() > e.lengthSq()
    ? (_reloadFit ? RELOAD_OPEN_TIME : OPEN_TIME)
    : (_reloadFit ? RELOAD_CLOSE_TIME : CLOSE_TIME);
  e.set(
    smoothDamp(e.x, _escapeLocal.x, finger.escapeRate, 0, time, dt),
    smoothDamp(e.y, _escapeLocal.y, finger.escapeRate, 1, time, dt),
    smoothDamp(e.z, _escapeLocal.z, finger.escapeRate, 2, time, dt),
  );
  if (capped) capTurn(_turnFrom, e, finger.escapeRate, dt);
  const angle = e.length();
  if (angle > 1e-6) turnWhole(_escapeAxis.copy(e).divideScalar(angle).applyQuaternion(_jointQuat), angle);
}

/**
 * The strong thumb base's smoothed turns (rotation vectors) change at most at
 * a finger's pace (MAX_JOINT_SPEED), as the joint curls do: a target that
 * jumps (the hand kicked by a shot) does not flick the thumb. (The support
 * thumb, on the strong hand, clears it as fast as it must.)
 */
function capTurn(from: THREE.Vector3, to: THREE.Vector3, rate: Float32Array, dt: number) {
  _turnStep.subVectors(to, from);
  const step = _turnStep.length();
  const maxStep = MAX_JOINT_SPEED * dt;
  if (step <= maxStep) return;
  _turnStep.multiplyScalar(maxStep / step);
  to.addVectors(from, _turnStep);
  rate[0] = _turnStep.x / dt;
  rate[1] = _turnStep.y / dt;
  rate[2] = _turnStep.z / dt;
}
const _turnFrom = new THREE.Vector3();
const _turnStep = new THREE.Vector3();

/** Least clearance of the thumb (scratch at the clip pose) turned by `local`, a rotation vector in its base bone's frame (_jointQuat). */
function escapeClearance(local: THREE.Vector3) {
  const angle = local.length();
  if (angle < 1e-6) return turnedClearance(_escapeAxis.set(1, 0, 0), 0);
  return turnedClearance(_escapeAxis.copy(local).divideScalar(angle).applyQuaternion(_jointQuat), angle);
}
/** The held escape may leave the thumb at most this much (metres) deeper than the fresh one. */
const ESCAPE_KEEP = 0.0006;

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
/** palmDepth counts every first phalanx's skin (palmSettle: what the fitted fingers could not clear). */
let _settling = false;
/** palmDepth measures the hand moved by this much (world metres): the push so far. */
const _palmOffset = new THREE.Vector3();
const _palmWorld = new Float32Array((MAX_PALM_POINTS + 15 * MAX_POINTS) * 3);
const _palmDepth = new Float32Array(MAX_PALM_POINTS + 15 * MAX_POINTS);
let _palmCount = 0;

function addPalmPoint(p: THREE.Vector3) {
  if (_palmCount >= _palmDepth.length) return;
  p.add(_palmOffset);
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
    if (hand.triggerMoving && finger.restDirHand) continue;
    for (let i = 0; i < finger.count; i += 1) {
      // Wrapping (a slim grip, or the other hand): the first phalanges too
      // (wrapping the other hand, the thumb's as well: it lies on the strong
      // hand's thumb and finger tips, which turning it cannot clear).
      // Settling, a finger the fit could not clear: all of its skin.
      if (!(_settling && finger.unclear) && (finger.phalanx[i] !== 0 || (finger.fits[i] && !(wrap && finger.index >= 2) && !(_capCount > 0) && !_settling))) continue;
      addPalmPoint(_v.fromArray(finger.points, i * 3).applyMatrix4(finger.bones[finger.phalanx[i]].matrixWorld));
    }
  }
  let deepest = 0;
  for (let i = 0; i < _palmCount; i += 1) deepest = Math.max(deepest, _palmDepth[i]);
  if (deepest <= 0) return 0;
  for (let i = 0; i < _palmCount; i += 1) {
    // The deepest points set the way out; the weight fades in from half the
    // deepest depth (no point drops in or out of the sum at once).
    const weight = _palmDepth[i] - deepest * 0.5;
    if (weight <= 0) continue;
    if (gunNormal(_v.fromArray(_palmWorld, i * 3), _gradient)) out.addScaledVector(_gradient, weight);
  }
  if (out.lengthSq() < 1e-14) return 0;
  out.normalize();
  return deepest;
}

/**
 * Moves a hand whose palm sinks into the gun out along the gun's surface.
 * The push is found on the hand as the arm IK left it this frame (the hand
 * only translates: the IK keeps its rotation), smoothed in the gun's frame,
 * and applied with one re-solve of the arm.
 */
function palmContact(hand: HandFit, chain: ArmChain, weight: number, dt: number) {
  hand.push = findPalmPush(hand, hand.pushInHand ? RELOAD_MAX_PUSH : PALM_MAX_PUSH);
  smoothPush(hand, weight, hand.pushLocal, hand.pushRate, dt);
  const p = hand.pushLocal;
  if (hand.side === "right") ikCorrections.pushRight = p.length() * 1000;
  else ikCorrections.pushLeft = p.length() * 1000;
  applyPush(hand, chain, p);
}

/** Push passes (palmDepth) from the hand as posed now: the push into _pushTotal (world), its length returned. */
function findPalmPush(hand: HandFit, maxPush: number) {
  _pushTotal.set(0, 0, 0);
  _palmOffset.set(0, 0, 0);
  for (let pass = 0; pass < PALM_PASSES; pass += 1) {
    const depth = palmDepth(hand, _pushDir);
    if (depth < 0.0003) break;
    const step = Math.min(depth, maxPush - _pushTotal.length());
    if (step <= 1e-5) break;
    _pushTotal.addScaledVector(_pushDir, step);
    _palmOffset.copy(_pushTotal);
  }
  _palmOffset.set(0, 0, 0);
  return _pushTotal.length();
}

/** _pushTotal (world) x weight into the push frame (hand.pushFrame), and `local` smoothed towards it there (it rides the gun, or the hand). */
function smoothPush(hand: HandFit, weight: number, local: THREE.Vector3, rate: Float32Array, dt: number) {
  _pushQuat.copy(hand.pushFrame);
  const time = hand.pushInHand ? RELOAD_PUSH_TIME : PUSH_TIME;
  _pushTotal.multiplyScalar(weight).applyQuaternion(_q.copy(_pushQuat).invert());
  local.set(
    smoothDamp(local.x, _pushTotal.x, rate, 0, time, dt),
    smoothDamp(local.y, _pushTotal.y, rate, 1, time, dt),
    smoothDamp(local.z, _pushTotal.z, rate, 2, time, dt),
  );
}

/** Moves the hand by `local` (push frame; _pushQuat current) and re-solves the arm. */
function applyPush(hand: HandFit, chain: ArmChain, local: THREE.Vector3) {
  if (local.lengthSq() < 1e-12) return;
  hand.hand.matrixWorld.decompose(_wrist, _wristQuat, _tmpScale);
  _wrist.add(_pushTotal.copy(local).applyQuaternion(_pushQuat));
  // keepElbow 1: the elbow stays in the plane the stance solve gave it.
  solveArmIK(chain, _wrist, _wristQuat, _pole, 1, 1);
}

/**
 * After the fingers are fitted: skin of a first phalanx that no turn of the
 * knuckle clears (a knuckle the grip turn sank into the grip, a stuck finger
 * opening at the knuckle, or the support hand's thumb base turned out into
 * the strong hand). The hand is then moved out a little more, the same way
 * as palmContact, found afresh from this frame's fitted fingers (every first
 * phalanx's skin) and smoothed on its own; the fingers ride along.
 */
function palmSettle(hand: HandFit, chain: ArmChain, weight: number, dt: number) {
  _settling = true;
  const settle = findPalmPush(hand, SETTLE_MAX_PUSH);
  _settling = false;
  smoothPush(hand, weight, hand.settleLocal, hand.settleRate, dt);
  hand.push += settle;
  if (hand.settleLocal.lengthSq() < 1e-12) return;
  applyPush(hand, chain, hand.settleLocal);
  hand.hand.updateMatrixWorld(true);
}
/** Most the settle push moves a hand (metres). */
const SETTLE_MAX_PUSH = 0.012;

const _pushQuat = new THREE.Quaternion();
const _frameTurn = new THREE.Quaternion();

/**
 * This frame's push frame (HandFit.pushFrame): the gun's root, or the hand's
 * own rotation for a reload's left hand. Switching carries the pushes over
 * (same world offset), so nothing jumps.
 */
function setPushFrame(hand: HandFit, collision: GunCollision | null, inHand: boolean) {
  if (inHand) hand.hand.matrixWorld.decompose(_tmpPos, _frameTurn, _tmpScale);
  else if (collision) collision.root.matrixWorld.decompose(_tmpPos, _frameTurn, _tmpScale);
  else _frameTurn.identity();
  if (inHand !== hand.pushInHand) {
    // Old frame's rotation this frame: local' = new^-1 old local.
    if (hand.pushInHand) hand.hand.matrixWorld.decompose(_tmpPos, _q, _tmpScale);
    else if (collision) collision.root.matrixWorld.decompose(_tmpPos, _q, _tmpScale);
    else _q.identity();
    _q.premultiply(_pushQuat.copy(_frameTurn).invert());
    hand.pushLocal.applyQuaternion(_q);
    hand.settleLocal.applyQuaternion(_q);
    turnRate(hand.pushRate, _q);
    turnRate(hand.settleRate, _q);
    hand.pushInHand = inHand;
  }
  hand.pushFrame.copy(_frameTurn);
}

function turnRate(rate: Float32Array, turn: THREE.Quaternion) {
  _v.fromArray(rate).applyQuaternion(turn);
  rate[0] = _v.x;
  rate[1] = _v.y;
  rate[2] = _v.z;
}

/** Eases a hand's palm push back to none (no gun, or the palm contact is off). */
function relaxPalm(hand: HandFit, dt: number) {
  relaxPush(hand.pushLocal, hand.pushRate, dt);
}

function relaxPush(p: THREE.Vector3, rate: Float32Array, dt: number) {
  p.set(
    smoothDamp(p.x, 0, rate, 0, PUSH_TIME, dt),
    smoothDamp(p.y, 0, rate, 1, PUSH_TIME, dt),
    smoothDamp(p.z, 0, rate, 2, PUSH_TIME, dt),
  );
}

function fitHand(
  hand: HandFit,
  chain: ArmChain | null,
  collision: GunCollision | null,
  weight: number,
  palmWeight: number,
  triggerTarget: number,
  dt: number,
  reload = false,
  held: GunHandTargets | null = null,
) {
  const fingers = hand.fingers;
  _reloadFit = reload;
  // A flat-palm moment of the reload (GunHandTargets.palmSlap): the fingers stay open.
  _slap = reload && (held?.palmSlap ?? false);
  _moving = reload && (held?.handMoving ?? false);
  let heldVolume: SdfVolume | null = null;
  const heldNode = held?.heldNode ?? null;
  if (collision && heldNode) for (const v of collision.volumes) if (v.node === heldNode) heldVolume = v;
  for (let f = 0; f < fingers.length; f += 1) takeBase(fingers[f]);
  hand.trigger = THREE.MathUtils.clamp(
    smoothDamp(hand.trigger, hand.side === "right" ? triggerTarget : 0, hand.triggerRate, 0, TRIGGER_TIME, dt),
    0,
    1,
  );
  if (hand.side === "right") ikCorrections.trigger = hand.trigger;
  hand.triggerMoving = hand.side === "right" && Math.abs(triggerTarget - hand.trigger) > 0.02;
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
      finger.deltaRate.fill(0);
      finger.swing = 0;
      finger.escape.set(0, 0, 0);
      finger.escapeRate.fill(0);
      finger.escapeHeld.set(0, 0, 0);
      finger.forwardVec.set(0, 0, 0);
      finger.forwardRate.fill(0);
      finger.track.fill(NaN);
      finger.lastFit.fill(NaN);
      finger.lastTotal.fill(NaN);
      finger.reloadTarget.fill(NaN);
      finger.pick.fill(0);
      finger.unclear = false;
      finger.repairKey = 0;
    }
    hand.pushLocal.set(0, 0, 0);
    hand.pushRate.fill(0);
    hand.settleLocal.set(0, 0, 0);
    hand.settleRate.fill(0);
    return;
  }
  setPushFrame(hand, collision, reload);
  _collision = collision;
  if (collision) {
    hand.hand.getWorldPosition(_tmpPos);
    focusGunCollision(collision, _tmpPos, HAND_REACH);
  }
  // A carried part is not pushed against: it is seated on the palm after (seatHeldPart).
  const heldActive = heldVolume?.active ?? false;
  if (heldVolume) heldVolume.active = false;
  if (collision && chain && fingerFitOptions.palm) {
    palmContact(hand, chain, palmWeight * weight, dt);
  } else {
    relaxPalm(hand, dt);
  }
  if (heldVolume && held) {
    heldVolume.active = heldActive;
    // On the hand as the arm and the push left it (the targets' wrist may be out of reach).
    hand.hand.matrixWorld.decompose(_tmpPos, _handQuat, _tmpScale);
    placeHeldPart(heldVolume.node, _tmpPos, _handQuat, held.heldOffset, held.heldTurn);
    seatHeldPart(hand, heldVolume, dt);
  } else {
    hand.heldOffset = 0;
  }
  hand.hand.matrixWorld.decompose(_tmpPos, _handQuat, _tmpScale);
  // The reload's fingers look ahead along the hand's motion over the gun (palm push and seat above do not).
  _sweepOn = collision !== null && hand.side === "left" && updateSweeps(collision, _tmpPos, dt, reload);
  _escapeMax = hand.side === "left" && !reload && collision?.wrapGrip ? SUPPORT_THUMB_ESCAPE_MAX : THUMB_ESCAPE_MAX;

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
    // Strong thumb on a thumbs-forward gun: its base turns it along the frame first.
    finger.hasForward = false;
    if (finger.index === 0 && hand.side === "right" && finger.bones[0].parent) {
      thumbForward(finger, collision && collision.thumbForward > 0 ? collision : null, weight, dt);
      if (finger.hasForward) {
        finger.bones[0].quaternion.premultiply(finger.forward);
        finger.bones[0].updateMatrixWorld(true);
        loadFinger(finger);
      }
    }
    if (collision) takeRootAllowance(collision.wrapGrip);
    // Thumb: its base joint turns out of the gun first (eased, as a rotation vector in its own frame).
    if (finger.index === 0) thumbEscape(finger, collision, weight, dt, hand.side === "right");
    if (collision) saveScratch();
    solveFinger(finger, collision, trigger);
    // (The strong hand only, and not its trigger finger on or going onto the trigger: the hand is not moved for it.)
    finger.unclear = _unclear && collision !== null && trigger === 0 && hand.side === "right";
    let lagging = false;
    for (let j = 0; j < 3; j += 1) {
      let target = _offset[j] + _fitted[j] * weight;
      // Reload: a closing target waits for RELOAD_BACKLASH (see there), and for the hand to arrive.
      const kept = finger.reloadTarget[j];
      if (_reloadFit) {
        if (Number.isNaN(kept) || target < kept) finger.reloadTarget[j] = target;
        else if (!_moving && target - kept > RELOAD_BACKLASH) finger.reloadTarget[j] = target - RELOAD_BACKLASH;
        target = finger.reloadTarget[j];
      } else {
        finger.reloadTarget[j] = NaN;
      }
      finger.target[j] = target;
      const current = finger.delta[j];
      const moving = finger.restDirHand !== null && hand.triggerMoving;
      if (moving) {
        // Onto or off the trigger: the joints take this frame's fit at once
        // (fitted for this frame's swing), so the finger goes round the guard
        // as the fit finds the way rather than lagging through it.
        finger.delta[j] = target;
        finger.deltaRate[j] = 0;
        continue;
      }
      // (The reload's left hand lets go fast: it leaves one part for the next.)
      const time = target < current ? (_reloadFit ? RELOAD_OPEN_TIME : OPEN_TIME) : CLOSE_TIME;
      const next = smoothDamp(current, target, finger.deltaRate, j, time, dt);
      // A target that jumps (a contact found or lost) still turns the joint at a finger's pace.
      const maxStep = (_reloadFit && target < current ? RELOAD_OPEN_SPEED : MAX_JOINT_SPEED) * dt;
      _from[j] = current;
      if (Math.abs(next - current) > maxStep) {
        finger.delta[j] = current + Math.sign(next - current) * maxStep;
        finger.deltaRate[j] = Math.sign(next - current) * maxStep / dt;
      } else {
        finger.delta[j] = next;
      }
      if (Math.abs(target - finger.delta[j]) > CATCH_LAG) lagging = true;
    }
    // The support hand only: the strong hand's fingers keep a finger's pace (they would flick with each shot's kick).
    if (lagging && collision && hand.side === "left") catchUp(finger, dt);
    // Write: each joint turns about its own flexion axis, in its own frame.
    for (let j = 0; j < 3; j += 1) {
      const bone = finger.bones[j];
      bone.quaternion.copy(finger.base[j]);
      if (j === 0 && finger.swing !== 0) bone.quaternion.premultiply(_swingQuat.setFromAxisAngle(hand.palmNHand, finger.swing));
      if (j === 0 && finger.hasForward) bone.quaternion.premultiply(finger.forward);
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
  _sweepOn = false;
  // Out of the gun (and the strong hand) with the fingers as fitted.
  if (collision && chain && fingerFitOptions.palm) {
    if (heldVolume) heldVolume.active = false;
    palmSettle(hand, chain, palmWeight * weight, dt);
    if (heldVolume) heldVolume.active = heldActive;
  } else if (hand.settleLocal.lengthSq() > 0) {
    relaxPush(hand.settleLocal, hand.settleRate, dt);
    if (chain && hand.settleLocal.lengthSq() > 1e-12) {
      _pushQuat.copy(hand.pushFrame);
      applyPush(hand, chain, hand.settleLocal);
      hand.hand.updateMatrixWorld(true);
    }
  }
}

/**
 * Fits one finger's joints (scratch state saved at the pose to fit from):
 * the joint fits with their hysteresis, the repair of a stuck finger, and
 * the whole finger's hysteresis. Into _offset, _fitted, _close.
 */
function solveFinger(finger: Finger, collision: GunCollision | null, trigger: number) {
  _stuck = false;
  _unclear = false;
  _stuckWeight = 0;
  _repair.fill(0);
  // A pistol reload's left hand may open all the way (off the strong hand round the grip it brings the magazine to).
  const open = _reloadFit && collision?.wrapGrip ? (finger.index === 0 ? THUMB_OPEN_RELOAD : FINGER_OPEN_RELOAD) : finger.open;
  for (let j = 0; j < 3; j += 1) _open[j] = open[j];
  for (let j = 0; j < 3; j += 1) {
    const offset = trigger * TRIGGER_CURL[j];
    turnFrom(j, offset);
    _offset[j] = offset;
    _fitted[j] = 0;
    _close[j] = finger.restDirHand
      ? THREE.MathUtils.lerp(INDEX_REST_CLOSE, finger.close[j], trigger)
      : finger.close[j];
    if (_slap && finger.index > 0) _close[j] = Math.min(_close[j], 0);
    if (collision) {
      _fitted[j] = keepFit(j, fitJoint(j, _open[j], _close[j]), _open[j], _close[j]);
      turnFrom(j, _fitted[j]);
    } else {
      finger.lastFit[j] = NaN;
    }
  }
  if (_stuck) ikCorrections.stuck += 1;
  if (finger.index === 0) ikCorrections.escape += finger.escape.length() / DEG;
  if (collision && _stuck) {
    repairFinger(_open, _close, _repair);
    for (let j = 0; j < 2; j += 1) _fitted[j] += _repair[j];
  }
  if (collision) keepFinger(finger, _close);
  else finger.lastTotal.fill(NaN);
}

/**
 * A support-hand finger lagging its target (the smoothing, MAX_JOINT_SPEED) that is left
 * in the gun by more than CATCH_DEPTH where its target clears by that much
 * more goes straight for the target this frame, CATCH_SPEED times as fast
 * as the cap (a new way out, found after the hand moved on the gun, is taken
 * in a frame or two rather than dragged through the gun).
 */
function catchUp(finger: Finger, dt: number) {
  restoreScratch();
  for (let j = 0; j < 3; j += 1) turnFrom(j, finger.delta[j]);
  const applied = downstreamClearance(0, 0);
  if (applied >= -CATCH_DEPTH) return;
  restoreScratch();
  for (let j = 0; j < 3; j += 1) turnFrom(j, finger.target[j]);
  const target = downstreamClearance(0, 0);
  if (target < applied + CATCH_DEPTH) return;
  const maxStep = MAX_JOINT_SPEED * CATCH_SPEED * dt;
  for (let j = 0; j < 3; j += 1) {
    const step = THREE.MathUtils.clamp(finger.target[j] - _from[j], -maxStep, maxStep);
    finger.delta[j] = _from[j] + step;
    finger.deltaRate[j] = step / dt;
  }
}
const CATCH_DEPTH = 0.0008;
const CATCH_SPEED = 3;
/** The reload's left palm works flat (GunHandTargets.palmSlap). */
let _slap = false;
/** The reload's left hand is going from part to part (GunHandTargets.handMoving): its fingers do not close. */
let _moving = false;
/** A joint this far (radians) from its target counts as lagging. */
const CATCH_LAG = 2 * DEG;
const _from = new Float32Array(3);

const _gaps = new Float32Array(5);
const _gunGaps = new Float32Array(5);
const _offset = new Float32Array(3);
const _fitted = new Float32Array(3);
const _close = [0, 0, 0];
const _repair = new Float32Array(3);
let _costStart = 0;

/** Each finger's least skin clearance as posed now (diagnostics). */
function measureHand(hand: HandFit) {
  _gaps.fill(Infinity);
  _gunGaps.fill(Infinity);
  hand.hand.getWorldPosition(_tmpPos);
  focusGunCollision(_collision!, _tmpPos, HAND_REACH);
  const caps = _capCount;
  for (let f = 0; f < hand.fingers.length; f += 1) {
    const finger = hand.fingers[f];
    loadFinger(finger);
    let least = Infinity;
    let gun = Infinity;
    for (let j = 0; j < 3; j += 1) {
      least = Math.min(least, clearance(j, 0, true));
      _capCount = 0;
      gun = Math.min(gun, clearance(j, 0, true));
      _capCount = caps;
    }
    _gaps[finger.index] = least;
    _gunGaps[finger.index] = gun;
  }
  palmDepth(hand, _pushDir);
  recordFingerFit(hand.side, _gaps, _gunGaps, _palmLeast, hand.push);
}

/**
 * Fits the hands of a gt_rig character to the gun in them, after the arm IK:
 * palms out of the gun, then the fingers onto it. `collision` null (no gun
 * in the hands) eases the fingers back to the clips. `trigger` (0-1): the
 * right index goes onto the trigger. Weights are the arm IK weights;
 * `leftPalm` (0-1) lets the left palm be moved. `leftReload`: the left
 * hand is in a reload (holding a magazine, shell or speedloader, or working
 * the charging handle, bolt, pump, cylinder or cover): its palm is moved out
 * of whatever it holds or works, the push kept in the hand's own frame (it
 * follows the hand between anchors), and its fingers fit round that part's
 * moving grid like any other. `leftHeld`: the hand targets, whose heldNode
 * (if any) the left hand carries: put on the hand as it ends up, then
 * seated on the palm (seatHeldPart). The arms' world matrices must be current.
 */
export function applyFingerFit(
  skeleton: StanceSkeleton,
  collision: GunCollision | null,
  rightWeight: number,
  leftWeight: number,
  leftPalm: number,
  trigger: number,
  dt: number,
  leftReload = false,
  leftHeld: GunHandTargets | null = null,
) {
  const rig = getRig(skeleton.model);
  if (!rig) return;
  // The clips' own fingers need no grids: reading them would build them.
  if (!fingerFitOptions.enabled && !IK_DEBUG_ENABLED) collision = null;
  if (IK_DEBUG_ENABLED) {
    // eslint-disable-next-line no-restricted-properties -- real time: cost timer
    _costStart = performance.now();
    gunCollisionStats.lookups = 0;
  }
  if (collision) prepareGunCollision(collision);
  if (collision !== rig.collision) {
    rig.collision = collision;
    if (rig.right) forgetFits(rig.right);
    if (rig.left) forgetFits(rig.left);
  }
  _capCount = 0;
  if (rig.right) fitHand(rig.right, skeleton.right, collision, rightWeight, 1, trigger, dt);
  const wraps = wrapsRightHand(rig, collision, rightWeight, leftReload);
  rig.wrapping = wraps;
  ikCorrections.capsules = wraps ? 1 : 0;
  if (wraps) loadCapsules(rig.right!);
  if (rig.left) fitHand(rig.left, skeleton.left, collision, leftWeight, leftPalm, 0, dt, leftReload, leftHeld);
  _capCount = 0;
  if (!IK_DEBUG_ENABLED) return;
  // eslint-disable-next-line no-restricted-properties -- real time: cost timer
  recordFingerFitCost(performance.now() - _costStart, gunCollisionStats.lookups);
  if (!collision) return;
  _collision = collision;
  if (rig.right && rightWeight >= 0.99) measureHand(rig.right);
  if (wraps) loadCapsules(rig.right!);
  if (rig.left && leftWeight >= 0.99) measureHand(rig.left);
  _capCount = 0;
}

/**
 * A part the hand carries (a reload's magazine, shell or box, placed on the
 * palm by the choreography as it would sit on the gun): moved out along the
 * palm normal until the palm and the finger roots clear it, so the palm
 * holds it on its surface whichever way the hand is turned (under a
 * magazine's floor plate, or against its side at a chest pouch). The least
 * such move, found afresh each frame (it changes with the hand's turn at a
 * limited rate, never jumping). The fingers are fitted round it after.
 */
function seatHeldPart(hand: HandFit, volume: SdfVolume, dt: number) {
  const node = volume.node;
  if (!node.parent) {
    hand.heldOffset = 0;
    return;
  }
  hand.hand.updateMatrixWorld(true);
  hand.hand.matrixWorld.decompose(_tmpPos, _handQuat, _tmpScale);
  _heldN.copy(hand.palmNHand).applyQuaternion(_handQuat).normalize();
  // The palm skin and the finger roots, in the world.
  _heldCount = 0;
  for (let i = 0; i < hand.palmCount; i += 1) addHeldPoint(_v.fromArray(hand.palm, i * 3).applyMatrix4(hand.hand.matrixWorld));
  for (const finger of hand.fingers) {
    for (let i = 0; i < finger.count; i += 1) {
      if (finger.phalanx[i] !== 0 || finger.fits[i]) continue;
      addHeldPoint(_v.fromArray(finger.points, i * 3).applyMatrix4(finger.bones[0].matrixWorld));
    }
  }
  prepareVolume(volume);
  // Moving the part by +s along n is the skin moving by -s against it.
  let target = 0;
  if (heldClearance(volume, 0) < HELD_GAP) {
    let lo = 0;
    let hi = -1;
    for (let at = HELD_STEP; at <= HELD_MAX + 1e-6; at += HELD_STEP) {
      if (heldClearance(volume, at) >= HELD_GAP) {
        hi = at;
        break;
      }
      lo = at;
    }
    if (hi < 0) target = HELD_MAX;
    else {
      for (let b = 0; b < BISECT_STEPS; b += 1) {
        const mid = (lo + hi) * 0.5;
        if (heldClearance(volume, mid) >= HELD_GAP) hi = mid;
        else lo = mid;
      }
      target = hi;
    }
  }
  const maxStep = HELD_SPEED * dt;
  hand.heldOffset += THREE.MathUtils.clamp(target - hand.heldOffset, -maxStep, maxStep);
  if (hand.heldOffset <= 1e-6) return;
  node.getWorldPosition(_tmpPos).addScaledVector(_heldN, hand.heldOffset);
  node.position.copy(node.parent.worldToLocal(_tmpPos));
  node.updateMatrixWorld(true);
  prepareVolume(volume);
}
const HELD_GAP = CONTACT_GAP;
const HELD_STEP = 0.003;
const HELD_MAX = 0.05;
/** The carried part moves off (or back onto) the palm at most this fast (metres per second). */
const HELD_SPEED = 0.4;
const _heldN = new THREE.Vector3();
const _heldPoints = new Float32Array((MAX_PALM_POINTS + 5 * MAX_POINTS) * 3);
let _heldCount = 0;

function addHeldPoint(p: THREE.Vector3) {
  if (_heldCount * 3 >= _heldPoints.length) return;
  p.toArray(_heldPoints, _heldCount * 3);
  _heldCount += 1;
}

/** Least clearance of the held points from one grid, the grid moved by `at` along _heldN. */
function heldClearance(volume: SdfVolume, at: number) {
  let least = Infinity;
  for (let i = 0; i < _heldCount; i += 1) {
    const d = volumeDistance(
      volume,
      _heldPoints[i * 3] - _heldN.x * at,
      _heldPoints[i * 3 + 1] - _heldN.y * at,
      _heldPoints[i * 3 + 2] - _heldN.z * at,
    );
    if (d < least) least = d;
  }
  return least;
}

/**
 * A pistol's support hand wraps the strong hand: its fingers and palm then
 * keep out of the right hand's capsules as well as the gun. Brings the right
 * hand's world matrices up to date when so.
 */
/**
 * Another gun in the hands: the hysteresis of the last one's fit (kept
 * turns, picks, repairs, the thumb's held escape) is let go, so the fingers
 * settle on this gun's own answers instead of holding on to ones that were
 * about as good on the other (the smoothed curls still ease over).
 */
function forgetFits(hand: HandFit) {
  for (const finger of hand.fingers) {
    finger.lastFit.fill(NaN);
    finger.lastTotal.fill(NaN);
    finger.pick.fill(0);
    finger.repairKey = 0;
    finger.escapeHeld.copy(finger.escape);
    finger.unclear = false;
  }
}

function wrapsRightHand(rig: FingerRig, collision: GunCollision | null, rightWeight: number, reload: boolean) {
  if (!collision?.wrapGrip || !rig.right || !rig.left || rightWeight < 1e-3) return false;
  if (!fingerFitOptions.enabled || !fingerFitOptions.hands) return false;
  rig.right.hand.updateMatrixWorld(true);
  // A reload's left hand comes to the grip from anywhere (the magazine well under the strong hand): always.
  if (reload) return true;
  rig.left.hand.getWorldPosition(_tmpPos);
  return rig.right.hand.getWorldPosition(_v).distanceTo(_tmpPos) < (rig.wrapping ? HANDS_APART : HANDS_NEAR);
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

/**
 * ?ikdebug, on demand (`__fingerProbe()`): per hand, finger and phalanx, the
 * least clearance (mm) to the gun and to the other hand's capsules as now
 * posed, and the applied curl per joint (degrees from the clip).
 */
function probeFingers(rig: FingerRig | null) {
  if (!rig || !_collision) return null;
  const out: Record<string, unknown> = {};
  for (const hand of [rig.right, rig.left]) {
    if (!hand) continue;
    hand.hand.getWorldPosition(_tmpPos);
    focusGunCollision(_collision, _tmpPos, HAND_REACH);
    if (hand.side === "left" && rig.wrapping && rig.right) loadCapsules(rig.right);
    else _capCount = 0;
    const fingers: Record<string, unknown> = {};
    for (const finger of hand.fingers) {
      loadFinger(finger);
      const rows = [];
      for (let j = 0; j < 3; j += 1) {
        let gun = Infinity;
        let caps = Infinity;
        let rootGun = Infinity;
        for (let i = 0; i < finger.count; i += 1) {
          if (finger.phalanx[i] !== j) continue;
          const x = _world[i * 3];
          const y = _world[i * 3 + 1];
          const z = _world[i * 3 + 2];
          const g = gunDistance(_collision, x, y, z);
          if (finger.fits[i]) gun = Math.min(gun, g);
          else rootGun = Math.min(rootGun, g);
          caps = Math.min(caps, _capCount > 0 ? capsuleDistance(x, y, z) : SDF_FAR);
        }
        rows.push({
          gun: Math.round(gun * 10000) / 10,
          root: Math.round(rootGun * 10000) / 10,
          caps: Math.round(caps * 10000) / 10,
          curl: Math.round(finger.delta[j] / DEG * 10) / 10,
        });
      }
      // Clearance of each joint's phalanx turned from the pose as now (mm by turn, -60 .. +24 degrees).
      const scans = [];
      for (let j = 0; j < 3; j += 1) {
        const row = [];
        for (let a = -60; a <= 24; a += 12) row.push(Math.round(clearance(j, a * DEG) * 10000) / 10);
        scans.push(row.join(" "));
      }
      fingers[FINGERS[finger.index]] = rows;
      fingers[`${FINGERS[finger.index]}Scan`] = scans;
    }
    // The deepest skin points (fingers and palm) in the other hand's capsules or the gun.
    const deep: { where: string; vol?: string; gun: number; caps: number; cap: string; at?: number[]; out?: number[] }[] = [];
    const consider = (where: string, p: THREE.Vector3) => {
      const g = gunDistance(_collision!, p.x, p.y, p.z);
      let caps = SDF_FAR;
      let cap = "";
      if (_capCount > 0 && rig.right) {
        for (let c = 0; c < _capCount; c += 1) {
          const saved = _capCount;
          // One capsule at a time.
          _capCount = 1;
          const k = c * 7;
          const keep = Array.from(_caps.subarray(0, 7));
          _caps.copyWithin(0, k, k + 7);
          const d = capsuleDistance(p.x, p.y, p.z);
          _caps.set(keep, 0);
          _capCount = saved;
          if (d < caps) {
            caps = d;
            cap = `${normalizeBoneName(rig.right.capsules[c].bone.name)}`;
          }
        }
      }
      if (Math.min(g, caps) < 0.0005) {
        // Which grid holds it (the body's, or a moving part's).
        let vol = "";
        let volBest = SDF_FAR;
        const volumes = _collision!.volumes;
        const active = volumes.map((volume) => volume.active);
        for (let v = 0; v < volumes.length; v += 1) {
          for (let w = 0; w < volumes.length; w += 1) volumes[w].active = w === v && active[v];
          const d = gunDistance(_collision!, p.x, p.y, p.z);
          if (d < volBest) {
            volBest = d;
            vol = volumes[v].name;
          }
        }
        volumes.forEach((volume, v) => { volume.active = active[v]; });
        // Where (gun frame, mm) and the way out of the gun there (gun frame).
        const local = _collision!.root.worldToLocal(p.clone());
        const n = new THREE.Vector3();
        if (gunNormal(p, n)) n.transformDirection(new THREE.Matrix4().copy(_collision!.root.matrixWorld).invert());
        deep.push({
          where, vol, gun: Math.round(g * 10000) / 10, caps: Math.round(caps * 10000) / 10, cap,
          at: [local.x, local.y, local.z].map((x) => Math.round(x * 1000)), out: [n.x, n.y, n.z].map((x) => Math.round(x * 100) / 100),
        });
      }
    };
    for (const finger of hand.fingers) {
      for (let i = 0; i < finger.count; i += 1) {
        consider(`${FINGERS[finger.index]}${finger.phalanx[i]}${finger.fits[i] ? "" : "r"}`,
          _v.fromArray(finger.points, i * 3).applyMatrix4(finger.bones[finger.phalanx[i]].matrixWorld).clone());
      }
    }
    for (let i = 0; i < hand.palmCount; i += 1) consider("palm", _v.fromArray(hand.palm, i * 3).applyMatrix4(hand.hand.matrixWorld).clone());
    deep.sort((a, b) => Math.min(a.gun, a.caps) - Math.min(b.gun, b.caps));
    // Palm: what is left after the applied push, and what more passes of the push would reach.
    _palmOffset.set(0, 0, 0);
    const residual = palmDepth(hand, _pushDir);
    const more = new THREE.Vector3();
    const passes = [];
    for (let pass = 0; pass < 30; pass += 1) {
      _palmOffset.copy(more);
      const depth = palmDepth(hand, _pushDir);
      passes.push(Math.round(depth * 10000) / 10);
      if (depth < 0.0003) break;
      more.addScaledVector(_pushDir, depth);
    }
    _palmOffset.set(0, 0, 0);
    out[hand.side] = {
      push: Math.round(hand.push * 10000) / 10,
      held: Math.round(hand.heldOffset * 10000) / 10,
      residual: Math.round(residual * 10000) / 10,
      more: Math.round(more.length() * 10000) / 10,
      passes: passes.join(" "),
      fingers,
      deep: deep.slice(0, 10),
    };
  }
  _capCount = 0;
  return out;
}
