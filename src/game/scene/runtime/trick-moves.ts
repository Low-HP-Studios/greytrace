import type { KnifeCue } from "../../audio/knife-sounds";
import type { TrickId } from "../../melee/knife-tricks";
import type { Place } from "../../weapons/melee-looks";
import type { PoseKey, Turned } from "./trick-way";

/**
 * Every motion the knife makes for himself, as data: where the hand is, how it is turned, what its fingers do, and how often
 * the knife has turned round the finger. `trick-show.ts` plays them.
 *
 * What makes them look good: the hand turns by a quarter to half a turn from one pose to the next, the knife is seen from its
 * flat side, and every move is quick and is followed by a rest in which hand and knife only drift.
 */
export type Motion = "held" | "draw" | "otherDraw" | "shortDraw" | TrickId;
/** All but the two that have no times of their own. */
export type Told = Exclude<Motion, "held" | "spin">;
export type Moves = {
  way: readonly PoseKey[];
  /** Whole turns round the finger: 0 as it lies in the fist, and the edge leads when it grows. */
  turns: readonly (readonly [ms: number, turns: number])[];
  /** What is heard, and when (ms). One on a beat belongs to the trick that begins there. */
  cues: readonly (readonly [ms: number, cue: KnifeCue])[];
  /** Thrown: from, to (ms), and how far off the straight way it goes, right, up and back (metres). One that `hangs` stays up on its boards. */
  flies?: { from: number; to: number; goes: Place; hangs?: boolean };
  /**
   * The left hand from one moment to the other, told like the right one. `takes`: for a while it has the knife.
   */
  left?: { from: number; to: number; way: readonly PoseKey[]; lead?: number; takes?: Takes };
};
/**
 * The left hand takes the knife off the right finger and gives it back (ms). Both are told from the knife itself, so they fit on
 * every body: the open hand comes up `under` the grip (metres out of its palm), lies against it and shuts its fist, and only then
 * the finger goes `out` of the ring, straight along itself. Back the same way: the finger goes through the ring, the fist
 * opens, and the hand goes down from it before the knife turns again. The right hand must stand still from `nears` to `off`, and
 * from `meets` to `gone`.
 */
export type Takes = {
  nears: number; touches: number; has: number; frees: number; off: number;
  meets: number; through: number; lets: number; opens: number; gone: number;
  under: number; out: number;
  /** So far the knife leans away from the right palm meanwhile, to make room for the other hand's fingers (radians). */
  leans: number;
};

export const CUES = {
  tick: { sound: "tick" }, soft: { sound: "tick", level: 0.55 }, catch: { sound: "catch" }, tap: { sound: "catch", level: 0.5 },
  clap: { sound: "clap" }, away: { sound: "away" },
  /** Out of its sheath, and into the palm at the end of a long draw. */
  draw: { sound: "draw" }, drawShort: { sound: "drawShort" }, seat: { sound: "seat" },
} as const satisfies Record<string, KnifeCue>;

/** On the backs of the fingers, off them, and on the finger again (ms). */
export const LIES = { from: 120, to: 330, caught: 480 };

/** Half the picture at 1 m: across and up, with the default field of view. */
const WIDE = 0.829;
const HIGH = 0.4663;
/** A place in the picture, 0 to 1 from the left and from the top, and how far ahead of his eye (metres). */
const seen = (across: number, down: number, ahead: number): Place => [(across - 0.5) * 2 * WIDE * ahead, (0.5 - down) * 2 * HIGH * ahead, -ahead];

type Fingers = Pick<PoseKey, "shut" | "points">;
const FIST: Fingers = { shut: 1 };
const HOOK: Fingers = {};
const POINT: Fingers = { points: 1 };
const LOOSE: Fingers = { shut: 0.55 };

/** As he carries it: the back of the hand up, the claw behind the fist. */
const REST: Turned = [[-0.5, 0.79, -0.36], [-0.26, -0.54, -0.8]];
const AT_REST = seen(0.717, 0.837, 0.334);
const rest = (ms: number): PoseKey => ({ ms, at: AT_REST, turn: REST, ...FIST });
/** Nearer to his eye, and the claw more upright. */
const LIFTED: Turned = [[-0.72, 0.5, -0.48], [0.28, -0.42, -0.86]];
/** Up, the back of the hand to him and the finger leaning away: the knife turns over the fist like a plate that is tipped to him. */
const UP: Turned = [[-0.28, 0.66, -0.7], [-0.5, -0.65, -0.45]];
/** ... and seen from the thumb, the palm to the left. */
const LEANS: Turned = [[-0.15, 0.5, -0.85], [-0.98, -0.1, 0.1]];
/** The open palm to him. */
const PALM: Turned = [[-0.24, 0.88, -0.4], [-0.45, 0.2, 0.86]];
/** The knuckles ahead: the knife turns before the fist like a wheel. */
const AHEAD: Turned = [[-0.5, 0.16, -0.85], [-0.25, -0.95, -0.05]];
/** The back of the open hand to him, the knife behind the fingers. */
const OVER: Turned = [[-0.5, 0.78, -0.38], [0.1, -0.25, -0.96]];
/** Flat over the lower edge, the palm down. */
const FLAT: Turned = [[-0.88, 0.12, -0.42], [-0.05, -0.95, -0.3]];
/** Low across to the left, the back of the hand to him. */
const ACROSS: Turned = [[-0.88, 0.22, -0.42], [-0.1, -0.5, -0.86]];
/** Bent down under the edge. */
const DOWN: Turned = [[-0.75, -0.35, -0.55], [0.3, -0.85, -0.4]];
/** From above, the fingers down and the back of the hand to him: the knife hangs from the finger. */
const HANGS: Turned = [[-0.62, -0.72, -0.3], [0.1, 0.25, -0.96]];
/** The left hand from below, the palm up under the grip. */
const CUPS: Turned = [[0.36, 0.55, -0.75], [-0.45, 0.79, 0.42]];
const LEFT_ARM: Place = [-0.35, -0.75, 0.55];
/** Here one hand gives the knife to the other. */
const HANDS_OVER = seen(0.61, 0.7, 0.32);
const FROM_ABOVE: Place = [0.62, 0.62, 0.45];
const FROM_RIGHT: Place = [0.93, -0.2, 0.3];

export const TRICK_MOVES: Record<Told, Moves> = {
  draw: {
    way: [
      { ms: 0, at: seen(1.02, 0.98, 0.33), turn: FLAT, ...FIST, fore: FROM_RIGHT },
      { ms: 60, at: seen(0.7, 0.88, 0.34), turn: FLAT, ...LOOSE },
      { ms: 160, at: seen(0.72, 0.7, 0.37), turn: UP, ...POINT },
      { ms: 430, at: seen(0.735, 0.68, 0.37), turn: UP, ...POINT },
      { ms: 530, at: seen(0.72, 0.86, 0.34), turn: FLAT, ...HOOK },
      { ms: 650, at: seen(0.7, 0.78, 0.36), turn: OVER, ...HOOK },
      { ms: 760, at: seen(0.7, 0.8, 0.34), turn: OVER, ...HOOK },
      rest(860),
    ],
    turns: [[0, -4], [110, -3.8], [430, -1.4], [530, -1], [740, 0], [860, 0]],
    cues: [[0, CUES.draw], [130, CUES.tick], [240, CUES.tick], [350, CUES.tick], [560, CUES.tick], [740, CUES.seat]],
    left: { from: 0, to: 560, way: [{ ms: 0, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }, { ms: 560, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }] },
  },
  otherDraw: {
    way: [
      { ms: 0, at: seen(1.02, 0.98, 0.33), turn: FLAT, ...FIST, fore: FROM_RIGHT },
      { ms: 60, at: seen(0.68, 0.84, 0.34), turn: FLAT, ...LOOSE },
      { ms: 150, at: seen(0.8, 0.78, 0.34), turn: UP, ...POINT },
      { ms: 300, at: seen(0.8, 0.8, 0.34), turn: UP, ...POINT },
      { ms: 420, at: seen(0.4, 0.8, 0.36), turn: ACROSS, ...HOOK, fore: FROM_RIGHT },
      { ms: 490, at: seen(0.38, 0.81, 0.36), turn: ACROSS, ...HOOK, fore: FROM_RIGHT },
      { ms: 610, at: seen(0.66, 0.78, 0.36), turn: OVER, ...HOOK },
      { ms: 750, at: seen(0.69, 0.8, 0.34), turn: OVER, ...HOOK },
      rest(860),
    ],
    turns: [[0, -4], [100, -3.8], [320, -2.2], [420, -1.78], [490, -1.72], [740, 0], [860, 0]],
    cues: [[0, CUES.draw], [120, CUES.tick], [230, CUES.tick], [360, CUES.soft], [610, CUES.tick], [740, CUES.seat]],
    left: { from: 0, to: 620, way: [{ ms: 0, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }, { ms: 620, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }] },
  },
  shortDraw: {
    way: [{ ms: 0, at: seen(0.95, 1.05, 0.33), turn: FLAT, ...LOOSE }, { ms: 110, at: seen(0.7, 0.76, 0.35), turn: OVER, ...HOOK }],
    turns: [[0, -1], [110, -0.15]],
    cues: [[0, CUES.drawShort]],
  },
  wheel: {
    way: [
      { ms: 0, at: seen(0.67, 0.72, 0.37), turn: UP, ...POINT }, { ms: 110, at: seen(0.68, 0.7, 0.37), turn: UP, ...POINT },
      { ms: 215, at: seen(0.67, 0.72, 0.37), turn: UP, ...POINT }, { ms: 325, at: seen(0.68, 0.7, 0.37), turn: UP, ...POINT }, { ms: 430, at: seen(0.67, 0.72, 0.37), turn: UP, ...POINT },
    ],
    turns: [[0, 0], [430, 2]],
    cues: [[0, CUES.tick], [218, CUES.tick]],
  },
  snap: {
    way: [
      { ms: 0, at: seen(0.69, 0.78, 0.35), turn: OVER, ...HOOK }, { ms: 120, at: seen(0.665, 0.74, 0.38), turn: OVER, ...HOOK }, { ms: 230, at: seen(0.67, 0.75, 0.37), turn: OVER, ...HOOK },
      { ms: 320, at: seen(0.67, 0.74, 0.37), turn: OVER, ...HOOK }, { ms: 460, at: seen(0.69, 0.79, 0.35), turn: OVER, ...HOOK },
    ],
    turns: [[0, 0], [120, 0.5], [300, 0.5], [440, 0], [460, 0]],
    cues: [[0, CUES.soft], [115, CUES.catch], [425, CUES.catch]],
  },
  toss: {
    way: [
      { ms: 0, at: seen(0.67, 0.75, 0.36), turn: UP, ...POINT }, { ms: 50, at: seen(0.67, 0.83, 0.36), turn: UP, ...POINT }, { ms: 110, at: seen(0.66, 0.74, 0.37), turn: UP, ...POINT },
      { ms: 420, at: seen(0.67, 0.74, 0.38), turn: UP, ...POINT }, { ms: 475, at: seen(0.67, 0.81, 0.38), turn: UP, ...POINT }, { ms: 540, at: seen(0.67, 0.74, 0.38), turn: UP, ...POINT },
    ],
    turns: [[0, 0], [70, 0.05], [430, 2], [540, 2.72]],
    cues: [[75, CUES.tick], [430, CUES.catch]],
    flies: { from: 70, to: 430, goes: [0.065, 0.11, -0.01] },
  },
  back: {
    way: [
      { ms: 0, at: seen(0.715, 0.73, 0.37), turn: PALM, ...HOOK }, { ms: 110, at: seen(0.725, 0.71, 0.37), turn: PALM, ...HOOK }, { ms: 215, at: seen(0.715, 0.73, 0.37), turn: PALM, ...HOOK },
      { ms: 325, at: seen(0.725, 0.71, 0.37), turn: PALM, ...HOOK }, { ms: 430, at: seen(0.715, 0.73, 0.37), turn: PALM, ...HOOK },
    ],
    turns: [[0, 0], [430, -2]],
    cues: [[0, CUES.tick], [218, CUES.tick]],
  },
  roll: {
    way: [
      { ms: 0, at: seen(0.71, 0.75, 0.36), turn: PALM }, { ms: 120, at: seen(0.7, 0.8, 0.36), turn: FLAT }, { ms: 225, at: seen(0.69, 0.77, 0.36), turn: FLAT }, { ms: 330, at: seen(0.695, 0.775, 0.36), turn: FLAT },
      { ms: 470, at: seen(0.71, 0.75, 0.37), turn: PALM }, { ms: 580, at: seen(0.71, 0.75, 0.38), turn: PALM },
    ],
    turns: [[0, 0], [LIES.from, 0.5], [LIES.to, 1.5], [LIES.caught, 2], [580, 2.5]],
    cues: [[0, CUES.soft], [LIES.from, CUES.tap], [LIES.to, CUES.tick], [LIES.caught, CUES.catch]],
  },
  sail: {
    way: [
      { ms: 0, at: seen(0.67, 0.78, 0.38), turn: UP, ...POINT }, { ms: 90, at: seen(0.67, 0.9, 0.38), turn: UP, ...POINT }, { ms: 170, at: seen(0.67, 0.73, 0.4), turn: UP, ...POINT }, { ms: 500, at: seen(0.67, 0.82, 0.4), turn: UP, ...POINT },
      { ms: 890, at: seen(0.67, 0.74, 0.4), turn: UP, ...POINT }, { ms: 960, at: seen(0.67, 0.82, 0.4), turn: UP, ...POINT }, { ms: 1200, at: seen(0.68, 0.72, 0.4), turn: UP, ...POINT }, { ms: 1640, at: seen(0.68, 0.74, 0.39), turn: UP, ...POINT },
    ],
    turns: [[0, 0], [130, 0.05], [900, 5], [1000, 5.9], [1150, 7], [1350, 8.1], [1640, 9]],
    cues: [[130, CUES.tick], [900, CUES.catch], [1012, CUES.soft], [1141, CUES.soft], [1310, CUES.soft]],
    flies: { from: 130, to: 900, goes: [0.03, 0.14, -0.05], hangs: true },
  },
  dip: {
    way: [
      rest(0),
      { ms: 170, at: seen(0.71, 1.02, 0.33), turn: DOWN, ...LOOSE },
      { ms: 330, at: seen(0.7, 0.72, 0.36), turn: UP, ...POINT },
      { ms: 760, at: seen(0.71, 0.7, 0.36), turn: UP, ...POINT },
      { ms: 930, at: seen(0.71, 0.98, 0.33), turn: FLAT, shut: 0.7 },
      { ms: 1080, at: seen(0.715, 0.83, 0.334), turn: REST, ...FIST },
      rest(1250),
    ],
    turns: [[0, 0], [170, 0.1], [330, 0.7], [640, 2.6], [800, 3], [1250, 3]],
    cues: [[200, CUES.soft], [420, CUES.tick], [560, CUES.tick], [740, CUES.soft], [980, CUES.tap]],
  },
  lift: {
    way: [
      rest(0),
      { ms: 420, at: seen(0.69, 0.78, 0.27), turn: LIFTED, ...FIST },
      { ms: 850, at: seen(0.68, 0.77, 0.265), turn: [[-0.78, 0.4, -0.48], [0.32, -0.4, -0.86]], ...FIST },
      { ms: 1300, at: seen(0.71, 0.83, 0.33), turn: REST, ...FIST },
      rest(1500),
    ],
    turns: [[0, 0], [1500, 0]],
    cues: [],
  },
  swing: {
    way: [
      rest(0),
      { ms: 160, at: seen(0.7, 0.88, 0.34), turn: FLAT, ...HOOK },
      { ms: 330, at: seen(0.68, 0.74, 0.36), turn: OVER, ...HOOK },
      { ms: 620, at: seen(0.69, 0.75, 0.36), turn: OVER, ...HOOK },
      { ms: 790, at: seen(0.715, 0.86, 0.335), turn: REST, ...FIST },
      rest(950),
    ],
    turns: [[0, 0], [120, 0.1], [330, 1], [470, 1.5], [680, 2], [950, 2]],
    cues: [[170, CUES.soft], [330, CUES.tick], [650, CUES.tap]],
  },
  turnOver: {
    way: [
      rest(0),
      { ms: 200, at: seen(0.63, 0.82, 0.31), turn: REST, ...FIST },
      { ms: 480, at: seen(0.51, 0.75, 0.275), turn: LIFTED, ...FIST },
      { ms: 900, at: seen(0.495, 0.73, 0.27), turn: [[-0.74, 0.46, -0.49], [0.3, -0.42, -0.86]], ...FIST },
      { ms: 1650, at: seen(0.5, 0.74, 0.275), turn: [[-0.68, 0.55, -0.48], [0.22, -0.45, -0.86]], ...FIST },
      { ms: 1800, at: seen(0.55, 0.92, 0.3), turn: OVER, ...LOOSE },
      { ms: 2000, at: seen(0.57, 0.72, 0.34), turn: PALM, ...HOOK },
      { ms: 2300, at: seen(0.565, 0.69, 0.34), turn: [[-0.12, 0.92, -0.38], [-0.3, 0.28, 0.91]], ...HOOK },
      { ms: 3100, at: seen(0.56, 0.7, 0.335), turn: [[-0.22, 0.88, -0.42], [-0.05, 0.38, 0.92]], ...HOOK },
      { ms: 4000, at: seen(0.565, 0.69, 0.34), turn: [[-0.08, 0.93, -0.36], [-0.42, 0.22, 0.88]], ...HOOK },
      { ms: 4300, at: seen(0.57, 0.7, 0.34), turn: [[-0.1, 0.93, -0.36], [-0.4, 0.22, 0.88]], ...HOOK },
      { ms: 4500, at: seen(0.64, 0.92, 0.33), turn: OVER, ...LOOSE },
      { ms: 4700, at: seen(0.71, 0.835, 0.334), turn: REST, ...FIST },
      rest(5000),
    ],
    turns: [[0, 0], [1700, 0], [2000, -0.08], [3100, -0.02], [4000, -0.09], [4300, -0.07], [4550, 0], [5000, 0]],
    cues: [[1780, CUES.soft], [1960, CUES.tap], [4380, CUES.soft], [4600, CUES.tap]],
    left: { from: 0, to: 4700, way: [{ ms: 0, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }, { ms: 4700, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }] },
  },
  chain: {
    way: [
      rest(0),
      { ms: 160, at: seen(0.7, 1, 0.33), turn: DOWN, ...LOOSE },
      { ms: 300, at: seen(0.67, 0.72, 0.36), turn: UP, ...POINT },
      { ms: 850, at: seen(0.68, 0.7, 0.36), turn: UP, ...POINT },
      { ms: 1000, at: seen(0.66, 0.75, 0.33), turn: PALM, ...HOOK },
      { ms: 1560, at: seen(0.65, 0.73, 0.33), turn: PALM, ...HOOK },
      { ms: 1720, at: seen(0.68, 0.74, 0.34), turn: LEANS, ...POINT },
      { ms: 2250, at: seen(0.67, 0.72, 0.34), turn: LEANS, ...POINT },
      { ms: 2420, at: seen(0.66, 0.8, 0.36), turn: AHEAD, ...POINT },
      { ms: 3020, at: seen(0.67, 0.78, 0.36), turn: AHEAD, ...POINT },
      { ms: 3180, at: seen(0.65, 0.78, 0.33), turn: OVER, ...HOOK },
      { ms: 3760, at: seen(0.64, 0.76, 0.33), turn: OVER, ...HOOK },
      { ms: 3930, at: seen(0.6, 0.74, 0.29), turn: PALM, ...HOOK },
      { ms: 4650, at: seen(0.61, 0.73, 0.285), turn: [[-0.12, 0.92, -0.38], [-0.2, 0.3, 0.93]], ...HOOK },
      { ms: 4850, at: seen(0.68, 0.82, 0.34), turn: FLAT, ...LOOSE },
      { ms: 5030, at: seen(0.69, 0.72, 0.36), turn: UP, ...POINT },
      { ms: 5700, at: seen(0.7, 0.7, 0.36), turn: UP, ...POINT },
      { ms: 5880, at: seen(0.7, 0.98, 0.33), turn: FLAT, shut: 0.7 },
      { ms: 6060, at: seen(0.7, 0.81, 0.32), turn: LIFTED, ...FIST },
      { ms: 6500, at: seen(0.695, 0.8, 0.315), turn: LIFTED, ...FIST },
      rest(6900),
    ],
    turns: [
      [0, 0], [160, 0.1], [300, 0.6], [680, 2.5], [850, 2.62], [1000, 3.4], [1400, 4.9], [1600, 5], [1720, 5.3], [2100, 6.9], [2280, 7], [2420, 7.4], [2850, 9.38], [3040, 9.52],
      [3180, 9.2], [3560, 7.12], [3780, 7], [3930, 7.1], [4350, 7.9], [4700, 8], [4850, 8.2], [5030, 9], [5450, 11.6], [5750, 12], [6900, 12],
    ],
    cues: [],
    left: { from: 0, to: 6500, way: [{ ms: 0, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }, { ms: 6500, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 }] },
  },
  bothHands: {
    way: [
      rest(0),
      { ms: 260, at: seen(0.8, 1.25, 0.33), turn: DOWN, ...LOOSE },
      { ms: 420, at: seen(1.1, 0.5, 0.36), turn: DOWN, ...LOOSE, fore: FROM_ABOVE },
      { ms: 640, at: seen(0.67, 0.26, 0.36), turn: HANGS, ...HOOK, fore: FROM_ABOVE },
      { ms: 1950, at: seen(0.66, 0.28, 0.36), turn: HANGS, ...HOOK, fore: FROM_ABOVE },
      { ms: 2250, at: seen(0.68, 0.66, 0.35), turn: PALM, ...HOOK },
      { ms: 2850, at: seen(0.67, 0.68, 0.35), turn: PALM, ...HOOK },
      { ms: 3020, at: seen(0.66, 0.74, 0.35), turn: LEANS, ...POINT },
      { ms: 3550, at: seen(0.65, 0.72, 0.35), turn: LEANS, ...POINT },
      { ms: 3750, at: seen(0.57, 0.74, 0.29), turn: PALM, ...LOOSE },
      { ms: 4500, at: seen(0.56, 0.72, 0.28), turn: [[-0.12, 0.92, -0.38], [-0.1, 0.35, 0.93]], ...HOOK },
      { ms: 5150, at: seen(0.57, 0.73, 0.285), turn: PALM, ...HOOK },
      { ms: 5480, at: HANDS_OVER, turn: PALM, ...HOOK },
      { ms: 6130, at: HANDS_OVER, turn: PALM, ...HOOK },
      { ms: 6500, at: seen(0.78, 0.84, 0.34), turn: OVER, ...LOOSE },
      { ms: 7000, at: seen(0.77, 0.82, 0.34), turn: OVER, ...LOOSE },
      { ms: 7650, at: seen(0.78, 0.84, 0.34), turn: OVER, ...LOOSE },
      { ms: 8060, at: HANDS_OVER, turn: PALM, ...HOOK },
      { ms: 8660, at: HANDS_OVER, turn: PALM, ...HOOK },
      { ms: 8900, at: seen(0.66, 0.7, 0.35), turn: PALM, ...HOOK },
      { ms: 9250, at: seen(0.67, 0.7, 0.36), turn: PALM, ...HOOK },
      { ms: 9420, at: seen(0.69, 0.74, 0.36), turn: UP, ...POINT },
      { ms: 10150, at: seen(0.7, 0.71, 0.36), turn: UP, ...POINT },
      { ms: 10350, at: seen(0.7, 0.98, 0.33), turn: FLAT, shut: 0.7 },
      { ms: 10560, at: seen(0.7, 0.81, 0.32), turn: LIFTED, ...FIST },
      { ms: 11200, at: seen(0.7, 0.81, 0.32), turn: LIFTED, ...FIST },
      rest(11600),
    ],
    turns: [
      [0, 0], [260, 0], [640, 0.5], [920, 0.2], [1220, 0.35], [1530, 0.23], [1830, 0.31], [1980, 0.22], [2250, 1], [2700, 2.9], [2900, 3], [3020, 3.3], [3400, 4.9], [3600, 5], [5150, 5.02], [5480, 5.06], [8640, 5.06],
      [8900, 5.9], [9250, 7.4], [9420, 8], [9850, 9.8], [10150, 10], [11600, 10],
    ],
    cues: [],
    left: {
      from: 0, to: 11100, lead: 1,
      way: [
        { ms: 0, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 },
        { ms: 5200, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0 },
        { ms: 5600, at: seen(0.38, 1.1, 0.3), turn: CUPS, shut: 0, fore: LEFT_ARM },
        { ms: 6150, at: seen(0.42, 0.72, 0.3), turn: CUPS, shut: 0, fore: LEFT_ARM },
        { ms: 6560, at: seen(0.43, 0.62, 0.29), turn: [[0.5, 0.84, -0.2], [0.22, 0.1, 0.97]], shut: 0, fore: LEFT_ARM },
        { ms: 6950, at: seen(0.425, 0.6, 0.285), turn: [[0.4, 0.88, -0.24], [0.08, 0.2, 0.97]], shut: 0, fore: LEFT_ARM },
        { ms: 7300, at: seen(0.4, 0.64, 0.3), turn: [[0.05, 0.9, -0.42], [0.1, -0.4, -0.9]], shut: 0, fore: LEFT_ARM },
        { ms: 7650, at: seen(0.405, 0.63, 0.3), turn: [[-0.05, 0.92, -0.38], [0.02, -0.38, -0.92]], shut: 0, fore: LEFT_ARM },
        { ms: 8060, at: seen(0.42, 0.72, 0.3), turn: CUPS, shut: 0, fore: LEFT_ARM },
        { ms: 8640, at: seen(0.34, 1.05, 0.3), turn: CUPS, shut: 0, fore: LEFT_ARM },
        { ms: 8950, at: seen(0.25, 1.4, 0.3), turn: CUPS, shut: 0.2, fore: LEFT_ARM },
        { ms: 11100, at: seen(0.2, 1.4, 0.3), turn: [[0.5, 0.6, -0.6], [0.4, -0.7, -0.5]], shut: 0.3 },
      ],
      takes: { nears: 5560, touches: 5740, has: 5870, frees: 5920, off: 6090, meets: 8110, through: 8290, lets: 8330, opens: 8450, gone: 8640, under: 0.1, out: 0.06, leans: 0.24 },
    },
  },
};

/**
 * Round the finger for as long as he presses: the hand in a calm one and in a crazy one (`ms` 0 to 1000). It goes round a
 * small circle with the knife, which grows, and trembles at the top (metres, and turns of that for one of the knife).
 */
export const SPIN_WAY: readonly PoseKey[] = [
  { ms: 0, at: seen(0.7, 0.75, 0.36), turn: PALM, ...HOOK }, { ms: 1000, at: seen(0.69, 0.7, 0.355), turn: PALM, ...HOOK },
];
export const SPIN_LIVES = { circle: 0.003, more: 0.007, trembles: 0.0022, often: 3, dip: 0.022, dips: 170 };

// In a long look every turn is heard as it goes by, and the grip as the fist shuts on it.
for (const look of ["chain", "bothHands"] as const) {
  const { turns, way } = TRICK_MOVES[look];
  const cues: [number, KnifeCue][] = [];
  turns.slice(1).forEach(([ms, now], i) => {
    const [fromMs, from] = turns[i];
    for (let turn = Math.floor(Math.min(from, now)) + 1; turn < Math.max(from, now); turn += 1) cues.push([fromMs + (ms - fromMs) * Math.abs((turn - from) / (now - from)), CUES.tick]);
  });
  way.slice(1).forEach(({ ms, shut = 0 }, i) => {
    if (shut === 1 && (way[i].shut ?? 0) < 1) cues.push([ms, CUES.tap]);
  });
  const takes = TRICK_MOVES[look].left?.takes;
  if (takes) cues.push([takes.has, CUES.tap], [takes.through, CUES.soft]);
  TRICK_MOVES[look] = { ...TRICK_MOVES[look], cues: cues.sort(([a], [b]) => a - b) };
}
