import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { KNIFE_LOOK } from "../../anim/knife";
import { variation } from "../../anim/punch";
import type { MeleeView } from "../../melee/melee";
import { type MeleeBlow, type MeleeRow, WAITS_AT } from "../../melee/melee-data";
import type { HandGrip } from "../../weapons/grips";
import type { MeleeHold, Place } from "../../weapons/melee-looks";
import { createSpot, turnHand } from "./knife-moves";
import type { KnifeFrame, KnifePose } from "./knife-pose";
import { handOnKnife } from "./melee-model";
import { onFinger } from "./trick-show";
import { viewModelScale } from "./view-model";

/**
 * The strikes of the knife, a claw in the reverse hold. It comes out at the little finger and its edge looks where the
 * knuckles look, so a strike goes that way: raked across (`slash`), back again with the point ahead (`back`), ripped up from
 * below (`stab`); the heavy one turns once in its ring at his ear, comes down like a hook, stands in what it struck and is
 * torn out (`hook`). In the air the rake with the whole body (`flying`), and the claw from above (`talon`).
 *
 * Each one is a way through a few places of the hand, told by where the grip is, where knuckles and claw look and from
 * where the forearm comes, so what a wrist cannot do is seen in the table. It is at the hit at the rules' own time, stands
 * where the rules let it wait, and goes on without a stop where it met nobody. The next one takes over place and speed
 * (`KnifeFlow`).
 *
 * Before his own eyes it is as large as when it is carried, whatever the field of view, and the arm is laid so that its
 * elbow is out of the picture: `KnifePose.fore`.
 */
const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

type Key = {
  /** Up to the hit: from the press, in the rules' times these were made for (ms). After it: from the hit or from the stop in it. */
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
type ClawBlow = {
  /** The press to the hit; and on from there, at the air and in what it struck. */
  before: readonly Key[];
  hit: Omit<Key, "ms">;
  missed: readonly Key[];
  struck: readonly Key[];
  /** It leaves its place in the stance until then, and is on its way home from and to (ms after the hit: `struck` later by its stop). */
  leaves: number;
  home: { missed: readonly [from: number, to: number]; struck: readonly [from: number, to: number] };
  /** 0-1: how far the boards spread for it. */
  opens: number;
  /** It goes this far into a body (metres). */
  sinks: number;
};

/** The times the keys were made for: from the press to the hit, and to the end. */
const MADE_FOR: Record<MeleeBlow, { land: number; whole: number }> = {
  slash: { land: 110, whole: 390 }, back: { land: 110, whole: 390 }, stab: { land: 110, whole: 390 },
  hook: { land: 320, whole: 850 }, flying: { land: 150, whole: 580 }, talon: { land: 260, whole: 1000 },
};

export const CLAW_BLOWS: Record<MeleeBlow, ClawBlow> = {
  // From beside his ear across to the lower left, the elbow high.
  slash: {
    before: [
      { ms: 42, at: [0.24, 0.06, -0.36], seen: [0.2, 0.12, -0.17], along: [-0.4, 0.45, -0.78], claw: [-0.1, -0.88, -0.42], arm: [0.7, -0.35, 0.6], pole: [0.95, 0.1, 0.3] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.85, 0, -0.5], claw: [0.12, -0.9, -0.36], arm: [0.74, -0.14, 0.66], pole: [0.95, 0.12, 0.2] },
    missed: [
      { ms: 45, at: [-0.2, -0.1, 0.18], seen: [-0.26, -0.13, 0.1], along: [-0.9, 0, -0.42], claw: [0.05, -0.93, -0.3], arm: [0.5, -0.5, 0.72], pole: [0.85, -0.4, 0.1] },
      { ms: 130, at: [-0.28, -0.14, 0.15], seen: [-0.4, -0.24, 0.24], along: [-0.86, 0.05, -0.45], claw: [-0.05, -0.95, -0.25], arm: [0.58, -0.48, 0.66], pole: [0.75, -0.6, 0] },
    ],
    struck: [
      { ms: 42, at: [-0.14, -0.07, 0.14], seen: [-0.18, -0.1, 0.08], along: [-0.9, -0.02, -0.42], claw: [0.08, -0.93, -0.33], arm: [0.58, -0.38, 0.72], pole: [0.9, -0.3, 0.1] },
      { ms: 115, at: [-0.22, -0.13, 0.14], seen: [-0.3, -0.18, 0.18], along: [-0.86, 0.04, -0.45], claw: [0, -0.95, -0.28], arm: [0.58, -0.48, 0.66], pole: [0.75, -0.6, 0] },
    ],
    leaves: 42, home: { missed: [105, 420], struck: [90, 400] }, opens: 0.4, sinks: 0.02,
  },
  // Back out from the left with the point ahead.
  back: {
    before: [
      { ms: 42, at: [-0.2, -0.03, -0.38], seen: [-0.32, -0.05, -0.22], along: [-0.5, 0.62, -0.6], claw: [0.8, -0.1, -0.55], arm: [0.4, -0.75, 0.5], pole: [0.7, -0.7, -0.1] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.28, 0.64, -0.71], claw: [0.94, -0.08, -0.3], arm: [0.36, -0.68, 0.62], pole: [0.8, -0.55, 0.1] },
    missed: [
      { ms: 45, at: [0.24, 0.02, 0.03], seen: [0.26, 0, 0.08], along: [-0.1, 0.6, -0.79], claw: [0.98, -0.05, -0.1], arm: [0.45, -0.68, 0.6], pole: [0.9, -0.4, 0.2] },
      { ms: 130, at: [0.3, 0.04, 0.08], seen: [0.42, 0.02, 0.18], along: [0.05, 0.6, -0.79], claw: [0.98, -0.1, 0.1], arm: [0.4, -0.7, 0.65], pole: [0.9, -0.4, 0.3] },
    ],
    struck: [
      { ms: 42, at: [0.15, 0.01, 0.05], seen: [0.17, 0, 0.07], along: [-0.18, 0.62, -0.76], claw: [0.97, -0.06, -0.2], arm: [0.45, -0.68, 0.6], pole: [0.9, -0.4, 0.2] },
      { ms: 115, at: [0.23, 0.02, 0.08], seen: [0.32, 0.01, 0.15], along: [0, 0.6, -0.8], claw: [0.98, -0.08, 0], arm: [0.4, -0.7, 0.65], pole: [0.9, -0.4, 0.3] },
    ],
    leaves: 42, home: { missed: [105, 400], struck: [90, 390] }, opens: 0.4, sinks: 0.02,
  },
  // Ripped up from below, the back of the hand ahead.
  stab: {
    before: [
      { ms: 42, at: [0.16, -0.16, -0.36], seen: [0.08, -0.34, -0.06], along: [-0.15, 0.55, -0.82], claw: [-0.75, -0.5, -0.3], arm: [0.35, -0.7, 0.6], pole: [0.6, -0.5, 0.6], others: [[-0.2, -0.3, -0.93], [-0.85, -0.45, 0.3]] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.12, 0.82, -0.55], claw: [-0.72, -0.4, -0.55], arm: [0.3, -0.85, 0.45], pole: [0.7, -0.7, 0.1] },
    missed: [
      { ms: 45, at: [-0.015, 0.14, 0.03], seen: [-0.02, 0.2, 0.06], along: [-0.2, 0.94, -0.25], claw: [-0.85, -0.25, -0.45], arm: [0.35, -0.88, 0.3], pole: [0.75, -0.65, 0], others: [[-0.15, 0.75, -0.65], [-0.85, -0.3, -0.42]] },
      { ms: 130, at: [0.01, 0.2, 0.08], seen: [0, 0.3, 0.14], along: [-0.22, 0.97, 0.02], claw: [-0.9, -0.2, -0.35], arm: [0.45, -0.85, 0.25], pole: [0.8, -0.6, 0], others: [[-0.15, 0.7, -0.7], [-0.88, -0.25, -0.4]] },
    ],
    struck: [
      { ms: 45, at: [0, 0.09, 0.04], seen: [0, 0.13, 0.06], along: [-0.18, 0.92, -0.32], claw: [-0.82, -0.28, -0.48], arm: [0.35, -0.88, 0.32], pole: [0.75, -0.65, 0], others: [[-0.15, 0.75, -0.65], [-0.85, -0.3, -0.42]] },
      { ms: 120, at: [0.02, 0.15, 0.1], seen: [0.02, 0.22, 0.14], along: [-0.2, 0.97, -0.08], claw: [-0.88, -0.2, -0.4], arm: [0.45, -0.85, 0.25], pole: [0.8, -0.6, 0], others: [[-0.15, 0.7, -0.7], [-0.88, -0.25, -0.4]] },
    ],
    leaves: 42, home: { missed: [110, 410], struck: [95, 390] }, opens: 0.4, sinks: 0.03,
  },
  // One turn of the ring at his ear, down from above into him, a stop, and torn out to the lower left.
  hook: {
    before: [
      { ms: 105, at: [0.13, 0.02, -0.4], seen: [0.22, 0.17, -0.12], along: [-0.2, 0.86, -0.45], claw: [-0.75, -0.4, -0.3], arm: [0.5, -0.8, 0.3], pole: [1, -0.1, 0.1] },
      { ms: 160, at: [0.14, 0.055, -0.4], seen: [0.24, 0.24, -0.08], along: [-0.18, 0.85, -0.5], claw: [-0.35, -0.6, -0.75], arm: [0.6, -0.65, 0.45], pole: [1, 0.1, 0] },
      { ms: 240, at: [0.145, 0.125, -0.41], seen: [0.17, 0.27, -0.22], along: [-0.35, 0.7, -0.62], claw: [0, -0.7, -0.75], arm: [0.7, -0.2, 0.65], pole: [1, 0.3, 0] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.55, 0.3, -0.78], claw: [0.02, -0.88, -0.46], arm: [0.68, 0, 0.72], pole: [1, 0.25, 0.1] },
    missed: [
      { ms: 70, at: [-0.16, -0.15, 0.05], seen: [-0.2, -0.34, 0.12], along: [-0.75, -0.25, -0.6], claw: [0, -0.92, 0.35], arm: [0.7, -0.45, 0.55], pole: [0.95, -0.2, 0.1] },
      { ms: 200, at: [-0.24, -0.21, 0.09], seen: [-0.34, -0.5, 0.26], along: [-0.8, -0.1, -0.55], claw: [-0.1, -0.95, 0.3], arm: [0.72, -0.38, 0.55], pole: [0.8, -0.55, 0] },
    ],
    struck: [
      { ms: 45, at: [-0.1, -0.07, 0.07], seen: [-0.12, -0.1, 0.1], along: [-0.8, 0.1, -0.6], claw: [0, -0.95, -0.25], arm: [0.62, -0.32, 0.72], pole: [0.95, 0, 0.1] },
      { ms: 105, at: [-0.26, -0.13, 0.07], seen: [-0.36, -0.26, 0.26], along: [-0.86, 0.02, -0.45], claw: [0, -0.96, -0.2], arm: [0.7, -0.48, 0.5], pole: [0.8, -0.5, 0] },
      { ms: 210, at: [-0.28, -0.17, 0.09], seen: [-0.42, -0.34, 0.32], along: [-0.84, 0.06, -0.48], claw: [-0.05, -0.97, -0.15], arm: [0.68, -0.52, 0.5], pole: [0.75, -0.6, 0] },
    ],
    leaves: 105, home: { missed: [170, 540], struck: [165, 500] }, opens: 1, sinks: 0.045,
  },
  // The rake with all of him behind it, from higher up.
  flying: {
    before: [
      { ms: 67, at: [0.27, 0.13, -0.33], seen: [0.24, 0.24, -0.1], along: [-0.35, 0.6, -0.7], claw: [0.25, -0.7, -0.55], arm: [0.7, -0.3, 0.62], pole: [1, 0.2, 0.1] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.8, 0.02, -0.6], claw: [0.2, -0.76, -0.6], arm: [0.72, -0.05, 0.7], pole: [1, 0.2, 0.1] },
    missed: [
      { ms: 60, at: [-0.2, -0.13, 0.19], seen: [-0.3, -0.26, 0.12], along: [-0.9, -0.08, -0.42], claw: [0, -0.93, -0.3], arm: [0.5, -0.5, 0.72], pole: [0.85, -0.4, 0.1] },
      { ms: 200, at: [-0.27, -0.16, 0.16], seen: [-0.42, -0.4, 0.26], along: [-0.86, -0.03, -0.45], claw: [-0.1, -0.95, -0.2], arm: [0.58, -0.46, 0.66], pole: [0.75, -0.6, 0] },
    ],
    struck: [
      { ms: 55, at: [-0.17, -0.1, 0.14], seen: [-0.22, -0.18, 0.1], along: [-0.9, -0.06, -0.42], claw: [0.03, -0.93, -0.33], arm: [0.58, -0.36, 0.72], pole: [0.9, -0.3, 0.1] },
      { ms: 160, at: [-0.27, -0.17, 0.15], seen: [-0.36, -0.3, 0.22], along: [-0.86, 0, -0.45], claw: [-0.05, -0.95, -0.28], arm: [0.58, -0.46, 0.66], pole: [0.75, -0.6, 0] },
    ],
    leaves: 67, home: { missed: [135, 500], struck: [130, 490] }, opens: 0.6, sinks: 0.03,
  },
  // Both knees up, and the claw comes down from over his brow.
  talon: {
    before: [
      { ms: 130, at: [0.12, 0.14, -0.4], seen: [0.16, 0.38, -0.1], along: [-0.15, 0.92, -0.25], claw: [-0.2, -0.3, -0.9], arm: [0.7, -0.6, 0.35], pole: [1, 0.3, -0.2] },
    ],
    hit: { at: [0, 0, 0], seen: [0, 0, 0], along: [-0.3, 0.42, -0.85], claw: [0, -0.9, -0.44], arm: [0.68, 0.02, 0.72], pole: [1, 0.35, 0.1], others: [[-0.62, 0.22, -0.75], [0, -0.9, -0.44]] },
    missed: [
      { ms: 80, at: [-0.06, -0.3, 0.06], seen: [-0.06, -0.42, 0.12], along: [-0.45, -0.25, -0.85], claw: [0, -0.92, 0.35], arm: [0.68, -0.1, 0.7], pole: [0.95, -0.1, 0.1], others: [[-0.75, -0.3, -0.6], [-0.05, -0.92, 0.4]] },
      { ms: 240, at: [-0.08, -0.36, 0.09], seen: [-0.1, -0.6, 0.28], along: [-0.5, -0.3, -0.8], claw: [0, -0.9, 0.42], arm: [0.66, -0.2, 0.7], pole: [0.8, -0.5, 0.1], others: [[-0.75, -0.3, -0.6], [-0.05, -0.92, 0.4]] },
    ],
    struck: [
      { ms: 60, at: [-0.03, -0.1, 0.05], seen: [-0.04, -0.15, 0.08], along: [-0.38, 0.12, -0.9], claw: [0, -0.98, -0.1], arm: [0.68, -0.3, 0.66], pole: [1, 0.1, 0.1], others: [[-0.7, 0, -0.7], [0, -0.98, -0.1]] },
      { ms: 150, at: [-0.07, -0.2, 0.06], seen: [-0.08, -0.42, 0.24], along: [-0.45, -0.12, -0.86], claw: [0, -0.97, 0.18], arm: [0.68, -0.28, 0.66], pole: [0.85, -0.4, 0.1], others: [[-0.75, -0.3, -0.6], [-0.05, -0.92, 0.4]] },
      { ms: 280, at: [-0.07, -0.25, 0.08], seen: [-0.08, -0.48, 0.3], along: [-0.46, -0.12, -0.86], claw: [0, -0.97, 0.2], arm: [0.66, -0.34, 0.66], pole: [0.8, -0.5, 0.1], others: [[-0.75, -0.3, -0.6], [-0.05, -0.92, 0.4]] },
    ],
    leaves: 110, home: { missed: [200, 620], struck: [195, 600] }, opens: 1, sinks: 0.06,
  },
};

/** The heavy one turns once round his finger while it is drawn back: from, to (ms), and how far the fist opens for it. */
const RING = { from: 14, to: 152, turns: 1 };
/** Which place of the claw meets him, on the knife. */
const MEETS: Place = [0, -0.0688, 0.1115];
/** He sees it stop this far ahead of his eye, and the others at the air here from it, this much of the way to his aim (metres). */
const OWN_REACH = 0.55;
/** ... and only so much of the way to a place left of the middle or above it: further, his elbow comes into the picture. */
const OWN_OFF = 0.3;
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
const _numbers = new Float64Array(NUMBERS);

type Ways = { before: Way; struck: Way };
const createLooks = (): Looks => ({ at: new THREE.Vector3(), along: new THREE.Vector3(), claw: new THREE.Vector3(), arm: new THREE.Vector3(), hit: 0 });

const makeWays = (blow: MeleeBlow, side: "at" | "seen"): Ways => {
  const { before, hit, missed, struck } = CLAW_BLOWS[blow];
  const { land } = MADE_FOR[blow];
  return {
    before: new Way([...before, { ...hit, ms: land }, ...missed.map((key) => ({ ...key, ms: land + key.ms }))], side, before.length),
    struck: new Way([{ ...hit, ms: 0 }, ...struck], side, 0),
  };
};
const WAYS = Object.fromEntries(Object.keys(CLAW_BLOWS).map((blow) => [blow, { at: makeWays(blow as MeleeBlow, "at"), seen: makeWays(blow as MeleeBlow, "seen") }])) as
  Record<MeleeBlow, Record<"at" | "seen", Ways>>;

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
        for (const key of ["along", "claw", "arm"] as const) _looks[key].lerp(_late[key], late);
      }
    }
    _slope.setFromAxisAngle(AHEAD, variation(serial, 1) * VARIES.slope * _looks.hit);
    handOf(_looks, turn);
    turn.premultiply(_slope);
    const before = 1 - _looks.hit;
    // (Its slope is round the place that is struck.)
    at.copy(_looks.at).sub(target).applyQuaternion(_slope).add(target);
    at.x += variation(serial, 2) * VARIES.wind * before;
    at.y += variation(serial, 3) * VARIES.wind * before;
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

  /** Another run. */
  reset(): void {
    this.serial = -1;
  }

  /** Once per frame while a strike is on. `out` comes as the knife is carried in this very frame. */
  pose(view: MeleeView, row: Readonly<MeleeRow>, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { holds, own, dt } = frame;
    const { blow, serial } = view;
    const claw = CLAW_BLOWS[blow];
    const made = MADE_FOR[blow];
    const fresh = this.serial !== serial;
    if (fresh) {
      this.landedMs = -1;
      this.clapped = false;
    }
    this.serial = serial;
    const struck = view.landed ? view.strike.kind : "none";

    // As he sees it the claw is always as far away, whatever it meets. (Drawn larger, the place is further from the middle.)
    _target.copy(frame.aim).multiplyScalar(OWN_REACH / Math.max(0.1, frame.aim.length()));
    const drawn = lerp(1, Math.max(viewModelScale.value, 1e-3), own);
    if (_target.x < 0) _target.x *= OWN_OFF;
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
    const torn = Math.max(0, since - stop);
    const [from, to] = hit ? claw.home.struck : claw.home.missed;
    const past = hit ? torn : ms - made.land;
    const home = smoothstep((past - from) / (to - from));
    const leaves = smoothstep(ms / claw.leaves);
    const there = leaves * (1 - home) * smoothstep(view.share);

    handOnKnife(holds.reverse, out.at, out.turn, _home.at, _home.turn);
    const late = hit && this.landedMs > made.land ? Math.exp(-since / LATE_MS) : 0;
    if (own > 0) this.own.work(blow, "at", holds.reverse, serial, ORIGIN, this.aim, ms, hit ? torn : -1, this.landedMs, late);
    if (own < 1) this.seen.work(blow, "seen", holds.reverse, serial, frame.shoulder, this.aimSeen, ms, hit ? torn : -1, this.landedMs, late);
    const first = own > 0 ? this.own : this.seen;
    out.wrist.copy(first.at);
    out.palm.copy(first.turn);
    out.fore.copy(this.own.arm);
    out.elbow.copy(this.seen.arm);
    if (own > 0 && own < 1) {
      out.wrist.lerp(this.seen.at, 1 - own);
      out.palm.slerp(this.seen.turn, 1 - own);
    }
    if (hit) this.feel(view, claw, since, 1 - home, out);
    out.wrist.lerpVectors(_home.at, out.wrist, there);
    out.palm.slerpQuaternions(_home.turn, _q.copy(out.palm), there);

    // Once round the finger: the grip is in the palm again before it sets off.
    let spin = 0;
    let closed = 1;
    if (blow === "hook" && ms < made.land * WAITS_AT.heavy) {
      const t = clamp((ms - RING.from) / (RING.to - RING.from), 0, 1);
      spin = Math.PI * 2 * RING.turns * smoothstep(t);
      closed = 1 - smoothstep(ms / 26) * (1 - smoothstep((t - 0.8) / 0.2));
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
    out.arm = out.elbowShare = smoothstep(there);
    out.shoulder = there;
  }

  /** What it struck: it goes in along its way, or is thrown back, and trembles. */
  private feel(view: MeleeView, { sinks }: ClawBlow, since: number, left: number, out: KnifePose): void {
    const { kind } = view.strike;
    // Where the knuckles and the claw look: it hooks in.
    _v.set(0, 0.6, -0.8).applyQuaternion(out.palm);
    if (kind === "wall") out.wrist.z += WALL.back * (1 - Math.exp(-since / WALL.ms)) * left;
    else out.wrist.addScaledVector(_v, sinks * (1 - Math.exp(-since / IN_MS)) * Math.exp(-since / 130) * left);
    const size = (kind === "wall" ? SHAKE.wall : SHAKE.body) * (view.row === "punch" ? 1 : SHAKE.heavy);
    const shake = size * Math.exp(-since / SHAKE.ms) * Math.sin((since / SHAKE.everyMs) * Math.PI * 2);
    out.wrist.x += shake * 0.6;
    out.wrist.y += shake;
    out.palm.premultiply(_q.setFromAxisAngle(AHEAD, shake * SHAKE.turns));
  }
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
