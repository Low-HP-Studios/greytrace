import * as THREE from "three";
import { FIST_MOVES, type FistMove, type FistShowView, nextFistMove } from "../../melee/fist-show";
import { FIST_GUARD } from "./guard-hands";

/**
 * What the moves of the empty fists look like (`melee/fist-show.ts` says which one is on): for each a way for either hand and
 * one for the trunk, all of them from the guard and back into it. `GuardHands` puts the hands there in the place of the
 * guard, `applyPunch` lays the trunk over the pose, so whatever carries the guard carries this too: the steps, V, a gun that
 * comes, a strike that sets off from where the hand is.
 *
 * Whenever one move takes over from another, or is cut, what was in the picture goes on from its place and at its pace and
 * is let out softly (`gap`): that is what makes it flow in the rhythm of a finger. Worked out from the time alone, nothing new per frame.
 */
const DEG = Math.PI / 180;

/** Out to the hand's own side, up, and ahead: metres from his eye along the way he looks, or a way of any length. */
type Way = readonly [out: number, up: number, ahead: number];
type HandKey = {
  ms: number;
  /** The wrist. */
  at: Way;
  knuckles: Way;
  palm: Way;
  elbow: Way;
  /** 0-1: a fist. */
  shut?: number;
  /** 0-1: the shoulder comes ahead for it. */
  lead?: number;
  /** It gets there with all it has and stops, or it stands there for a moment. Else it only passes. */
  how?: "hits" | "stands";
};
/** Degrees and metres; what is to the left is more than 0. */
type TrunkKey = { ms: number; how?: "hits" | "stands" } & Partial<Record<keyof ShownTrunk, number>>;
type MoveWays = { left: readonly HandKey[]; right: readonly HandKey[]; trunk: readonly TrunkKey[] };

/** What the trunk does (radians and metres, + to his left): laid over the pose by `applyPunch`. */
export type ShownTrunk = {
  hipYaw: number;
  chestYaw: number;
  front: number;
  side: number;
  /** The head goes aside and down with it. */
  aside: number;
  down: number;
  headYaw: number;
  headSide: number;
  headFront: number;
  /** Each shoulder ahead, and both up. */
  leftAhead: number;
  rightAhead: number;
  shrug: number;
  /** His own picture tips by this much round its middle: the aim stays. */
  view: number;
};
const TRUNK = ["hipYaw", "chestYaw", "front", "side", "aside", "down", "headYaw", "headSide", "headFront", "leftAhead", "rightAhead", "shrug", "view"] as const satisfies readonly (keyof ShownTrunk)[];
const METRES: ReadonlySet<string> = new Set(["aside", "down"]);
/** The other way round for the other hand. */
const FLIPS: ReadonlySet<string> = new Set(["hipYaw", "chestYaw", "side", "aside", "headYaw", "headSide", "view"]);

// ── The ways ──

/** Palms: a fist that lies flat, one that stands, one turned to himself, and an open hand toward the other one. */
const FLAT: Way = [-0.25, -1, 0];
const STANDS: Way = [-1, -0.2, 0];
const TO_HIM: Way = [-0.1, 0.1, -1];
const ACROSS: Way = [-1, 0, -0.05];
const ELBOW_DOWN: Way = [0.5, -0.86, -0.1];
const ELBOW_OUT: Way = [1, -0.12, -0.1];
/** Beside his cheek while the other one is out. */
const cheek = (ms: number, more: Partial<HandKey> = {}): HandKey =>
  ({ ms, at: [0.125, -0.115, 0.29], knuckles: [-0.22, 0.75, 0.62], palm: [-0.75, -0.65, 0], elbow: [0.35, -0.93, 0], ...more });

/** The fist that is pressed, and the open hand round it: one hand each, and for the second crack the other way round. */
const pressed = (ms: number, aside = 0, more: Partial<HandKey> = {}): HandKey =>
  ({ ms, at: [0.112 + aside, -0.09, 0.36], knuckles: [-0.97, 0.08, 0.2], palm: [-0.1, -0.62, -0.78], elbow: [0.9, -0.45, -0.1], lead: 1, ...more });
const presses = (ms: number, aside = 0, more: Partial<HandKey> = {}): HandKey =>
  ({ ms, at: [0.045 + aside, -0.147, 0.32], knuckles: [-0.12, 0.7, 0.7], palm: ACROSS, elbow: [0.8, -0.6, -0.1], shut: 0.36, lead: 1, ...more });

/** Round and round, `n` quarters: the fists lie across, one always over the other. */
const rolls = (from: number, every: number, quarters: number, turnedBy: number): HandKey[] =>
  Array.from({ length: quarters }, (_, n): HandKey => {
    const angle = (n + turnedBy) * (Math.PI / 2);
    return {
      ms: from + n * every, at: [0.075, -0.085 + 0.064 * Math.sin(angle), 0.37 + 0.064 * Math.cos(angle)],
      knuckles: [-0.97, 0.16, 0.16], palm: [-0.05, -0.75, -0.66], elbow: [0.95, -0.4, -0.1], lead: 1,
    };
  });

const WAYS: Record<FistMove, MoveWays> = {
  jab: {
    left: [
      { ms: 34, at: [0.17, -0.15, 0.365], knuckles: [-0.2, 0.4, 0.9], palm: [-0.8, -0.6, 0], elbow: ELBOW_DOWN },
      { ms: 105, at: [0.03, -0.045, 0.5], knuckles: [-0.06, 0.05, 1], palm: FLAT, elbow: [0.62, -0.78, 0], lead: 1, how: "hits" },
      { ms: 150, at: [0.036, -0.055, 0.48], knuckles: [-0.06, 0.08, 1], palm: FLAT, elbow: [0.62, -0.78, 0], lead: 1 },
      { ms: 270, at: [0.135, -0.11, 0.4], knuckles: [-0.18, 0.45, 0.85], palm: [-0.6, -0.8, 0], elbow: ELBOW_DOWN, lead: 0.3 },
    ],
    right: [cheek(105), cheek(170)],
    trunk: [
      { ms: 34, chestYaw: 5, hipYaw: 2 },
      { ms: 105, chestYaw: -21, hipYaw: -8, front: 4, leftAhead: 15, view: -0.35, how: "hits" },
      { ms: 160, chestYaw: -18, hipYaw: -7, front: 3, leftAhead: 12, view: -0.2 },
    ],
  },
  cross: {
    left: [cheek(110), cheek(200)],
    right: [
      { ms: 40, at: [0.16, -0.15, 0.3], knuckles: [-0.2, 0.5, 0.85], palm: [-0.8, -0.6, 0], elbow: [0.7, -0.7, -0.1] },
      { ms: 120, at: [0.026, -0.042, 0.505], knuckles: [-0.06, 0.03, 1], palm: FLAT, elbow: [0.68, -0.73, 0], lead: 1, how: "hits" },
      { ms: 172, at: [0.012, -0.052, 0.485], knuckles: [-0.08, 0.05, 1], palm: FLAT, elbow: [0.68, -0.73, 0], lead: 1 },
      { ms: 310, at: [0.12, -0.12, 0.37], knuckles: [-0.18, 0.45, 0.85], palm: [-0.6, -0.8, 0], elbow: ELBOW_DOWN, lead: 0.3 },
    ],
    trunk: [
      { ms: 40, chestYaw: -9, hipYaw: -4 },
      { ms: 120, chestYaw: 35, hipYaw: 17, front: 7, rightAhead: 17, down: 0.02, view: 0.6, how: "hits" },
      { ms: 190, chestYaw: 31, hipYaw: 15, front: 6, rightAhead: 14, down: 0.02, view: 0.35 },
    ],
  },
  hook: {
    left: [
      { ms: 55, at: [0.225, -0.085, 0.31], knuckles: [-0.25, 0.3, 0.92], palm: STANDS, elbow: ELBOW_OUT, lead: 0.4 },
      { ms: 135, at: [0.06, -0.05, 0.425], knuckles: [-0.86, 0.02, 0.5], palm: [0, -1, -0.12], elbow: [1, 0, -0.1], lead: 1, how: "hits" },
      { ms: 205, at: [-0.035, -0.062, 0.37], knuckles: [-0.98, 0.03, 0.18], palm: [0, -1, -0.2], elbow: [1, -0.05, 0], lead: 1 },
      { ms: 360, at: [0.13, -0.125, 0.345], knuckles: [-0.4, 0.45, 0.8], palm: [-0.4, -0.9, 0], elbow: [0.75, -0.65, -0.1], lead: 0.4 },
    ],
    right: [cheek(110, { at: [0.165, -0.12, 0.26] }), cheek(230, { at: [0.16, -0.125, 0.26] })],
    trunk: [
      { ms: 55, chestYaw: 14, hipYaw: 8, side: 3 },
      { ms: 135, chestYaw: -34, hipYaw: -22, front: 5, side: -3, leftAhead: 14, down: 0.02, view: -0.8, how: "hits" },
      { ms: 215, chestYaw: -40, hipYaw: -24, front: 5, side: -3, leftAhead: 12, down: 0.02, view: -1 },
    ],
  },
  uppercut: {
    left: [cheek(120), cheek(240)],
    right: [
      { ms: 65, at: [0.13, -0.235, 0.31], knuckles: [-0.12, 0.42, 0.9], palm: [-0.85, -0.1, -0.5], elbow: [0.5, -0.8, -0.35] },
      { ms: 140, at: [0.035, -0.075, 0.42], knuckles: [-0.08, 0.98, 0.2], palm: TO_HIM, elbow: [0.3, -0.95, 0.1], lead: 0.8, how: "hits" },
      { ms: 205, at: [0.02, -0.005, 0.385], knuckles: [-0.12, 1, -0.05], palm: TO_HIM, elbow: [0.35, -0.94, 0.15], lead: 0.8 },
      { ms: 370, at: [0.12, -0.11, 0.33], knuckles: [-0.2, 0.75, 0.62], palm: [-0.7, -0.4, -0.45], elbow: ELBOW_DOWN, lead: 0.2 },
    ],
    trunk: [
      { ms: 65, chestYaw: -12, hipYaw: -8, side: -8, front: 9, down: 0.07, view: -0.5 },
      { ms: 140, chestYaw: 24, hipYaw: 15, side: 2, front: -3, rightAhead: 10, shrug: 6, view: 0.6, how: "hits" },
      { ms: 215, chestYaw: 28, hipYaw: 17, side: 3, front: -5, rightAhead: 10, shrug: 7, view: 0.8 },
    ],
  },
  /** To his right and under it, up on the other side of it. */
  slip: {
    left: [
      { ms: 130, at: [0.105, -0.165, 0.375], knuckles: [-0.28, 0.72, 0.62], palm: [-0.7, -0.7, 0], elbow: [0.45, -0.88, 0], how: "stands" },
      { ms: 280, at: [0.165, -0.1, 0.37], knuckles: [-0.18, 0.75, 0.62], palm: [-0.65, -0.75, 0], elbow: ELBOW_DOWN },
    ],
    right: [
      { ms: 130, at: [0.165, -0.095, 0.335], knuckles: [-0.16, 0.76, 0.62], palm: [-0.65, -0.75, 0], elbow: [0.6, -0.8, 0], how: "stands" },
      { ms: 280, at: [0.1, -0.16, 0.35], knuckles: [-0.28, 0.72, 0.62], palm: [-0.7, -0.7, 0], elbow: ELBOW_DOWN },
    ],
    trunk: [
      { ms: 130, side: -15, aside: -0.13, down: 0.07, front: 9, chestYaw: 13, hipYaw: 5, headSide: -6, view: 2.1, how: "stands" },
      { ms: 290, side: 8, aside: 0.07, down: 0.04, front: 6, chestYaw: -9, hipYaw: -4, headSide: 4, view: -1.1, how: "stands" },
    ],
  },
  roll: {
    left: rolls(80, 52, 9, 0),
    right: rolls(80, 52, 9, 2),
    trunk: [
      { ms: 130, shrug: 5, front: 3, chestYaw: 3 },
      { ms: 230, shrug: 6, front: 4, chestYaw: -4 },
      { ms: 330, shrug: 6, front: 4, chestYaw: 4 },
      { ms: 430, shrug: 6, front: 4, chestYaw: -3 },
    ],
  },
  /** The seldom one: his knuckles together, twice, and a neck that wants to be rolled. */
  bump: {
    left: bumps(),
    right: bumps(),
    trunk: [
      { ms: 110, shrug: 3 },
      { ms: 215, front: 5, shrug: 6, leftAhead: 10, rightAhead: 10, how: "hits" },
      { ms: 310, shrug: 4, leftAhead: 4, rightAhead: 4 },
      { ms: 430, front: 7, shrug: 8, leftAhead: 13, rightAhead: 13, how: "hits" },
      { ms: 640, headSide: 6, shrug: 1 },
      { ms: 830, headSide: 27, headYaw: 6, side: 3, shrug: -3, view: -2.2, how: "stands" },
      { ms: 980, headFront: 20, headSide: 0, shrug: 4, front: 3, view: 0 },
      { ms: 1130, headSide: -27, headYaw: -6, side: -3, shrug: -3, view: 2.2, how: "stands" },
      { ms: 1300, headFront: -5, shrug: 3 },
    ],
  },
  breath: {
    left: [
      { ms: 170, at: [0.17, -0.135, 0.385], knuckles: [-0.24, 0.62, 0.75], palm: [-0.6, -0.8, 0], elbow: ELBOW_DOWN, shut: 0.9 },
      { ms: 400, at: [0.165, -0.175, 0.38], knuckles: [-0.24, 0.5, 0.84], palm: [-0.6, -0.8, 0], elbow: ELBOW_DOWN, shut: 0.72 },
    ],
    right: [
      { ms: 170, at: [0.145, -0.135, 0.33], knuckles: [-0.24, 0.62, 0.75], palm: [-0.6, -0.8, 0], elbow: ELBOW_DOWN, shut: 0.9 },
      { ms: 400, at: [0.14, -0.178, 0.33], knuckles: [-0.24, 0.5, 0.84], palm: [-0.6, -0.8, 0], elbow: ELBOW_DOWN, shut: 0.72 },
    ],
    trunk: [{ ms: 170, shrug: 8, front: -4 }, { ms: 400, shrug: -4, front: 4, headFront: 4 }],
  },
  /** The guns are away: the right hand shuts over the left fist and presses, then the left one over the right. */
  crack: {
    left: [
      { ms: 150, at: [0.16, -0.115, 0.37], knuckles: [-0.6, 0.45, 0.65], palm: [-0.4, -0.8, -0.4], elbow: [0.8, -0.6, -0.1], shut: 0.55, lead: 0.6 },
      pressed(255),
      pressed(330, 0.03, { how: "hits" }),
      pressed(405, 0.022),
      { ms: 475, at: [0.13, -0.12, 0.34], knuckles: [-0.4, 0.62, 0.68], palm: [-0.85, -0.3, -0.35], elbow: [0.8, -0.6, -0.1], shut: 0.12, lead: 0.8 },
      presses(530),
      presses(575, -0.03, { shut: 0.5, how: "hits" }),
      presses(640, -0.022, { shut: 0.48 }),
      ...wristRolls(),
    ],
    right: [
      { ms: 150, at: [0.13, -0.14, 0.34], knuckles: [-0.3, 0.7, 0.65], palm: [-0.95, -0.2, -0.1], elbow: [0.75, -0.65, -0.1], shut: 0.05, lead: 0.6 },
      presses(255),
      presses(330, -0.03, { shut: 0.5, how: "hits" }),
      presses(405, -0.022, { shut: 0.48 }),
      { ms: 475, at: [0.15, -0.1, 0.35], knuckles: [-0.7, 0.4, 0.55], palm: [-0.5, -0.7, -0.45], elbow: [0.85, -0.5, -0.1], shut: 0.75, lead: 0.8 },
      pressed(530),
      pressed(575, 0.03, { how: "hits" }),
      pressed(640, 0.022),
      ...wristRolls(),
    ],
    trunk: [
      { ms: 255, shrug: 3, front: 3, leftAhead: 6, rightAhead: 6 },
      { ms: 330, shrug: 8, front: 4, chestYaw: 5, leftAhead: 9, rightAhead: 9, headSide: 3, how: "hits" },
      { ms: 475, shrug: 3, front: 3, leftAhead: 6, rightAhead: 6 },
      { ms: 575, shrug: 8, front: 4, chestYaw: -5, leftAhead: 9, rightAhead: 9, headSide: -3, how: "hits" },
      { ms: 720, shrug: 1 },
    ],
  },
  /** The same once more, but short. */
  squeeze: {
    left: [pressed(110), pressed(170, 0.026, { how: "hits" }), pressed(225, 0.02)],
    right: [presses(110), presses(170, -0.026, { shut: 0.5, how: "hits" }), presses(225, -0.02, { shut: 0.5 })],
    trunk: [{ ms: 170, shrug: 6, front: 3, leftAhead: 7, rightAhead: 7, how: "hits" }],
  },
};

function bumps(): HandKey[] {
  const at = (ms: number, out: number, up: number, how?: HandKey["how"]): HandKey =>
    ({ ms, at: [out, up, 0.375], knuckles: [-1, 0.06, 0.12], palm: [-0.05, -0.8, -0.6], elbow: [0.95, -0.4, -0.1], lead: 1, how });
  const rests = (ms: number): HandKey =>
    ({ ms, at: [0.165, -0.165, 0.37], knuckles: [-0.3, 0.5, 0.82], palm: [-0.55, -0.83, 0], elbow: ELBOW_DOWN, shut: 0.85 });
  return [
    at(110, 0.2, -0.105), at(215, 0.106, -0.082, "hits"), at(310, 0.175, -0.095), at(430, 0.105, -0.072, "hits"), at(490, 0.115, -0.08), rests(700), rests(1200),
  ];
}

/** Both shut, and the wrists go round once: down, in, up. */
function wristRolls(): HandKey[] {
  const at = (ms: number, up: number, knuckles: Way): HandKey =>
    ({ ms, at: [0.15, up, 0.37], knuckles, palm: [-0.55, -0.83, 0], elbow: ELBOW_DOWN, lead: 0.3 });
  return [at(705, -0.12, [-0.5, 0.35, 0.8]), at(765, -0.125, [-0.05, 0.05, 1]), at(825, -0.13, [0.1, 0.5, 0.85])];
}

// ── Worked out once ──

/** Of a hand: wrist, knuckles, palm, elbow; how much of it is not the guard's, shut, lead. Two hands, then the trunk. */
const HAND = 15;
const [WEIGHT, SHUT, LEAD] = [12, 13, 14];
const HANDS = HAND * 2;
const ALL = HANDS + TRUNK.length;

/** What says how the hand is turned. */
const TURNS = Array.from({ length: ALL }, (_, n) => n < HANDS && n % HAND >= 3 && n % HAND < 9);

type Track = { readonly from: number; readonly width: number; readonly ms: Float32Array; readonly values: Float32Array; readonly comes: Float32Array; readonly goes: Float32Array };

const guardOf = (i: 0 | 1): number[] => [...FIST_GUARD.own[i], ...FIST_GUARD.knuckles, ...FIST_GUARD.palm, ...FIST_GUARD.elbow, 0, 1, 0];
const unit = ([x, y, z]: Way): number[] => {
  const by = 1 / Math.hypot(x, y, z);
  return [x * by, y * by, z * by];
};
/** A blow gets there at so many times its mean pace. */
const HITS = 2.1;

function createTrack(from: number, still: number[], keys: readonly { ms: number; how?: "hits" | "stands" }[], rows: number[][], wholeMs: number): Track {
  const width = still.length;
  const ms = Float32Array.from([0, ...keys.map((key) => key.ms), wholeMs]);
  const values = Float32Array.from([still, ...rows, still].flat());
  const [comes, goes] = [new Float32Array(values.length), new Float32Array(values.length)];
  keys.forEach(({ how }, key) => {
    const i = key + 1;
    for (let n = 0; n < width; n += 1) {
      const at = i * width + n;
      const came = (values[at] - values[at - width]) / (ms[i] - ms[i - 1]);
      const next = (values[at + width] - values[at]) / (ms[i + 1] - ms[i]);
      if (how === "hits") comes[at] = came * HITS;
      // Where it turns back it stands for a moment, and it never overshoots a key.
      else if (!how && came * next > 0) comes[at] = goes[at] = (2 * came * next) / (came + next);
    }
  });
  return { from, width, ms, values, comes, goes };
}

function build(move: FistMove): readonly Track[] {
  const { left, right, trunk } = WAYS[move];
  const { wholeMs } = FIST_MOVES[move];
  const hand = (keys: readonly HandKey[]) =>
    keys.map(({ at, knuckles, palm, elbow, shut = 1, lead = 0 }) => [...at, ...unit(knuckles), ...unit(palm), ...unit(elbow), 1, shut, lead]);
  return [
    createTrack(0, guardOf(0), left, hand(left), wholeMs),
    createTrack(HAND, guardOf(1), right, hand(right), wholeMs),
    createTrack(HANDS, TRUNK.map(() => 0), trunk, trunk.map((key) => TRUNK.map((part) => (key[part] ?? 0) * (METRES.has(part) ? 1 : DEG))), wholeMs),
  ];
}
const TRACKS = Object.fromEntries((Object.keys(WAYS) as FistMove[]).map((move) => [move, build(move)])) as unknown as Record<FistMove, readonly Track[]>;
const GUARD = Float32Array.from([...guardOf(0), ...guardOf(1), ...TRUNK.map(() => 0)]);

function read({ from, width, ms, values, comes, goes }: Track, at: number, out: Float32Array): void {
  let i = 0;
  while (i < ms.length - 2 && at > ms[i + 1]) i += 1;
  const span = ms[i + 1] - ms[i];
  const t = THREE.MathUtils.clamp((at - ms[i]) / span, 0, 1);
  const far = t * t * (3 - 2 * t);
  const leaves = t * (1 - t) * (1 - t) * span;
  const arrives = t * t * (t - 1) * span;
  const [a, b] = [i * width, (i + 1) * width];
  for (let n = 0; n < width; n += 1) {
    out[from + n] = values[a + n] * (1 - far) + values[b + n] * far + goes[a + n] * leaves + comes[b + n] * arrives;
  }
}

/** What was in the picture is let out in this (half the time, seconds): into the next move, home, and under a strike or a gun. */
const SOFT = { next: 0.05, home: 0.07, cut: 0.055 };
/** So much of the pace it had goes on into the next one; a strike takes over from a hand that stops. */
const CARRIED = { next: 0.8, cut: 0.25 };
/** The hand turns over slower than it goes, or it spins between two that lie far apart. */
const TURNS_SLOWER = 1.45;
/** No two are quite the same: how far out they go. */
const VARIES = 0.09;

export type ShownHand = {
  readonly at: THREE.Vector3;
  readonly knuckles: THREE.Vector3;
  readonly palm: THREE.Vector3;
  readonly elbow: THREE.Vector3;
  /** 0-1: how much of it is not the guard's; shut; and the shoulder comes ahead. */
  weight: number;
  shut: number;
  lead: number;
};
export const createShownHand = (): ShownHand => ({
  at: new THREE.Vector3(), knuckles: new THREE.Vector3(), palm: new THREE.Vector3(), elbow: new THREE.Vector3(), weight: 0, shut: 1, lead: 0,
});

export class FistWays {
  /** Left and right, out to the hand's own side, up and ahead. */
  readonly hands: readonly [ShownHand, ShownHand] = [createShownHand(), createShownHand()];
  readonly trunk = Object.fromEntries(TRUNK.map((part) => [part, 0])) as ShownTrunk;
  /** 0-1: something of a move is in the picture. */
  share = 0;
  private readonly values = Float32Array.from(GUARD);
  private readonly goal = Float32Array.from(GUARD);
  /** How far what is shown is from the way of the move, and its pace; and the pace of all that is shown (a second). */
  private readonly gap = new Float32Array(ALL);
  private readonly speed = new Float32Array(ALL);
  private readonly pace = new Float32Array(ALL);
  private serial = -1;
  private seconds = SOFT.next;
  /** Something is left to let out. */
  private lets = false;

  /** Another body, the menu, or a canvas that is new: the move under way is simply there. */
  reset(): void {
    this.serial = -1;
    this.lets = false;
    for (const one of [this.gap, this.speed, this.pace]) one.fill(0);
    this.values.set(GUARD);
    this.write();
  }

  /** Once per frame, before anything asks for the hands. `struck`: it was a strike or a gun that ended it. */
  step(view: FistShowView, struck: boolean, dt: number): void {
    const { values, goal, gap, speed, pace } = this;
    const { move, serial } = view;
    const changed = serial !== this.serial;
    if (move === null && !changed && !this.lets) return;
    if (move === null) goal.set(GUARD);
    else this.aim(move, view);
    if (changed) {
      // (The first one of all comes out of the guard anyway.)
      const carried = move === null ? CARRIED.cut : CARRIED.next;
      for (let n = 0; n < ALL; n += 1) {
        gap[n] = values[n] - goal[n];
        speed[n] = TURNS[n] ? 0 : pace[n] * carried;
      }
      this.seconds = move !== null ? SOFT.next : struck ? SOFT.cut : SOFT.home;
      this.serial = serial;
      this.lets = true;
    }
    if (this.lets) {
      // Every one on a critically damped spring (`easeTowards`).
      const pace = 2 / this.seconds;
      const slow = pace / TURNS_SLOWER;
      const fades = Math.exp(-pace * dt);
      const fadesSlow = Math.exp(-slow * dt);
      let most = 0;
      for (let n = 0; n < ALL; n += 1) {
        const rate = TURNS[n] ? slow : pace;
        const fade = TURNS[n] ? fadesSlow : fades;
        const push = (speed[n] + rate * gap[n]) * dt;
        speed[n] = (speed[n] - rate * push) * fade;
        gap[n] = (gap[n] + push) * fade;
        most = Math.max(most, Math.abs(gap[n]));
      }
      if (most < 1e-4) {
        this.lets = false;
        gap.fill(0);
      }
    }
    for (let n = 0; n < ALL; n += 1) {
      const next = goal[n] + gap[n];
      if (dt > 0) pace[n] = (next - values[n]) / dt;
      values[n] = next;
    }
    if (move === null && !this.lets) pace.fill(0);
    this.write();
  }

  private aim(move: FistMove, { ms, mirrored, chance }: FistShowView): void {
    const { goal } = this;
    for (const track of TRACKS[move]) read(track, ms, goal);
    // Where the hands meet they have to meet.
    if (move !== "crack" && move !== "squeeze" && move !== "bump" && move !== "roll") {
      const by = 1 + VARIES * (chance - 0.5) * 2;
      for (const from of [0, HAND]) for (let n = from; n < from + 3; n += 1) goal[n] = GUARD[n] + (goal[n] - GUARD[n]) * by;
    }
    if (!mirrored) return;
    for (let n = 0; n < HAND; n += 1) {
      const left = goal[n];
      goal[n] = goal[HAND + n];
      goal[HAND + n] = left;
    }
    // The guard of the two is not the same: at the ends each has its own.
    for (let n = 0; n < 3; n += 1) {
      const own = GUARD[n] - GUARD[HAND + n];
      goal[n] += own * (1 - goal[WEIGHT]);
      goal[HAND + n] -= own * (1 - goal[HAND + WEIGHT]);
    }
    for (let n = 0; n < TRUNK.length; n += 1) if (FLIPS.has(TRUNK[n])) goal[HANDS + n] *= -1;
    const [one, other] = [HANDS + TRUNK.indexOf("leftAhead"), HANDS + TRUNK.indexOf("rightAhead")];
    const ahead = goal[one];
    goal[one] = goal[other];
    goal[other] = ahead;
  }

  private write(): void {
    const { values, hands, trunk } = this;
    for (let i = 0; i < 2; i += 1) {
      const hand = hands[i];
      const from = i * HAND;
      hand.at.fromArray(values, from);
      hand.knuckles.fromArray(values, from + 3);
      hand.palm.fromArray(values, from + 6);
      hand.elbow.fromArray(values, from + 9);
      hand.weight = THREE.MathUtils.clamp(values[from + WEIGHT], 0, 1);
      hand.shut = THREE.MathUtils.clamp(values[from + SHUT], 0, 1);
      hand.lead = THREE.MathUtils.clamp(values[from + LEAD], 0, 1);
    }
    for (let n = 0; n < TRUNK.length; n += 1) trunk[TRUNK[n]] = values[HANDS + n];
    this.share = Math.max(hands[0].weight, hands[1].weight);
  }
}

// `__fistShow("bump")`: the next press of F is that one.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __fistShow: (move?: FistMove) => void }).__fistShow = (move = "bump") => { nextFistMove.move = move; };
}
