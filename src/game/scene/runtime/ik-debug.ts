import type * as THREE from "three";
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
  perFinger: Record<(typeof FINGER_NAMES)[number], { penetration: number; gap: number }>;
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
  for (const name of FINGER_NAMES) perFinger[name] = { penetration: 0, gap: 0 };
  return { penetration: 0, gap: 0, perFinger, palm: { penetration: 0, push: 0 }, frames: 0 };
}
function resetFingerWorst(w: FingerWorst) {
  w.penetration = 0;
  w.gap = 0;
  w.frames = 0;
  w.palm.penetration = 0;
  w.palm.push = 0;
  for (const name of FINGER_NAMES) {
    w.perFinger[name].penetration = 0;
    w.perFinger[name].gap = 0;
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
 * thumb ... pinky), the palm's least clearance and how far the palm was moved out.
 */
export function recordFingerFit(side: Side, clearances: ArrayLike<number>, palm: number, push: number) {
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
  const now = performance.now();
  if (now - lastCostLog > 10000) {
    lastCostLog = now;
    console.debug(`[ikdebug] finger fit ${cost.mean.toFixed(3)} ms/frame (worst ${cost.max.toFixed(3)} ms)`);
  }
}
