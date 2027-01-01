import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { KNIFE_LOOK } from "../../anim/knife";
import { variation } from "../../anim/punch";
import type { MeleeView } from "../../melee/melee";
import type { MeleeBlow, MeleeRow } from "../../melee/melee-data";
import type { HandGrip } from "../../weapons/grips";
import type { MeleeHold, Place } from "../../weapons/melee-looks";
import { HandTurn } from "./hand-turn";
import { createSpot, turnHand } from "./knife-moves";
import { createOpenHand, type KnifeFrame, type KnifePose, type OpenHand } from "./knife-pose";
import { handOnKnife } from "./melee-model";
import { onFinger } from "./trick-show";
import { viewModelScale } from "./view-model";

/**
 * The strikes of the knife, a claw in the reverse hold. It comes out at the little finger and its edge looks where the
 * knuckles look. The light ones: across from the upper right to the lower left behind the open left hand (`slash`), out of the
 * lower left with the hand turned over (`back`), and the point from the right into what the left hand holds (`stab`). The
 * heavy one is the claw down from his ear, stuck and torn out (`hook`). In the air the arm shoots up through the middle (`flying`), or the claw comes from above (`talon`).
 *
 * Each one is a way through a few places of the hand, told by where the grip is, where knuckles and claw look and from
 * where the forearm comes, so what a wrist cannot do is seen in the table. It is at the hit at the rules' own time, stands
 * where the rules let it wait, and goes on without a stop where it met nobody. It sets off from wherever the hand is, with
 * its speed (`KnifeFlow`), and where the next one is asked for already the hand goes only half the way home and out again.
 *
 * On the ground each has four beats that the eye can follow: back on an arc, a short stop, the cut, and the hand stands
 * where that ends before it goes home. Outside the cut it never goes further than about 10 cm in 1/60 s.
 *
 * Before his own eyes it is as large as when it is carried, whatever the field of view, and the arm is laid so that its
 * elbow is out of the picture: `KnifePose.fore`.
 */
const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

type Key = {
  /** From the press, in the rules' times these were made for; after the hit from there (ms). */
  ms: number;
  /**
   * The middle of the grip: right, up, back. Before the hit from his eye, and as the others see it from his shoulder; at the
   * hit and after it from where the grip is when the claw is there.
   */
  at: Place;
  seen: Place;
  /** Where the knuckles look, and where the claw does. */
  along: Place;
  claw: Place;
  /** From his wrist to his elbow, as he sees it; and as the others see it which way the elbow goes. */
  arm: Place;
  pole: Place;
  /** Where knuckles and claw look as the others see it, where a whole arm needs it otherwise. */
  others?: readonly [along: Place, claw: Place];
};
/** The left hand, all of it from the press: out to its own side, up and ahead, as in `KnifePose.left`. */
type LeftKey = { ms: number; at: Place; seen: Place; knuckles: Place; palm: Place; elbow: Place; open: number };
type ClawBlow = {
  /** The press to the hit; and on from there. In what it struck it stands first, and is home at the same moment. */
  before: readonly Key[];
  hit: Omit<Key, "ms">;
  after: readonly Key[];
  /** From where the hand was to its first place until then, and home from and to (ms after the hit); neither way is straight. */
  leaves: number;
  home: readonly [from: number, to: number];
  bows?: { out: Place; home: Place };
  /** The left hand sweeps along, and goes home from and to (ms after the press). */
  left: readonly LeftKey[];
  leftHome: readonly [from: number, to: number];
  /** Once round its ring: from, to (ms after the press), and how often. */
  ring?: { from: number; to: number; turns: number };
  /** 0-1: how far the boards spread for it. */
  opens: number;
  /** It goes this far into a body (metres). */
  sinks: number;
};

/** The times the keys were made for: from the press to the hit, and to the end. */
const MADE_FOR: Record<MeleeBlow, { land: number; whole: number }> = {
  slash: { land: 280, whole: 820 }, back: { land: 280, whole: 820 }, stab: { land: 280, whole: 820 },
  hook: { land: 420, whole: 1150 }, flying: { land: 150, whole: 580 }, talon: { land: 260, whole: 1000 },
};

export const CLAW_BLOWS: Record<MeleeBlow, ClawBlow> = {
  // From the upper right edge to the lower left. The left hand sweeps across first and opens the way.
  slash: {
    before: [
      { ms: 170, at: [0.25, 0.09, -0.405], seen: [0.26, 0.18, -0.12], along: [-0.75, 0.05, -0.65], claw: [-0.3, -0.6, -0.72], arm: [0.8, -0.05, 0.6], pole: [0.95, 0.1, 0.3], others: [[-0.42, 0.52, -0.75], [0.11, -0.79, -0.6]] },
      { ms: 196, at: [0.264, 0.1, -0.4], seen: [0.27, 0.19, -0.11], along: [-0.75, 0.05, -0.65], claw: [-0.26, -0.6, -0.74], arm: [0.8, -0.05, 0.6], pole: [0.95, 0.1, 0.3], others: [[-0.42, 0.52, -0.75], [0.11, -0.79, -0.6]] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.93, 0.05, -0.37], claw: [0.1, -0.55, -0.72], arm: [0.76, -0.3, 0.62], pole: [0.95, 0.12, 0.2] },
    after: [
      { ms: 85, at: [-0.27, -0.185, 0.02], seen: [-0.3, -0.24, 0.12], along: [-0.85, 0.12, -0.5], claw: [0.33, 0.55, -0.68], arm: [0.8, -0.42, 0.5], pole: [0.85, -0.4, 0.1] },
      { ms: 200, at: [-0.3, -0.2, 0.03], seen: [-0.36, -0.28, 0.18], along: [-0.86, 0.12, -0.5], claw: [0.3, 0.66, -0.6], arm: [0.8, -0.35, 0.45], pole: [0.75, -0.6, 0] },
    ],
    leaves: 170, home: [215, 520], bows: { out: [0.05, -0.01, 0.02], home: [0, -0.02, 0.02] }, opens: 0.4, sinks: 0.02,
    left: [
      { ms: 130, at: [-0.12, -0.1, 0.4], seen: [-0.02, -0.12, 0.45], knuckles: [-0.8, 0.2, 0.55], palm: [0, -0.95, -0.3], elbow: [0.9, -0.1, -0.3], open: 1 },
      { ms: 185, at: [-0.04, -0.07, 0.42], seen: [0.16, -0.1, 0.43], knuckles: [-0.55, 0.3, 0.78], palm: [-0.1, -0.95, 0.1], elbow: [0.9, -0.2, -0.3], open: 1 },
      { ms: 310, at: [0.28, 0.03, 0.38], seen: [0.42, -0.1, 0.34], knuckles: [-0.1, 0.85, 0.5], palm: [-0.2, -0.4, 0.9], elbow: [0.6, -0.8, -0.3], open: 1 },
      { ms: 430, at: [0.31, -0.02, 0.35], seen: [0.42, -0.25, 0.25], knuckles: [0, 0.75, 0.65], palm: [-0.2, -0.6, 0.75], elbow: [0.6, -0.8, -0.3], open: 1 },
    ],
    leftHome: [500, 790],
  },
  // The hand turned over, out of the lower left with the claw ahead, and up to the right, where the fist stands near and large.
  back: {
    before: [
      { ms: 170, at: [-0.255, -0.115, -0.42], seen: [-0.32, -0.12, -0.22], along: [-0.2, 0.86, -0.46], claw: [-0.7, -0.15, -0.7], arm: [0.5, -0.36, 0.79], pole: [0.7, -0.7, -0.1], others: [[-0.35, 0.8, -0.5], [0.1, -0.35, -0.93]] },
      { ms: 196, at: [-0.27, -0.122, -0.412], seen: [-0.33, -0.12, -0.21], along: [-0.2, 0.86, -0.46], claw: [-0.72, -0.12, -0.68], arm: [0.5, -0.36, 0.79], pole: [0.7, -0.7, -0.1], others: [[-0.35, 0.8, -0.5], [0.1, -0.35, -0.93]] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [0, 0.87, -0.48], claw: [-0.5, -0.42, -0.75], arm: [0.5, -0.68, 0.53], pole: [0.8, -0.55, 0.1], others: [[-0.25, 0.62, -0.74], [0.12, -0.74, -0.66]] },
    after: [
      { ms: 85, at: [0.15, 0.04, 0.05], seen: [0.28, 0.06, 0.08], along: [-0.1, 0.9, -0.35], claw: [-0.5, -0.4, -0.75], arm: [0.4, -0.85, 0.4], pole: [0.9, -0.4, 0.2], others: [[-0.07, 0.68, -0.73], [-0.48, -0.66, -0.57]] },
      { ms: 200, at: [0.168, 0.045, 0.08], seen: [0.36, 0.08, 0.16], along: [-0.2, 0.92, -0.2], claw: [-0.72, -0.35, -0.6], arm: [0.35, -0.88, 0.4], pole: [0.9, -0.4, 0.3], others: [[0.02, 0.67, -0.74], [-0.71, -0.52, -0.48]] },
    ],
    leaves: 170, home: [215, 520], bows: { out: [0, -0.02, 0.03], home: [0.04, -0.01, 0] }, opens: 0.4, sinks: 0.02,
    left: [
      { ms: 140, at: [0.16, -0.02, 0.42], seen: [0, -0.16, 0.45], knuckles: [-0.6, 0.35, 0.7], palm: [0.1, -0.7, 0.7], elbow: [0.8, -0.5, -0.3], open: 1 },
      { ms: 196, at: [0.18, 0, 0.42], seen: [0.24, -0.06, 0.42], knuckles: [-0.15, 0.75, 0.6], palm: [0.1, -0.5, 0.85], elbow: [0.7, -0.7, -0.2], open: 1 },
      { ms: 310, at: [0.31, -0.12, 0.37], seen: [0.42, -0.02, 0.32], knuckles: [0.1, 0.6, 0.7], palm: [0.1, -0.7, 0.7], elbow: [0.5, -0.85, -0.2], open: 1 },
      { ms: 430, at: [0.3, -0.15, 0.35], seen: [0.44, -0.06, 0.28], knuckles: [0.1, 0.55, 0.75], palm: [0, -0.7, 0.7], elbow: [0.5, -0.85, -0.2], open: 1 },
    ],
    leftHome: [500, 790],
  },
  // Into what the left hand holds: the fist upright from the right, the point ahead, all the way through, and torn back to him.
  stab: {
    before: [
      { ms: 170, at: [0.245, -0.03, -0.385], seen: [0.3, 0, -0.1], along: [-0.1, 0.92, -0.35], claw: [-0.2, -0.35, -0.9], arm: [0.55, -0.75, 0.35], pole: [0.8, -0.6, 0.3], others: [[-0.01, 0.92, -0.4], [-0.55, -0.34, -0.76]] },
      { ms: 196, at: [0.26, -0.035, -0.378], seen: [0.31, 0, -0.09], along: [-0.1, 0.92, -0.35], claw: [-0.12, -0.35, -0.92], arm: [0.55, -0.75, 0.35], pole: [0.8, -0.6, 0.3], others: [[-0.01, 0.92, -0.4], [-0.55, -0.34, -0.76]] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.3, 0.88, -0.38], claw: [-0.88, -0.38, -0.25], arm: [0.6, -0.6, 0.5], pole: [0.85, -0.5, 0.1], others: [[-0.38, 0.77, -0.5], [-0.83, -0.53, -0.18]] },
    after: [
      { ms: 65, at: [-0.27, -0.05, 0.04], seen: [-0.17, 0.02, 0.06], along: [-0.4, 0.85, -0.35], claw: [-0.85, -0.5, -0.1], arm: [0.65, -0.6, 0.45], pole: [0.85, -0.5, 0.1] },
      { ms: 205, at: [0.1, -0.07, 0.13], seen: [0.06, -0.1, 0.26], along: [-0.5, 0.78, -0.36], claw: [-0.75, -0.6, -0.2], arm: [0.55, -0.72, 0.4], pole: [0.8, -0.6, 0], others: [[-0.58, 0.52, -0.63], [-0.62, -0.78, -0.07]] },
      { ms: 290, at: [0.112, -0.078, 0.135], seen: [0.07, -0.11, 0.27], along: [-0.5, 0.78, -0.36], claw: [-0.75, -0.6, -0.2], arm: [0.55, -0.72, 0.4], pole: [0.8, -0.6, 0], others: [[-0.58, 0.52, -0.63], [-0.62, -0.78, -0.07]] },
    ],
    leaves: 170, home: [290, 520], bows: { out: [0.03, -0.01, 0.02], home: [0.02, 0.02, 0] }, opens: 0.4, sinks: 0.03,
    left: [
      { ms: 130, at: [0.2, -0.04, 0.4], seen: [0.3, -0.1, 0.4], knuckles: [-0.1, 0.65, 0.75], palm: [-0.95, 0, 0.3], elbow: [0.6, -0.8, -0.2], open: 1 },
      { ms: 220, at: [0.07, -0.05, 0.5], seen: [0.14, -0.14, 0.52], knuckles: [-0.15, 0.75, 0.65], palm: [-0.95, -0.1, 0.25], elbow: [0.7, -0.7, -0.2], open: 1 },
      { ms: 325, at: [0.3, -0.12, 0.38], seen: [0.17, -0.16, 0.48], knuckles: [-0.1, 0.75, 0.65], palm: [-0.9, -0.2, 0.35], elbow: [0.7, -0.7, -0.2], open: 1 },
      { ms: 450, at: [0.3, -0.16, 0.35], seen: [0.32, -0.24, 0.34], knuckles: [0, 0.5, 0.85], palm: [-0.7, -0.6, 0.2], elbow: [0.6, -0.8, -0.2], open: 0.7 },
    ],
    leftHome: [500, 790],
  },
  // The left hand shoves him off, one turn of the ring at the ear, down through him, a stop, and torn out to the lower left.
  hook: {
    before: [
      { ms: 150, at: [0.2, 0.02, -0.4], seen: [0.24, 0.12, -0.12], along: [-0.3, 0.85, -0.45], claw: [-0.6, -0.35, -0.7], arm: [0.5, -0.8, 0.3], pole: [1, -0.1, 0.1] },
      { ms: 240, at: [0.265, 0.1, -0.4], seen: [0.26, 0.26, -0.06], along: [-0.2, 0.9, -0.35], claw: [-0.5, -0.4, -0.75], arm: [0.55, -0.75, 0.35], pole: [1, 0.1, 0] },
      { ms: 315, at: [0.29, 0.14, -0.4], seen: [0.18, 0.32, -0.16], along: [-0.3, 0.8, -0.55], claw: [0, -0.55, -0.85], arm: [0.75, -0.3, 0.6], pole: [1, 0.3, 0] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.5, 0.35, -0.8], claw: [0.05, -0.9, -0.43], arm: [0.72, 0.05, 0.68], pole: [1, 0.25, 0.1], others: [[-0.54, 0.32, -0.78], [0.06, -0.91, -0.41]] },
    after: [
      { ms: 70, at: [-0.2, -0.14, 0.05], seen: [-0.2, -0.3, 0.1], along: [-0.8, -0.05, -0.55], claw: [0.15, -0.35, -0.9], arm: [0.75, -0.35, 0.6], pole: [0.95, -0.2, 0.1] },
      { ms: 145, at: [-0.285, -0.15, 0.05], seen: [-0.38, -0.46, 0.24], along: [-0.86, 0.1, -0.5], claw: [0.3, 0.72, -0.5], arm: [0.8, -0.35, 0.45], pole: [0.8, -0.55, 0] },
      { ms: 330, at: [-0.3, -0.16, 0.055], seen: [-0.42, -0.5, 0.3], along: [-0.87, 0.06, -0.5], claw: [0.25, 0.8, -0.4], arm: [0.8, -0.35, 0.45], pole: [0.75, -0.6, 0] },
    ],
    leaves: 145, home: [340, 700], bows: { out: [0, 0, 0], home: [0, -0.02, 0.02] }, opens: 1, sinks: 0.045, ring: { from: 50, to: 235, turns: 1 },
    left: [
      { ms: 90, at: [0.14, -0.12, 0.36], seen: [0.14, -0.16, 0.38], knuckles: [-0.2, 0.85, 0.4], palm: [-0.1, -0.3, 0.95], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 175, at: [0.05, -0.03, 0.52], seen: [0.08, -0.1, 0.56], knuckles: [-0.15, 0.9, 0.35], palm: [-0.1, -0.3, 0.95], elbow: [0.7, -0.7, -0.2], open: 1 },
      { ms: 295, at: [0.07, -0.03, 0.51], seen: [0.1, -0.12, 0.54], knuckles: [-0.15, 0.9, 0.35], palm: [-0.1, -0.3, 0.95], elbow: [0.7, -0.7, -0.2], open: 1 },
      { ms: 430, at: [0.29, 0.03, 0.37], seen: [0.36, -0.24, 0.2], knuckles: [-0.1, 0.85, 0.5], palm: [-0.2, -0.5, 0.8], elbow: [0.6, -0.8, -0.3], open: 1 },
      { ms: 640, at: [0.34, -0.16, 0.3], seen: [0.36, -0.3, 0.14], knuckles: [0, 0.7, 0.7], palm: [-0.2, -0.6, 0.7], elbow: [0.6, -0.8, -0.3], open: 1 },
    ],
    leftHome: [760, 1080],
  },
  // The arm shoots up through the middle from below, the fist upright, and stands there for as long as it can.
  flying: {
    before: [
      { ms: 67, at: [0.1, -0.23, -0.36], seen: [0.06, -0.24, -0.14], along: [-0.35, 0.55, -0.75], claw: [-0.4, 0.55, -0.75], arm: [0.45, -0.55, 0.7], pole: [0.6, -0.7, 0.2], others: [[-0.4, 0.23, -0.89], [-0.91, -0.24, 0.34]] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [0.28, 0.9, -0.32], claw: [-0.82, 0.36, -0.44], arm: [-0.04, -0.9, 0.44], pole: [0.6, -0.75, 0.1], others: [[-0.14, 0.94, -0.33], [-0.72, -0.32, -0.62]] },
    after: [
      { ms: 30, at: [-0.005, 0.03, -0.01], seen: [0, 0.1, 0.02], along: [0.3, 0.92, -0.24], claw: [-0.84, 0.38, -0.4], arm: [-0.03, -0.9, 0.43], pole: [0.6, -0.75, 0.1], others: [[-0.12, 0.97, -0.2], [-0.72, -0.2, -0.6]] },
      { ms: 205, at: [0.005, 0.01, 0.01], seen: [0, 0.12, 0.06], along: [0.26, 0.92, -0.28], claw: [-0.84, 0.34, -0.42], arm: [0, -0.9, 0.43], pole: [0.6, -0.75, 0.1], others: [[-0.22, 0.85, -0.47], [-0.71, -0.47, -0.52]] },
      { ms: 275, at: [0.03, -0.32, 0.06], seen: [0.06, -0.12, 0.2], along: [-0.3, 0.85, -0.4], claw: [-0.3, -0.2, -0.9], arm: [0.35, -0.82, 0.42], pole: [0.7, -0.7, 0.1], others: [[-0.34, 0.37, -0.86], [-0, -0.92, -0.4]] },
    ],
    leaves: 60, home: [260, 402], opens: 0.6, sinks: 0.03,
    left: [
      { ms: 70, at: [0.24, -0.3, 0.32], seen: [0.32, -0.1, 0.3], knuckles: [-0.3, 0.4, 0.85], palm: [-0.4, -0.85, 0.1], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 150, at: [0.34, -0.34, 0.28], seen: [0.5, 0, 0.1], knuckles: [0.3, 0.2, 0.9], palm: [-0.3, -0.9, 0.1], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 360, at: [0.3, -0.36, 0.3], seen: [0.48, -0.06, 0.12], knuckles: [0.2, 0.2, 0.9], palm: [-0.3, -0.9, 0.1], elbow: [0.7, -0.7, -0.3], open: 1 },
    ],
    leftHome: [400, 555],
  },
  // Both knees up, the left hand on him, and the claw comes down from over his brow.
  talon: {
    before: [
      { ms: 130, at: [0.09, 0.2, -0.37], seen: [0.16, 0.38, -0.1], along: [-0.15, 0.9, -0.4], claw: [-0.2, -0.4, -0.9], arm: [0.7, -0.6, 0.35], pole: [1, 0.3, -0.2] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.3, 0.42, -0.85], claw: [0, -0.9, -0.44], arm: [0.68, 0.02, 0.72], pole: [1, 0.35, 0.1], others: [[-0.62, 0.22, -0.75], [0, -0.9, -0.44]] },
    after: [
      { ms: 75, at: [-0.05, -0.26, 0.07], seen: [-0.06, -0.42, 0.12], along: [-0.5, -0.2, -0.85], claw: [0.05, -0.9, 0.2], arm: [0.68, -0.2, 0.7], pole: [0.95, -0.1, 0.1], others: [[-0.75, -0.3, -0.6], [-0.05, -0.92, 0.4]] },
      { ms: 190, at: [-0.06, -0.34, 0.1], seen: [-0.1, -0.6, 0.28], along: [-0.6, 0.1, -0.8], claw: [0.3, -0.6, -0.4], arm: [0.7, -0.4, 0.6], pole: [0.8, -0.5, 0.1], others: [[-0.75, -0.3, -0.6], [-0.05, -0.92, 0.4]] },
      { ms: 300, at: [0, -0.2, 0.08], seen: [-0.08, -0.5, 0.28], along: [-0.75, 0.3, -0.5], claw: [0.6, 0.6, -0.4], arm: [0.7, -0.5, 0.5], pole: [0.8, -0.5, 0.1], others: [[-0.75, -0.2, -0.6], [-0.05, -0.92, 0.4]] },
      { ms: 430, at: [0.01, -0.21, 0.08], seen: [-0.06, -0.46, 0.28], along: [-0.75, 0.3, -0.5], claw: [0.6, 0.6, -0.4], arm: [0.7, -0.5, 0.5], pole: [0.8, -0.5, 0.1], others: [[-0.75, -0.2, -0.6], [-0.05, -0.92, 0.4]] },
    ],
    leaves: 110, home: [440, 640], opens: 1, sinks: 0.06,
    left: [
      { ms: 90, at: [0.14, -0.1, 0.4], seen: [0.16, -0.06, 0.42], knuckles: [-0.2, 0.7, 0.65], palm: [-0.1, -0.5, 0.85], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 160, at: [0.1, -0.08, 0.48], seen: [0.12, -0.06, 0.52], knuckles: [-0.2, 0.75, 0.6], palm: [-0.1, -0.5, 0.85], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 275, at: [0.34, -0.32, 0.26], seen: [0.42, -0.2, 0.12], knuckles: [-0.1, 0.4, 0.9], palm: [-0.4, -0.85, 0.2], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 470, at: [0.3, -0.34, 0.28], seen: [0.4, -0.2, 0.14], knuckles: [-0.2, 0.4, 0.9], palm: [-0.4, -0.85, 0.2], elbow: [0.7, -0.7, -0.3], open: 1 },
      { ms: 560, at: [0.09, -0.145, 0.38], seen: [0.2, -0.3, 0.3], knuckles: [-0.6, 0.35, 0.7], palm: [-0.1, -0.9, 0.1], elbow: [0.85, -0.4, -0.3], open: 1 },
      { ms: 700, at: [0.1, -0.15, 0.38], seen: [0.2, -0.3, 0.3], knuckles: [-0.6, 0.35, 0.7], palm: [-0.1, -0.9, 0.1], elbow: [0.85, -0.4, -0.3], open: 1 },
    ],
    leftHome: [710, 920],
  },
};

/** The fist opens and shuts for a turn of the ring in this time (ms). */
const OPENS_MS = 26;
/** Its fingers are open or shut after this time (ms), long before it is where the blow wants it. */
const FINGERS_MS = 26;
/** How far his left shoulder comes along. */
const LEFT_LEADS = 1;
/** It is on its way after this share of the time to its first place, on the ground and in the air. */
const LEFT_COMES = { ground: 0.9, air: 0.75 };
/** From further away than this to its first place it is on its way for as much longer, up to so many times: out of a crouch (metres). Not in the air. */
const FROM_FAR = { from: 0.34, most: 1.4 };
/** With the next one asked for it goes only about half the way home: from this share of the time for that it lingers (soon so much slower, ms), unless it is well past there. */
const STAYS = { from: 0.42, until: 0.62, softMs: 30, slower: 0.72 };
/** The others see it come up from the ground in a slide: so many times as long until it is on its way (its first place is 1). */
const LEFT_GROUND = 2.2;
/** Which place of the claw meets him, on the knife. */
const MEETS: Place = [0, -0.0688, 0.1115];
/** He sees it stop this far ahead of his eye, and the others at the air here from it, this much of the way to his aim (metres). */
const OWN_REACH = 0.55;
/** ... and only so much of the way to a place left of the middle or above it: further, his elbow comes into the picture. */
const OWN_OFF = 0.3;
/** To the right so far at once (metres) and from there by that share: the blade crosses him anyway, and the hand stays in the picture. */
const OWN_RIGHT = 0.06;
const SEEN_AIR: Record<MeleeBlow, Place> = {
  slash: [-0.02, -0.12, -0.76], back: [0.02, -0.14, -0.76], stab: [0, -0.12, -0.76], hook: [0, -0.16, -0.78], flying: [0, -0.18, -0.82], talon: [0, -0.22, -0.8],
};
const TO_THE_LINE = 0.2;
/** They see no arm longer than this from his eye to the claw (metres). */
const SEEN_REACH = 0.88;
/** As the others see it his hand stays this far before his shoulder where it passes it, or the elbow flips: who runs or jumps into a hit pulls it back that far (metres). */
const PASSES = { before: 0.26, wide: 0.17 };
/** The place it goes to is followed over about this time (seconds), and at most this fast, once it struck faster (m/s). */
const AIM = { seconds: 0.012, pace: 7, struck: 18 };
/** Who comes down past what he struck does not leave his hand up there: no higher over the middle of his view, or than where he struck it (metres). */
const OVER_HIM = { own: 0.06, seen: 0.1 };
/** Found late, it was already past: what is left of that is gone in about this time (ms). */
const LATE_MS = 22;
/** In what it struck: how fast it is in (ms), and how it shakes there and is thrown back by a wall (metres, ms). */
const IN_MS = 10;
const SHAKE = { body: 0.006, wall: 0.01, heavy: 1.7, ms: 28, everyMs: 41, turns: 8 };
const WALL = { back: 0.03, ms: 18 };
/** The boards are on their way open from and until (ms before and after the hit), and clap shut this far on the way home. */
const BOARDS = { opensMs: 70, claps: 0.3 };
/** No two are the same: the slope of the way (radians), and where it is drawn back to (metres). */
const VARIES = { slope: 6 * DEG, wind: 0.015 };
/** Two heavy ones in a row even less: by turns flatter from further out, and steeper from further in (radians, metres). */
const HEAVY_TURNS = [{ slope: 11 * DEG, wind: [0.025, -0.015] }, { slope: -9 * DEG, wind: [-0.05, 0.012] }] as const;

// ── The ways ──

/** at 3, along 3, claw 3, arm 3 */
const NUMBERS = 12;
type Looks = { readonly at: THREE.Vector3; readonly along: THREE.Vector3; readonly claw: THREE.Vector3; readonly arm: THREE.Vector3; hit: number };

/** Soft through all its places, still at the first and at the last. */
class Way {
  private readonly times: readonly number[];
  private readonly values: Float64Array;
  private readonly slopes: Float64Array;

  constructor(keys: readonly (Key & { at: Place })[], side: "at" | "seen", private readonly hitFrom: number) {
    this.times = keys.map(({ ms }) => ms);
    this.values = Float64Array.from(keys.flatMap((key) => {
      const [along, claw] = (side === "seen" && key.others) || [key.along, key.claw];
      _a.fromArray(along).normalize();
      _b.fromArray(claw);
      _b.addScaledVector(_a, -_a.dot(_b)).normalize();
      _c.fromArray(side === "at" ? key.arm : key.pole).normalize();
      return [...key[side], ..._a.toArray(), ..._b.toArray(), ..._c.toArray()];
    }));
    const { times, values } = this;
    this.slopes = new Float64Array(values.length);
    for (let i = 1; i < times.length - 1; i += 1) {
      for (let n = 3; n < NUMBERS; n += 1) this.slopes[i * NUMBERS + n] = this.slope(i, n, 0, 0);
    }
  }

  /** `from` and `target`: what is added to a place before the hit, and to one from there on. */
  private place(i: number, n: number, from: number, target: number): number {
    return this.values[i * NUMBERS + n] + (i < this.hitFrom ? from : target);
  }

  /** Where it turns back it stands for a moment, and it never overshoots a place. */
  private slope(i: number, n: number, from: number, target: number): number {
    const { times } = this;
    if (i === 0 || i === times.length - 1) return 0;
    const here = this.place(i, n, from, target);
    const came = (here - this.place(i - 1, n, from, target)) / (times[i] - times[i - 1]);
    const goes = (this.place(i + 1, n, from, target) - here) / (times[i + 1] - times[i]);
    return came * goes <= 0 ? 0 : (2 * came * goes) / (came + goes);
  }

  /** Up to the hit the places are told from `from`, and from there on from `target`. */
  read(ms: number, from: THREE.Vector3, target: THREE.Vector3, out: Looks): void {
    const { times, values, slopes, hitFrom } = this;
    let i = 0;
    while (i < times.length - 2 && ms > times[i + 1]) i += 1;
    const span = times[i + 1] - times[i];
    const t = clamp((ms - times[i]) / span, 0, 1);
    const far = t * t * (3 - 2 * t);
    const leaves = t * (1 - t) * (1 - t) * span;
    const comes = t * t * (t - 1) * span;
    const [a, b] = [i * NUMBERS, (i + 1) * NUMBERS];
    for (let n = 0; n < 3; n += 1) {
      const [f, to] = [from.getComponent(n), target.getComponent(n)];
      _numbers[n] = this.place(i, n, f, to) * (1 - far) + this.place(i + 1, n, f, to) * far + this.slope(i, n, f, to) * leaves + this.slope(i + 1, n, f, to) * comes;
    }
    for (let n = 3; n < NUMBERS; n += 1) {
      _numbers[n] = values[a + n] * (1 - far) + values[b + n] * far + slopes[a + n] * leaves + slopes[b + n] * comes;
    }
    out.hit = i + 1 < hitFrom ? 0 : i >= hitFrom ? 1 : far;
    out.at.fromArray(_numbers, 0);
    out.along.fromArray(_numbers, 3);
    out.claw.fromArray(_numbers, 6);
    out.arm.fromArray(_numbers, 9);
  }
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _numbers = new Float64Array(16);

type Ways = { before: Way; struck: Way };
const createLooks = (): Looks => ({ at: new THREE.Vector3(), along: new THREE.Vector3(), claw: new THREE.Vector3(), arm: new THREE.Vector3(), hit: 0 });

const makeWays = (blow: MeleeBlow, side: "at" | "seen"): Ways => {
  const { before, hit, after } = CLAW_BLOWS[blow];
  const { land } = MADE_FOR[blow];
  const all = [...before, { ...hit, ms: land }, ...after.map((key) => ({ ...key, ms: land + key.ms }))];
  return {
    before: new Way(all, side, before.length),
    struck: new Way([{ ...hit, ms: 0 }, ...after], side, 0),
  };
};
const WAYS = Object.fromEntries(Object.keys(CLAW_BLOWS).map((blow) => [blow, { at: makeWays(blow as MeleeBlow, "at"), seen: makeWays(blow as MeleeBlow, "seen") }])) as
  Record<MeleeBlow, Record<"at" | "seen", Ways>>;

/** at 3, seen 3, knuckles 3, palm 3, elbow 3, open */
const LEFT_NUMBERS = 16;
/** The way of the left hand: soft through all its places, still at the first and at the last. */
class LeftWay {
  private readonly values: Float64Array;
  private readonly slopes: Float64Array;

  constructor(private readonly keys: readonly LeftKey[]) {
    const values = this.values = Float64Array.from(keys.flatMap(({ at, seen, knuckles, palm, elbow, open }) => [...at, ...seen, ...knuckles, ...palm, ...elbow, open]));
    const slopes = this.slopes = new Float64Array(values.length);
    for (let i = 1; i < keys.length - 1; i += 1) {
      for (let n = 0; n < LEFT_NUMBERS; n += 1) {
        const at = i * LEFT_NUMBERS + n;
        const came = (values[at] - values[at - LEFT_NUMBERS]) / (keys[i].ms - keys[i - 1].ms);
        const goes = (values[at + LEFT_NUMBERS] - values[at]) / (keys[i + 1].ms - keys[i].ms);
        slopes[at] = came * goes <= 0 ? 0 : (2 * came * goes) / (came + goes);
      }
    }
  }

  /** Lays it over the hand as it is carried, by `share`, and its fingers by `fingers`. */
  lay(ms: number, own: number, share: number, fingers: number, out: OpenHand): void {
    const { keys, values, slopes } = this;
    let i = 0;
    while (i < keys.length - 2 && ms > keys[i + 1].ms) i += 1;
    const span = keys[i + 1].ms - keys[i].ms;
    const t = clamp((ms - keys[i].ms) / span, 0, 1);
    const far = t * t * (3 - 2 * t);
    const [a, b] = [i * LEFT_NUMBERS, (i + 1) * LEFT_NUMBERS];
    for (let n = 0; n < LEFT_NUMBERS; n += 1) {
      _numbers[n] = values[a + n] * (1 - far) + values[b + n] * far + slopes[a + n] * t * (1 - t) * (1 - t) * span + slopes[b + n] * t * t * (t - 1) * span;
    }
    // (At the weight 0 nothing of the carried hand is told, and it may be on its way there.)
    const over = lerp(1, share, clamp(out.weight / 0.5, 0, 1));
    out.at.lerp(_v.fromArray(_numbers, 3).lerp(_a.fromArray(_numbers, 0), own), over);
    out.knuckles.normalize().lerp(_v.fromArray(_numbers, 6).normalize(), over);
    out.palm.normalize().lerp(_v.fromArray(_numbers, 9).normalize(), over);
    out.elbow.normalize().lerp(_v.fromArray(_numbers, 12).normalize(), over);
    out.shut = lerp(out.shut, 1 - _numbers[15], fingers);
    out.spread = lerp(out.spread, _numbers[15], fingers);
    out.lead = lerp(out.lead, LEFT_LEADS, share);
    out.weight = lerp(out.weight, 1, share);
  }
}
const LEFT_WAYS = Object.fromEntries(Object.entries(CLAW_BLOWS).map(([blow, { left }]) => [blow, new LeftWay(left)])) as Record<MeleeBlow, LeftWay>;

const AHEAD = new THREE.Vector3(0, 0, -1);
const ORIGIN = new THREE.Vector3();
const _target = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _v = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _slope = new THREE.Quaternion();
const _home = createSpot();
const _knife = createSpot();
const LOOKS = ["along", "claw", "arm"] as const;
const _looks = createLooks();
const _late = createLooks();

/** One way through a strike: the hand, and where its elbow is. */
class Drawn {
  readonly at = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly arm = new THREE.Vector3();

  /** `ms` of the way up to the hit and past it at the air; `since` the stop, or less than 0 while it struck nothing; `late`: how much of having been past is left. */
  work(blow: MeleeBlow, side: "at" | "seen", grip: HandGrip, serial: number, from: THREE.Vector3, target: THREE.Vector3, ms: number, since: number, lateMs: number, late: number): void {
    const { at, turn, arm } = this;
    const ways = WAYS[blow][side];
    // Where the grip is when the claw is there.
    ways.before.read(MADE_FOR[blow].land, ORIGIN, ORIGIN, _looks);
    handOf(_looks, turn);
    _v.fromArray(MEETS).applyQuaternion(_q.copy(turn).multiply(_slope.copy(grip.turn).invert())).negate();
    _grip.addVectors(target, _v);
    if (since < 0) ways.before.read(ms, from, _grip, _looks);
    else {
      ways.struck.read(since, from, _grip, _looks);
      if (late > 0.002) {
        ways.before.read(lateMs, from, _grip, _late);
        _looks.at.addScaledVector(_late.at.sub(_grip), late);
        for (const key of LOOKS) _looks[key].lerp(_late[key], late);
      }
    }
    const turns = blow === "hook" ? HEAVY_TURNS[serial % 2] : null;
    _slope.setFromAxisAngle(AHEAD, (variation(serial, 1) * VARIES.slope * (turns ? 0.5 : 1) + (turns?.slope ?? 0)) * _looks.hit);
    handOf(_looks, turn);
    turn.premultiply(_slope);
    const before = 1 - _looks.hit;
    // (Its slope is round the place that is struck.)
    at.copy(_looks.at).sub(target).applyQuaternion(_slope).add(target);
    at.x += (variation(serial, 2) * VARIES.wind + (turns?.wind[0] ?? 0)) * before;
    at.y += (variation(serial, 3) * VARIES.wind + (turns?.wind[1] ?? 0)) * before;
    // To the wrist.
    at.add(_v.copy(grip.wrist).applyQuaternion(_q.copy(turn).multiply(_slope.copy(grip.turn).invert())));
    if (side === "seen" && since >= 0) {
      const off = Math.hypot(at.x - from.x, at.y - from.y) / PASSES.wide;
      at.z = Math.min(at.z, from.z - PASSES.before * Math.exp(-off * off / 2));
    }
    arm.copy(_looks.arm).normalize();
  }
}
/** The palm looks where the knuckles and the claw leave it: palm x knuckles = claw. */
const handOf = ({ along, claw }: Looks, out: THREE.Quaternion) => turnHand(along, _palm.crossVectors(along, claw), out);

export class ClawStrikes {
  private readonly own = new Drawn();
  private readonly seen = new Drawn();
  /** Where it goes, in the frame of his aim, followed softly; as he sees it, and as the others do. */
  private readonly aim = new THREE.Vector3();
  private readonly aimSeen = new THREE.Vector3();
  /** How high both may still go. */
  private readonly highest = { own: 0, seen: 0 };
  private serial = -1;
  /** On its way when it struck somebody (ms of its way); and whether the boards are shut again. */
  private landedMs = -1;
  private clapped = false;
  /** Where hand and left hand were as it began. */
  private readonly start = createSpot();
  private readonly leftStart = createOpenHand();
  /** It is on its way from there until then (ms of its way). */
  private leaves = 1;
  /** So long the hand has stayed out for the next one (ms of its way), and how far it stands by now (0-1). */
  private stayedMs = 0;
  private stays = 0;
  private waitsOut = false;
  private readonly round = new HandTurn();

  /** Another run. */
  reset(): void {
    this.serial = -1;
  }

  /** Once per frame while a strike is on. `out` comes as the knife is carried in this very frame. */
  pose(view: MeleeView, row: Readonly<MeleeRow>, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { holds, own, dt, last } = frame;
    const { blow, serial } = view;
    const claw = CLAW_BLOWS[blow];
    const made = MADE_FOR[blow];
    const fresh = this.serial !== serial;
    const inAir = view.kind === "flying";
    handOnKnife(holds.reverse, out.at, out.turn, _home.at, _home.turn);
    if (fresh) {
      this.landedMs = -1;
      this.clapped = false;
      this.stayedMs = this.stays = 0;
      this.waitsOut = false;
      this.start.at.copy(last ? last.wrist : _home.at);
      this.start.turn.copy(last ? last.quat : _home.turn);
      copyLeft(last ? last.left : out.left, this.leftStart);
      const [first] = claw.before;
      const far = own > 0.5 ? _v.fromArray(first.at).distanceTo(this.start.at) : _v.fromArray(first.seen).add(frame.shoulder).distanceTo(this.start.at);
      this.leaves = claw.leaves * (inAir ? 1 : clamp(far / FROM_FAR.from, 1, FROM_FAR.most));
    }
    this.serial = serial;
    const struck = view.landed ? view.strike.kind : "none";

    // As he sees it the claw is always as far away, whatever it meets. (Drawn larger, the place is further from the middle.)
    _target.copy(frame.aim).multiplyScalar(OWN_REACH / Math.max(0.1, frame.aim.length()));
    const drawn = lerp(1, Math.max(viewModelScale.value, 1e-3), own);
    if (_target.x < 0) _target.x *= OWN_OFF;
    else if (_target.x > OWN_RIGHT) _target.x = OWN_RIGHT + (_target.x - OWN_RIGHT) * OWN_OFF;
    if (_target.y > 0) _target.y *= OWN_OFF;
    const lands = struck !== "none" && this.landedMs < 0;
    if (lands) this.highest.own = Math.max(_target.y, OVER_HIM.own);
    if (struck !== "none") _target.y = Math.min(_target.y, this.highest.own);
    _target.x /= drawn;
    _target.y /= drawn;
    follow(this.aim, _target, fresh, struck !== "none", dt);
    _target.copy(frame.aim);
    if (frame.meets !== "none") _target.clampLength(0, SEEN_REACH);
    else _target.multiplyScalar(0.8 / Math.max(0.1, _target.length())).lerp(_v.fromArray(SEEN_AIR[blow]), 1 - TO_THE_LINE);
    if (lands) this.highest.seen = Math.max(_target.y, OVER_HIM.seen);
    if (struck !== "none") _target.y = Math.min(_target.y, this.highest.seen);
    follow(this.aimSeen, _target, fresh, struck !== "none", dt);

    // On the clock of the table. Up to where it may wait both go by the same share of the way.
    const whole = Math.max(row.wholeMs, row.landMs + 1);
    const now = view.phase * whole;
    const pace = (made.whole - made.land) / (whole - row.landMs);
    const ms = now <= row.landMs ? (now / row.landMs) * made.land : made.land + (now - row.landMs) * pace;
    if (struck !== "none" && this.landedMs < 0) this.landedMs = Math.max(ms, made.land);
    const hit = struck !== "none";
    const since = hit ? ms - this.landedMs : -1;
    const stop = hit ? KNIFE_LOOK[blow].stopMs : 0;
    // As much faster out of it, so that it is home at the same moment.
    const left = made.whole - this.landedMs;
    const torn = Math.max(0, since - stop) * (hit ? left / Math.max(1, left - stop) : 1);
    const [from, to] = claw.home;
    let past = (hit ? this.landedMs - made.land + torn : ms - made.land) - this.stayedMs;
    // The next one is asked for: the hand need not go all the way home first, unless it is nearly there.
    const lingers = lerp(from, to, STAYS.from);
    this.waitsOut = view.follows && past > lingers && (this.waitsOut || past < lerp(from, to, STAYS.until));
    this.stays += ((this.waitsOut ? 1 : 0) - this.stays) * (1 - Math.exp((-dt * 1000) / STAYS.softMs));
    const stayed = past > lingers ? Math.min(this.stays * STAYS.slower * dt * 1000 * pace, past - lingers) : 0;
    this.stayedMs += stayed;
    past -= stayed;
    const home = smoothstep((past - from) / (to - from));
    const leaves = smoothstep(ms / this.leaves);
    const share = smoothstep(view.share);
    const there = leaves * (1 - home) * share;
    // It sets off from where the hand was; cut short on the way it still goes home.
    if (ms < this.leaves) {
      _home.at.lerp(this.start.at, share);
      _home.turn.slerp(this.start.turn, share);
    }

    const late = hit && this.landedMs > made.land ? Math.exp(-since / LATE_MS) : 0;
    if (own > 0) this.own.work(blow, "at", holds.reverse, serial, ORIGIN, this.aim, ms, hit ? torn : -1, this.landedMs, late);
    if (own < 1) this.seen.work(blow, "seen", holds.reverse, serial, frame.shoulder, this.aimSeen, ms, hit ? torn : -1, this.landedMs, late);
    const first = own > 0 ? this.own : this.seen;
    out.wrist.copy(first.at);
    out.palm.copy(first.turn);
    // (Crossed before him it is carried with a whole arm, too: from there to there, or the hand does not reach on the way.)
    out.fore.normalize().lerp(this.own.arm, lerp(1, there, out.arm));
    out.elbow.normalize().lerp(this.seen.arm, lerp(1, there, out.elbowShare));
    if (own > 0 && own < 1) {
      out.wrist.lerp(this.seen.at, 1 - own);
      out.palm.slerp(this.seen.turn, 1 - own);
    }
    if (hit) this.feel(view, claw, since, 1 - home, out);
    out.wrist.lerpVectors(_home.at, out.wrist, there);
    if (claw.bows) {
      out.wrist.addScaledVector(_v.fromArray(claw.bows.out), Math.sin(Math.PI * leaves) * share);
      out.wrist.addScaledVector(_v.fromArray(claw.bows.home), Math.sin(Math.PI * home) * share);
    }
    // Out and home it keeps the way round it set off on: in a run its place swings, and half a turn away the other one would be shorter.
    if (fresh || there > 1 - 1e-6) this.round.begin();
    this.round.turn(_home.turn, out.palm, there);
    out.palm.copy(_home.turn);

    // Once round the finger: the grip is in the palm again before it goes on.
    let spin = 0;
    let closed = 1;
    const gone = made.land + past;
    const { ring } = claw;
    if (ring && gone > ring.from && gone < ring.to) {
      const t = (gone - ring.from) / (ring.to - ring.from);
      spin = Math.PI * 2 * ring.turns * smoothstep(t);
      closed = 1 - smoothstep((gone - ring.from) / OPENS_MS) * (1 - smoothstep((t - 0.8) / 0.2));
    }
    onFinger(holds as Record<MeleeHold, HandGrip>, closed, spin, _knife);
    out.at.copy(_knife.at).applyQuaternion(out.palm).add(out.wrist);
    out.turn.copy(out.palm).multiply(_knife.turn);
    out.free = true;
    out.hold = "axleReverse";
    out.toHold = "reverse";
    out.toShare = smoothstep(closed);

    // The boards spread as it comes, and clap shut on the way home.
    const claps = home > BOARDS.claps;
    out.opens = claps ? 0 : claw.opens * smoothstep((ms - made.land + BOARDS.opensMs) / BOARDS.opensMs) * view.share;
    if (blow === "hook") out.opens = claps ? 0 : smoothstep(ms / 60) * view.share;
    if (claps && !this.clapped && view.share === 1) {
      out.claps = true;
      out.sounds.push(claw.opens === 1 ? CLAPS.heavy : CLAPS.light);
    }
    this.clapped = claps;
    out.arm = lerp(out.arm, 1, smoothstep(there));
    out.elbowShare = lerp(out.elbowShare, 1, smoothstep(there));
    out.shoulder = lerp(out.shoulder, 1, there);
    const [goesFrom, goesTo] = claw.leftHome;
    const leftOut = (1 - smoothstep((gone - goesFrom) / (goesTo - goesFrom))) * share;
    const leftComes = smoothstep(gone / (claw.left[0].ms * lerp(inAir ? LEFT_COMES.air : LEFT_COMES.ground, LEFT_GROUND, frame.stance.share.slide * (1 - own))));
    if (leftComes < 1 && share === 1) copyLeft(this.leftStart, out.left);
    LEFT_WAYS[blow].lay(gone, own, leftComes * leftOut, smoothstep(gone / FINGERS_MS) * leftOut, out.left);
  }

  /** What it struck: it goes in along its way, or is thrown back, and trembles. */
  private feel(view: MeleeView, { sinks }: ClawBlow, since: number, left: number, out: KnifePose): void {
    const { kind } = view.strike;
    // Where the knuckles and the claw look: it hooks in.
    _v.set(0, 0.6, -0.8).applyQuaternion(out.palm);
    if (kind === "wall") out.wrist.z += WALL.back * (1 - Math.exp(-since / WALL.ms)) * left;
    else out.wrist.addScaledVector(_v, sinks * (1 - Math.exp(-since / IN_MS)) * Math.exp(-since / 130) * left);
    const size = (kind === "wall" ? SHAKE.wall : SHAKE.body) * (view.weight === "light" ? 1 : SHAKE.heavy);
    const shake = size * Math.exp(-since / SHAKE.ms) * Math.sin((since / SHAKE.everyMs) * Math.PI * 2);
    out.wrist.x += shake * 0.6;
    out.wrist.y += shake;
    out.palm.premultiply(_q.setFromAxisAngle(AHEAD, shake * SHAKE.turns));
  }
}

const LEFT_NUMBERS_OF = ["weight", "shut", "lead", "spread", "grips"] as const;
function copyLeft(from: Readonly<OpenHand>, to: OpenHand): void {
  to.at.copy(from.at);
  to.knuckles.copy(from.knuckles);
  to.palm.copy(from.palm);
  to.elbow.copy(from.elbow);
  for (const key of LEFT_NUMBERS_OF) to[key] = from[key];
}

const CLAPS = { light: { sound: "clap", level: 0.3 }, heavy: { sound: "clap", level: 0.7 } } as const;

/** In about this time (ms) the view goes along with a heavy one that is torn out, and comes back. */
const TEAR_MS = 60;

/** 0-1: how far the view is torn along now, to the left and down. Only by a heavy one that struck something. */
export function viewTear(view: MeleeView, row: Readonly<MeleeRow>): number {
  if (!view.active || view.item === "fists" || view.weight !== "heavy" || !view.landed || view.strike.kind === "none") return 0;
  // (From the rules' own landing on: a hand that found him late is torn out as much earlier.)
  const at = (view.phase * Math.max(row.wholeMs, row.landMs) - row.landMs - KNIFE_LOOK[view.blow].stopMs) / TEAR_MS;
  return at <= 0 ? 0 : at * at * Math.exp(2 - 2 * at) * view.share;
}

/** Somebody he ran into late may be somewhere else than the air it was going to. */
function follow(aim: THREE.Vector3, to: THREE.Vector3, fresh: boolean, struck: boolean, dt: number): void {
  if (fresh) aim.copy(to);
  else if (struck) aim.add(_aim.subVectors(to, aim).clampLength(0, AIM.struck * dt));
  else aim.add(_aim.subVectors(to, aim).multiplyScalar(1 - Math.exp(-dt / AIM.seconds)).clampLength(0, AIM.pace * dt));
}
