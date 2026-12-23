import * as THREE from "three";
import { ikCorrections } from "./ik-corrections";
import { armIkOptions, type ArmChain, type ArmMeasure, measureArm } from "./arm-ik";

/**
 * Dev-only arm IK diagnostic. Off unless the dev server page is opened with
 * `?ikdebug`; then `window.__ikDebug` holds, per arm, the last frame's wrist
 * distance to its target, wrist flexion/deviation and the hand and forearm
 * twist (arm-ik.ts measureArm), plus the worst values since the last
 * `reset()`. Frames mid weapon switch or during a reload's deliberate hand
 * moves are kept apart in `transient`; `options.safetyNet = false` shows the
 * solve without the IK safety net. Nothing is allocated per frame.
 *
 * Fingers (finger-fit.ts): per hand, each finger's least clearance to the
 * gun's collision grid (mm; negative: the skin is inside the gun), and the
 * worst penetration and worst gap of any finger since `reset()`, steady and
 * transient apart. `fingers.cost` is the fit's time per frame (ms);
 * `fingers.options.enabled = false` shows the clips' own curls (still measured);
 * `fingers.options.palm = false` leaves the palms where the arm IK put them.
 */
export const IK_DEBUG_ENABLED = import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("ikdebug");

type Range = { min: number; max: number };
type ArmWorst = {
  distance: number;
  flexion: Range;
  deviation: Range;
  wristTwist: Range;
  foreTwist: Range;
  frames: number;
};
type Side = "right" | "left";
export type FingerSide = Side;

/** Thumb, index, middle, ring, pinky. */
const FINGER_NAMES = ["thumb", "index", "middle", "ring", "pinky"] as const;
type FingerWorst = {
  /** Worst penetration / gap of any finger (mm), and per finger. */
  penetration: number;
  gap: number;
  /** Worst penetration into the gun alone (mm; `penetration` also counts the other hand's capsules). */
  gunPenetration: number;
  perFinger: Record<(typeof FINGER_NAMES)[number], { penetration: number; gap: number; gun: number }>;
  /** Palm skin (and finger roots): worst penetration (mm) after the palm contact, and the largest push (mm). */
  palm: { penetration: number; push: number };
  frames: number;
};
type FingerDebug = {
  /** Last frame: each finger's least clearance (mm, negative inside the gun). */
  right: Record<(typeof FINGER_NAMES)[number], number>;
  left: Record<(typeof FINGER_NAMES)[number], number>;
  steady: Record<Side, FingerWorst>;
  transient: Record<Side, FingerWorst>;
  /** Fit time per frame (ms): last, running mean, worst. */
  cost: { last: number; mean: number; max: number; frames: number; lookups: number };
  options: { enabled: boolean; palm: boolean; hands: boolean };
};

export type IkDebugState = {
  right: ArmMeasure;
  left: ArmMeasure;
  steady: Record<Side, ArmWorst>;
  transient: Record<Side, ArmWorst>;
  /** True while a switch or a reload hand move is under way (set by GameplayRuntime). */
  inTransient: boolean;
  /** What the frame was doing, for scripted sweeps. */
  context: { firstPerson: boolean; ads: number; lean: number; gun: string };
  /** The IK safety net (arm-ik.ts), on by default; switch off to see the bare solve. */
  options: typeof armIkOptions;
  fingers: FingerDebug;
  reset: () => void;
};

function fingerClearances() {
  return { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0 };
}
function fingerWorst(): FingerWorst {
  const perFinger = {} as FingerWorst["perFinger"];
  for (const name of FINGER_NAMES) perFinger[name] = { penetration: 0, gap: 0, gun: 0 };
  return { penetration: 0, gap: 0, gunPenetration: 0, perFinger, palm: { penetration: 0, push: 0 }, frames: 0 };
}
function resetFingerWorst(w: FingerWorst) {
  w.penetration = 0;
  w.gap = 0;
  w.gunPenetration = 0;
  w.frames = 0;
  w.palm.penetration = 0;
  w.palm.push = 0;
  for (const name of FINGER_NAMES) {
    w.perFinger[name].penetration = 0;
    w.perFinger[name].gap = 0;
    w.perFinger[name].gun = 0;
  }
}

function measure(): ArmMeasure {
  return { distance: 0, flexion: 0, deviation: 0, wristTwist: 0, foreTwist: 0 };
}
function range(): Range {
  return { min: Infinity, max: -Infinity };
}
function worst(): ArmWorst {
  return { distance: 0, flexion: range(), deviation: range(), wristTwist: range(), foreTwist: range(), frames: 0 };
}
function resetWorst(w: ArmWorst) {
  w.distance = 0;
  w.frames = 0;
  for (const r of [w.flexion, w.deviation, w.wristTwist, w.foreTwist]) {
    r.min = Infinity;
    r.max = -Infinity;
  }
}
function widen(r: Range, value: number) {
  if (value < r.min) r.min = value;
  if (value > r.max) r.max = value;
}

let state: IkDebugState | null = null;
if (IK_DEBUG_ENABLED) {
  const s: IkDebugState = {
    right: measure(),
    left: measure(),
    steady: { right: worst(), left: worst() },
    transient: { right: worst(), left: worst() },
    inTransient: false,
    context: { firstPerson: false, ads: 0, lean: 0, gun: "" },
    options: armIkOptions,
    fingers: {
      right: fingerClearances(),
      left: fingerClearances(),
      steady: { right: fingerWorst(), left: fingerWorst() },
      transient: { right: fingerWorst(), left: fingerWorst() },
      cost: { last: 0, mean: 0, max: 0, frames: 0, lookups: 0 },
      options: { enabled: true, palm: true, hands: true },
    },
    reset: () => {
      resetWorst(s.steady.right);
      resetWorst(s.steady.left);
      resetWorst(s.transient.right);
      resetWorst(s.transient.left);
      const f = s.fingers;
      resetFingerWorst(f.steady.right);
      resetFingerWorst(f.steady.left);
      resetFingerWorst(f.transient.right);
      resetFingerWorst(f.transient.left);
      f.cost.max = 0;
      f.cost.frames = 0;
      f.cost.mean = 0;
    },
  };
  state = s;
  (window as unknown as { __ikDebug: IkDebugState }).__ikDebug = s;
}

/** Marks the coming frames as transient (switch, reload hand move) or steady. */
export function setIkDebugTransient(transient: boolean) {
  if (state) state.inTransient = transient;
}

/** Records what the frame is doing (view, ADS, lean, held gun). */
export function setIkDebugContext(firstPerson: boolean, ads: number, lean: number, gun: string) {
  if (!state) return;
  state.context.firstPerson = firstPerson;
  state.context.ads = ads;
  state.context.lean = lean;
  state.context.gun = gun;
}

/** Measures an arm just solved onto `target`. No-op unless the diagnostic is on. */
export function recordArmIk(side: Side, chain: ArmChain, target: THREE.Vector3) {
  if (!state) return;
  const m = measureArm(chain, target, state[side]);
  const w = (state.inTransient ? state.transient : state.steady)[side];
  if (m.distance > w.distance) w.distance = m.distance;
  widen(w.flexion, m.flexion);
  widen(w.deviation, m.deviation);
  widen(w.wristTwist, m.wristTwist);
  widen(w.foreTwist, m.foreTwist);
  w.frames += 1;
}

/** Lets `__ikDebug.fingers.options` switch the finger fit (finger-fit.ts) on and off. */
export function registerFingerFitOptions(options: { enabled: boolean; palm: boolean; hands: boolean }) {
  if (state) state.fingers.options = options;
}

/**
 * Records one hand after the fit: each finger's least clearance (metres,
 * thumb ... pinky) to the gun and the other hand, the same to the gun alone,
 * the palm's least clearance and how far the palm was moved out.
 */
export function recordFingerFit(
  side: Side,
  clearances: ArrayLike<number>,
  gunClearances: ArrayLike<number>,
  palm: number,
  push: number,
) {
  if (!state) return;
  const last = state.fingers[side];
  const w = (state.inTransient ? state.fingers.transient : state.fingers.steady)[side];
  for (let i = 0; i < FINGER_NAMES.length; i += 1) {
    const name = FINGER_NAMES[i];
    const mm = clearances[i] * 1000;
    last[name] = Math.round(mm * 10) / 10;
    const finger = w.perFinger[name];
    if (-mm > finger.penetration) finger.penetration = -mm;
    if (mm > finger.gap) finger.gap = mm;
    if (-mm > w.penetration) w.penetration = -mm;
    if (mm > w.gap) w.gap = mm;
    const gunMm = -gunClearances[i] * 1000;
    if (gunMm > finger.gun) finger.gun = gunMm;
    if (gunMm > w.gunPenetration) w.gunPenetration = gunMm;
  }
  if (-palm * 1000 > w.palm.penetration) w.palm.penetration = -palm * 1000;
  if (push * 1000 > w.palm.push) w.palm.push = push * 1000;
  w.frames += 1;
}

let lastCostLog = 0;

/** Records the finger fit's time this frame (ms) and its grid lookups; logs the mean every 10 s. */
export function recordFingerFitCost(ms: number, lookups: number) {
  if (!state) return;
  const cost = state.fingers.cost;
  cost.last = ms;
  cost.lookups = lookups;
  cost.frames += 1;
  cost.mean += (ms - cost.mean) / Math.min(cost.frames, 300);
  if (ms > cost.max) cost.max = ms;
  // eslint-disable-next-line no-restricted-properties -- real time: spaces the log lines of a cost timer
  const now = performance.now();
  if (now - lastCostLog > 10000) {
    lastCostLog = now;
    console.debug(`[ikdebug] finger fit ${cost.mean.toFixed(3)} ms/frame (worst ${cost.max.toFixed(3)} ms)`);
  }
}

// ── Jitter: frame-to-frame change of the hands on the gun ──

const JITTER_FIELDS = [
  "t", "dt", "fp", "ads", "transient",
  // Wrist relative to the gun, change since last frame (mm, deg).
  "rPos", "rRot", "lPos", "lRot",
  // Largest finger joint change since last frame (deg), per hand, and which joint (finger*3+joint).
  "rFinger", "lFinger", "rFingerAt", "lFingerAt",
  // Corrections (ikCorrections).
  "comfortR", "comfortL", "assistR", "assistL", "safetyR", "safetyL", "stretchR", "stretchL",
  "pushR", "pushL", "trigger", "capsules", "stuck", "escape", "chestTurn", "reachPull", "swing",
  // Right hand without the trigger finger (index joints 3-5): largest change and which joint.
  "rFingerX", "rFingerXAt",
] as const;
const JITTER_OTHER = JITTER_FIELDS.indexOf("rFingerX");
const JITTER_FRAMES = 1800;
const JF = JITTER_FIELDS.length;

type JitterHand = {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  fingers: Float32Array;
  valid: boolean;
};

export type JitterDebug = {
  fields: readonly string[];
  /** Frames recorded since reset (the ring keeps the last JITTER_FRAMES). */
  count: number;
  /** Rows (oldest first) as arrays of numbers, `fields` order. */
  dump: () => number[][];
  reset: () => void;
};

const _jRing = new Float32Array(IK_DEBUG_ENABLED ? JITTER_FRAMES * JF : 0);
let _jCount = 0;
let _jGun: THREE.Object3D | null = null;
let _jTime = 0;
function jitterHandState(): JitterHand {
  return { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fingers: new Float32Array(60), valid: false };
}
const _jHands = { right: jitterHandState(), left: jitterHandState() };
const _jInv = new THREE.Quaternion();
const _jTmpQ = new THREE.Quaternion();
const _jTmpV = new THREE.Vector3();
const _jGunPos = new THREE.Vector3();
const _jGunQuat = new THREE.Quaternion();
const _jScale = new THREE.Vector3();

if (state) {
  const jitter: JitterDebug = {
    fields: JITTER_FIELDS,
    get count() {
      return _jCount;
    },
    dump: () => {
      const n = Math.min(_jCount, JITTER_FRAMES);
      const rows: number[][] = [];
      for (let r = 0; r < n; r += 1) {
        const at = ((_jCount - n + r) % JITTER_FRAMES) * JF;
        rows.push(Array.from(_jRing.subarray(at, at + JF)));
      }
      return rows;
    },
    reset: () => {
      _jCount = 0;
    },
  };
  (state as IkDebugState & { jitter?: JitterDebug }).jitter = jitter;
}

function quatAngleDeg(a: THREE.Quaternion, b: THREE.Quaternion) {
  const dot = Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w));
  return 2 * Math.acos(dot) * 180 / Math.PI;
}

/**
 * One hand: wrist pose relative to the gun and its finger joints' local
 * rotations, against last frame. Writes the two changes into the row.
 */
function jitterHand(
  hand: JitterHand,
  wristBone: THREE.Object3D | null,
  fingerBones: readonly THREE.Object3D[] | null,
  row: number,
  posField: number,
  fingerField: number,
  otherField = -1,
) {
  if (!wristBone) {
    hand.valid = false;
    return;
  }
  wristBone.matrixWorld.decompose(_jTmpV, _jTmpQ, _jScale);
  // Relative to the gun: rotate into the gun's frame (world metres).
  _jTmpV.sub(_jGunPos).applyQuaternion(_jInv);
  _jTmpQ.premultiply(_jInv);
  let fingerMax = 0;
  let fingerAt = -1;
  let otherMax = 0;
  let otherAt = -1;
  if (hand.valid) {
    _jRing[row + posField] = _jTmpV.distanceTo(hand.pos) * 1000;
    _jRing[row + posField + 1] = quatAngleDeg(_jTmpQ, hand.quat);
  }
  if (fingerBones) {
    for (let i = 0; i < fingerBones.length && i < 15; i += 1) {
      const q = (fingerBones[i] as THREE.Bone).quaternion;
      const k = i * 4;
      if (hand.valid) {
        const dot = Math.min(1, Math.abs(
          q.x * hand.fingers[k] + q.y * hand.fingers[k + 1] + q.z * hand.fingers[k + 2] + q.w * hand.fingers[k + 3],
        ));
        const angle = 2 * Math.acos(dot) * 180 / Math.PI;
        if (angle > fingerMax) {
          fingerMax = angle;
          fingerAt = i;
        }
        if ((i < 3 || i > 5) && angle > otherMax) {
          otherMax = angle;
          otherAt = i;
        }
      }
      hand.fingers[k] = q.x;
      hand.fingers[k + 1] = q.y;
      hand.fingers[k + 2] = q.z;
      hand.fingers[k + 3] = q.w;
    }
  }
  if (hand.valid) {
    _jRing[row + fingerField] = fingerMax;
    _jRing[row + fingerField + 2] = fingerAt;
    if (otherField >= 0) {
      _jRing[row + otherField] = otherMax;
      _jRing[row + otherField + 1] = otherAt;
    }
  }
  hand.pos.copy(_jTmpV);
  hand.quat.copy(_jTmpQ);
  hand.valid = true;
}

/**
 * Records this frame's hands on the gun (call after the finger fit, world
 * matrices current). `gun` is the gun's root; a different gun than last
 * frame restarts the deltas. `fingers`: thumb..pinky x 3 joints per hand.
 */
export function recordJitterFrame(
  gun: THREE.Object3D,
  rightHand: THREE.Object3D | null,
  leftHand: THREE.Object3D | null,
  rightFingers: readonly THREE.Object3D[] | null,
  leftFingers: readonly THREE.Object3D[] | null,
  dt: number,
) {
  if (!state) return;
  if (gun !== _jGun) {
    _jGun = gun;
    _jHands.right.valid = false;
    _jHands.left.valid = false;
  }
  gun.matrixWorld.decompose(_jGunPos, _jGunQuat, _jScale);
  _jInv.copy(_jGunQuat).invert();
  const row = (_jCount % JITTER_FRAMES) * JF;
  _jRing.fill(0, row, row + JF);
  _jTime += dt;
  const c = ikCorrections;
  _jRing[row] = _jTime;
  _jRing[row + 1] = dt;
  _jRing[row + 2] = state.context.firstPerson ? 1 : 0;
  _jRing[row + 3] = state.context.ads;
  _jRing[row + 4] = state.inTransient ? 1 : 0;
  jitterHand(_jHands.right, rightHand, rightFingers, row, 5, 9, JITTER_OTHER);
  jitterHand(_jHands.left, leftHand, leftFingers, row, 7, 10);
  let k = row + 13;
  _jRing[k++] = c.comfortRight;
  _jRing[k++] = c.comfortLeft;
  _jRing[k++] = c.assistRight;
  _jRing[k++] = c.assistLeft;
  _jRing[k++] = c.safetyRight;
  _jRing[k++] = c.safetyLeft;
  _jRing[k++] = c.stretchRight;
  _jRing[k++] = c.stretchLeft;
  _jRing[k++] = c.pushRight;
  _jRing[k++] = c.pushLeft;
  _jRing[k++] = c.trigger;
  _jRing[k++] = c.capsules;
  _jRing[k++] = c.stuck;
  _jRing[k++] = c.escape;
  _jRing[k++] = c.chestTurn;
  _jRing[k++] = c.reachPull;
  _jRing[k] = c.swing;
  _jCount += 1;
}
