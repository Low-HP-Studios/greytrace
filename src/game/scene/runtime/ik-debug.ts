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
  reset: () => void;
};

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
    reset: () => {
      resetWorst(s.steady.right);
      resetWorst(s.steady.left);
      resetWorst(s.transient.right);
      resetWorst(s.transient.left);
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

// ── Jitter: frame-to-frame change of the hands on the gun ──

const JITTER_FIELDS = [
  "t", "dt", "fp", "ads", "transient",
  // Wrist relative to the gun, change since last frame (mm, deg).
  "rPos", "rRot", "lPos", "lRot",
  // Largest finger joint change since last frame (deg), per hand, and which joint (finger*3+joint).
  "rFinger", "lFinger", "rFingerAt", "lFingerAt",
  // Corrections (ikCorrections).
  "comfortR", "comfortL", "assistR", "assistL", "safetyR", "safetyL", "stretchR", "stretchL",
  "chestTurn", "reachPull", "swing",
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
 * Records this frame's hands on the gun (call once the hands are posed, world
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
  _jRing[k++] = c.chestTurn;
  _jRing[k++] = c.reachPull;
  _jRing[k] = c.swing;
  _jCount += 1;
}
