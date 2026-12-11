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
