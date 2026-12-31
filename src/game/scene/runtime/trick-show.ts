import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { KnifeCue } from "../../audio/knife-sounds";
import { type KnifeView, nextLook } from "../../melee/knife-state";
import { ROW, type TrickId } from "../../melee/knife-tricks";
import type { HandGrip } from "../../weapons/grips";
import { type MeleeHold, type Place, readLights } from "../../weapons/melee-looks";
import { between, createSpot, FLAT, type HandKey, HandWay, heldBy, type Spot, turnAbout } from "./knife-moves";
import { type KnifeFrame, type KnifePose, turnTo } from "./knife-pose";
import { handOnKnife } from "./melee-model";

/**
 * What he does with a karambit for himself: drawn round the finger into the palm, put away, a rock of the ring now and then,
 * and the tricks of the inspect key (melee/knife-tricks.ts), which flow one into the other for as long as he presses.
 *
 * Every motion here is told by where the ring is and how the hand is turned, how far the knife has turned round the finger,
 * and how the fingers are. A motion that begins takes over place and speed of the one before it, and what is too much of
 * both dies away softly (`Fade`): so one may begin at any moment of another, and nothing ever stops in one frame. All of it
 * goes by the time alone, so it is the same at every frame rate.
 *
 * The places are for his own eyes, in his stance. From outside, in a run or over the steps all of it goes along with how he
 * carries the knife there.
 */
const DEG = Math.PI / 180;
const TURN = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
const RING: Readonly<THREE.Vector3> = new THREE.Vector3(0, -0.012, -0.058);
/** About where it is in balance: round this place it turns in the air. */
const BALANCE: Readonly<THREE.Vector3> = new THREE.Vector3(0, -0.018, 0.022);
/** Round the finger, from the hold in which that was made to where the claw lies in the reverse hold. */
const HOME = -189 * DEG;

/** What is seen of a motion at a moment. */
type Shown = {
  readonly hand: Spot;
  /** Round the finger, 0 as in his fist (radians). The edge leads when it grows. */
  spin: number;
  /** 0-1: the fist is shut on the grip; and the fingers are straight, for a knife on their backs. */
  closed: number;
  flat: number;
  /** Off the finger: how far the ring is from it, and how else the knife is turned, both in the hand. */
  readonly off: THREE.Vector3;
  readonly tilt: THREE.Quaternion;
};
const createShown = (): Shown => ({ hand: createSpot(), spin: 0, closed: 1, flat: 0, off: new THREE.Vector3(), tilt: new THREE.Quaternion() });

type Motion = "held" | "draw" | "shortDraw" | TrickId;
type Moves = {
  /** The hand: where its ring finger is, and how it is turned. */
  way: readonly HandKey[];
  /** Round the finger at `ms`. */
  spin: (ms: number) => number;
  /** What is heard, and when (ms). One on a beat belongs to the trick that begins there. */
  cues: readonly (readonly [ms: number, cue: KnifeCue])[];
  /** Thrown: from, to (ms), and how far off the straight way it goes, right, up and back (metres). One that `hangs` stays up on its boards. */
  flies?: { from: number; to: number; goes: Place; hangs?: boolean };
};

const CUES = {
  tick: { sound: "tick" }, soft: { sound: "tick", level: 0.55 }, catch: { sound: "catch" }, tap: { sound: "catch", level: 0.5 },
  clap: { sound: "clap" }, away: { sound: "away" },
} as const satisfies Record<string, KnifeCue>;

type Ways = readonly [along: Place, palm: Place];
const key = (ms: number, at: Place, [along, palm]: Ways): HandKey => ({ ms, hold: "axleReverse", on: [RING.x, RING.y, RING.z], at, along, palm });
/** The fingers up and the palm to him; ahead; the hand turned over; and flat, the backs of the fingers up. */
const UP: Ways = [[-0.34, 0.8, -0.5], [-0.62, 0.22, 0.75]];
const AHEAD: Ways = [[-0.4, 0.3, -0.86], [-0.8, 0.3, 0.5]];
const OVER: Ways = [[-0.62, 0.3, -0.72], [-0.55, -0.62, 0.56]];
const TIPPING: Ways = [[-0.55, 0.28, -0.78], [-0.75, -0.6, 0.1]];
const LEVEL: Ways = [[-0.7, 0.2, -0.68], [0.05, -0.86, -0.5]];
/** 0-1 from one moment to the other, evenly. */
const even = (ms: number, from: number, to: number) => clamp((ms - from) / (to - from), 0, 1);

/** On the backs of the fingers, off them, and on the finger again (ms). */
const LIES = { from: 120, to: 330, caught: 480 };

export const TRICK_MOVES: Record<Exclude<Motion, "held">, Moves> = {
  draw: {
    way: [key(0, [0.3, -0.42, -0.26], AHEAD), key(120, [0.17, -0.12, -0.37], UP), key(260, [0.13, -0.05, -0.36], UP)],
    spin: (ms) => -2 * TURN * (1 - even(ms, 0, 260)) ** 1.25,
    cues: [[90, CUES.tick], [195, CUES.tick]],
  },
  shortDraw: {
    way: [key(0, [0.27, -0.34, -0.28], AHEAD), key(110, [0.14, -0.06, -0.35], AHEAD)],
    spin: (ms) => -TURN * (1 - even(ms, 0, 110)) ** 1.25,
    cues: [[60, CUES.tick]],
  },
  wheel: {
    way: [
      key(0, [0.135, -0.065, -0.4], UP), key(110, [0.148, -0.045, -0.4], UP), key(215, [0.135, -0.065, -0.4], UP),
      key(325, [0.148, -0.045, -0.4], UP), key(430, [0.135, -0.065, -0.4], UP),
    ],
    spin: (ms) => 2 * TURN * even(ms, 0, 430),
    cues: [[0, CUES.tick], [218, CUES.tick]],
  },
  snap: {
    way: [
      key(0, [0.14, -0.06, -0.35], AHEAD), key(120, [0.12, -0.06, -0.41], AHEAD), key(170, [0.125, -0.05, -0.39], AHEAD),
      key(300, [0.12, -0.055, -0.4], AHEAD), key(460, [0.14, -0.06, -0.35], AHEAD),
    ],
    spin: (ms) => (TURN / 2) * (smoothstep(even(ms, 10, 120)) - smoothstep(even(ms, 300, 430))),
    cues: [[0, CUES.soft], [115, CUES.catch], [425, CUES.catch]],
  },
  toss: {
    way: [
      key(0, [0.13, -0.08, -0.36], UP), key(50, [0.125, -0.11, -0.36], UP), key(110, [0.12, -0.06, -0.37], UP),
      key(420, [0.125, -0.06, -0.38], UP), key(475, [0.135, -0.09, -0.38], UP), key(540, [0.14, -0.06, -0.39], UP),
    ],
    spin: (ms) => 2 * TURN * even(ms, 70, 430) + (TURN / 2) * even(ms, 430, 540),
    cues: [[75, CUES.tick], [430, CUES.catch]],
    flies: { from: 70, to: 430, goes: [0.07, 0.085, -0.01] },
  },
  back: {
    way: [
      key(0, [0.12, -0.04, -0.37], OVER), key(110, [0.11, -0.02, -0.37], OVER), key(215, [0.12, -0.04, -0.37], OVER),
      key(325, [0.11, -0.02, -0.37], OVER), key(430, [0.12, -0.04, -0.37], OVER),
    ],
    spin: (ms) => -2 * TURN * even(ms, 0, 430),
    cues: [[0, CUES.tick], [218, CUES.tick]],
  },
  roll: {
    way: [
      key(0, [0.15, -0.07, -0.36], AHEAD), key(60, [0.175, -0.08, -0.365], TIPPING), key(120, [0.165, -0.08, -0.37], LEVEL), key(225, [0.135, -0.055, -0.37], LEVEL),
      key(330, [0.14, -0.055, -0.37], LEVEL), key(400, [0.165, -0.06, -0.38], TIPPING), key(470, [0.15, -0.065, -0.385], UP), key(580, [0.14, -0.065, -0.39], UP),
    ],
    spin: (ms) => (TURN / 2) * (even(ms, 0, LIES.from) + even(ms, LIES.to, LIES.caught) + even(ms, LIES.caught, 580)) + TURN * even(ms, LIES.from, LIES.to),
    cues: [[0, CUES.soft], [LIES.from, CUES.tap], [LIES.to, CUES.tick], [LIES.caught, CUES.catch]],
  },
  sail: {
    way: [
      key(0, [0.13, -0.09, -0.38], UP), key(90, [0.13, -0.14, -0.38], UP), key(170, [0.13, -0.07, -0.4], UP), key(500, [0.135, -0.11, -0.4], UP),
      key(890, [0.135, -0.075, -0.4], UP), key(960, [0.135, -0.11, -0.4], UP), key(1200, [0.14, -0.07, -0.4], UP), key(1640, [0.135, -0.065, -0.39], UP),
    ],
    spin: (ms) => 5 * TURN * even(ms, 130, 900) + 4 * TURN * (1 - (1 - even(ms, 900, 1640)) ** 1.7),
    cues: [[130, CUES.tick], [900, CUES.catch], [1012, CUES.soft], [1141, CUES.soft], [1310, CUES.soft]],
    flies: { from: 130, to: 900, goes: [0.075, 0.12, -0.05], hangs: true },
  },
};
/** The rare one lights all of it as it is caught. */
const FLASH_MS = 900;

/** From the end of a motion until the grip is in the palm again and the boards clap shut (ms). */
const LANDS_MS = 95;
/** Now and then while he stands: how far apart at least and at most, how long (ms), and how far it rocks round the finger. */
const IDLE = { apart: 8000, more: 6000, takes: 600, rocks: 34 * DEG, opens: 0.35, stands: 0.3 };
/** The bars of a row go out before it is forgotten (ms). */
const BARS_FADE = { from: 450, to: ROW.endsMs };
/** Off the finger over its tip, and from the palm to the backs of the fingers round theirs (metres). */
const OVER_TIP = 0.05;
const ROUND_TIPS = 0.075;
/** ... and shorter where another trick begins on their backs. */
const CUT_TIPS = 0.03;
/** ... and off their backs: right, up, back. */
const OFF_TIPS: Place = [0.075, 0.03, 0.02];

/**
 * What is too much at first of place and speed is gone in about 5 / so many seconds: the hand, and on its way home; the
 * knife round the finger; the fingers; and a knife that is off the finger.
 */
const PACE = { hand: 30, home: 36, spin: 38, fingers: 46, off: 40 };

type Fade = {
  readonly at: THREE.Vector3; readonly atSpeed: THREE.Vector3;
  readonly turn: THREE.Vector3; readonly turnSpeed: THREE.Vector3;
  readonly off: THREE.Vector3; readonly offSpeed: THREE.Vector3;
  readonly tilt: THREE.Vector3; readonly tiltSpeed: THREE.Vector3;
  spin: number; spinSpeed: number; closed: number; closedSpeed: number; flat: number; flatSpeed: number;
  /** It lay on the backs of the fingers. */
  round: boolean;
};
/** A motion, how much faster than its own time it goes, what is left of the one before it, and when in it the ring rocks. */
type Part = { motion: Motion; pace: number; fade: Fade | null; idleAt: number };

const zero = () => new THREE.Vector3();
const createFade = (): Fade => ({
  at: zero(), atSpeed: zero(), turn: zero(), turnSpeed: zero(), off: zero(), offSpeed: zero(), tilt: zero(), tiltSpeed: zero(),
  spin: 0, spinSpeed: 0, closed: 0, closedSpeed: 0, flat: 0, flatSpeed: 0, round: false,
});

const ORIGIN = createSpot();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _base = createSpot();
const _fist = createSpot();
const _from = createSpot();
const _to = createSpot();
const _hand = createSpot();
const _knife = createSpot();
const _lights: number[] = [];

export class TrickShow {
  private readonly now: Part = { motion: "held", pace: 1, fade: null, idleAt: Number.NaN };
  private readonly then: Part = { motion: "held", pace: 1, fade: null, idleAt: Number.NaN };
  private readonly ways = new Map(Object.entries(TRICK_MOVES).map(([motion, { way }]) => [motion as Motion, new HandWay(way)]));
  /** The knife as he carries it, and the hand on it. */
  private readonly rest = createSpot();
  private readonly restHand = createSpot();
  private readonly shown = createShown();
  /** The motion before and the new one: a moment before the change, and at it; at it, and a moment after. */
  private readonly was = [createShown(), createShown()] as const;
  private readonly next = [createShown(), createShown()] as const;
  private readonly fades = [createFade(), createFade()];
  private serial = -1;
  /** How far into this motion the last frame was: what lies between has just happened. */
  private lastMs = -1;
  private stoodFromMs = 0;
  private rocked = 0;

  /** Another run. */
  reset(): void {
    this.serial = this.lastMs = -1;
  }

  /**
   * Once per frame while the knife is coming, held, played with or going (never in a strike, never "away"). `out` comes as
   * the knife is carried in this very frame.
   */
  pose(view: KnifeView, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { holds, look } = frame;
    const { at, blade, spine } = frame.rest.reverse;
    this.rest.at.fromArray(at);
    turnTo(blade, spine, this.rest.turn);
    handOnKnife(holds.reverse, this.rest.at, this.rest.turn, this.restHand.at, this.restHand.turn);
    const { now } = this;
    if (view.serial !== this.serial) this.begin(view, holds, out);
    if (view.doing === "going") {
      if (this.lastMs < 0) out.sounds.push(CUES.away);
      this.lastMs = view.ms;
      leave(view.ms / view.wholeMs, frame.own, out);
      return;
    }
    if (view.doing === "held") this.rock(view, frame);
    this.sound(now, view.ms, out);
    this.at(now, view.ms, holds, this.shown);
    this.write(holds, out);
    if (view.doing === "coming") {
      out.hand = between(view.ms, 0, view.short ? 45 : 90);
      // It comes out of the hand behind his hip, and does not wait for it in the air.
      out.shown = view.cut || out.hand > 0.8;
    }

    // One more bar for each press in a row.
    const { lit, rest } = look.light;
    const stays = view.doing === "held" ? 1 - between(view.ms, BARS_FADE.from, BARS_FADE.to) : 1;
    for (let i = 0; i < Math.min(view.inRow, look.light.bars.length); i += 1) out.lights[i] = Math.max(out.lights[i], lerp(rest, lit, stays));
    out.grown = view.grown * stays;
    if (view.doing === "looking" && view.rare && view.ms >= FLASH_MS) {
      readLights(look.light, look.light.bars.length, view.ms - FLASH_MS, _lights);
      for (let i = 0; i < out.lights.length; i += 1) out.lights[i] = Math.max(out.lights[i], _lights[i]);
    }
    this.lastMs = view.ms;
  }

  /** Another motion, from where the one before it is and as fast as that. */
  private begin(view: KnifeView, holds: Record<MeleeHold, HandGrip>, out: KnifePose): void {
    const { now, then, was, next, fades } = this;
    const mine = this.serial >= 0 && (view.from === "held" || view.from === "looking" || view.from === "coming") && view.doing !== "going";
    then.motion = view.doing === "looking" ? view.trick : view.doing === "coming" ? (view.short ? "shortDraw" : "draw") : "held";
    then.pace = view.doing === "looking" ? view.pace : 1;
    then.fade = null;
    then.idleAt = Number.NaN;
    if (mine) {
      // What was due before it was over.
      this.sound(now, view.fromMs, out);
      this.at(now, view.fromMs - MOMENT_MS, holds, was[0]);
      this.at(now, view.fromMs, holds, was[1]);
      this.at(then, 0, holds, next[0]);
      this.at(then, MOMENT_MS, holds, next[1]);
      const fade = now.fade === fades[0] ? fades[1] : fades[0];
      measure(was, next, fade);
      fade.round = now.motion === "roll" && was[1].flat > 0.5;
      then.fade = fade;
    }
    Object.assign(now, then);
    out.softened = mine;
    this.serial = view.serial;
    this.lastMs = -1;
    this.stoodFromMs = 0;
  }

  private sound({ motion, pace, fade }: Part, ms: number, out: KnifePose): void {
    if (motion === "held") {
      if (!fade || this.lastMs >= LANDS_MS || ms < LANDS_MS) return;
      out.sounds.push(CUES.clap);
      out.claps = true;
      return;
    }
    for (const [at, cue] of TRICK_MOVES[motion].cues) if (this.lastMs * pace < at && ms * pace >= at) out.sounds.push(cue);
  }

  /** How it is `ms` into a motion, with what is left of the one before. */
  private at(part: Part, ms: number, holds: Record<MeleeHold, HandGrip>, out: Shown): void {
    const { fade, motion } = part;
    this.target(part, Math.max(0, ms), holds, out);
    if (!fade) return;
    const s = Math.max(0, ms) / 1000;
    const hand = motion === "held" ? PACE.home : PACE.hand;
    out.hand.at.add(leftOf(fade.at, fade.atSpeed, hand, s, _v));
    out.hand.turn.premultiply(toTurn(leftOf(fade.turn, fade.turnSpeed, hand, s, _v), _q));
    out.spin += left(fade.spin, fade.spinSpeed, PACE.spin, s);
    out.closed = clamp(out.closed + left(fade.closed, fade.closedSpeed, PACE.fingers, s), 0, 1);
    out.flat = clamp(out.flat + left(fade.flat, fade.flatSpeed, PACE.fingers, s), 0, 1);
    leftOf(fade.off, fade.offSpeed, PACE.off, s, _v);
    if (fade.round) {
      const behind = clamp(_v.x / fade.off.x, 0, 1);
      _v.y += CUT_TIPS * 4 * behind * (1 - behind);
    }
    out.off.add(_v);
    out.tilt.premultiply(toTurn(leftOf(fade.tilt, fade.tiltSpeed, PACE.off, s, _v), _q));
  }

  private target({ motion, pace, idleAt }: Part, realMs: number, holds: Record<MeleeHold, HandGrip>, out: Shown): void {
    out.off.set(0, 0, 0);
    out.tilt.identity();
    out.spin = out.flat = out.closed = 0;
    if (motion === "held") {
      out.hand.at.copy(this.restHand.at);
      out.hand.turn.copy(this.restHand.turn);
      // The finger lifts, and the ring rocks round it once.
      const t = Number.isNaN(idleAt) ? 0 : even(realMs, idleAt, idleAt + IDLE.takes);
      out.closed = 1 - IDLE.opens * between(t, 0, 0.2) * (1 - between(t, 0.75, 1));
      out.spin = IDLE.rocks * Math.sin(t * Math.PI) ** 2 * Math.sin(t * TURN);
      return;
    }
    const ms = realMs * pace;
    const { spin, flies } = TRICK_MOVES[motion];
    const way = this.ways.get(motion)!;
    way.fit(holds);
    way.at(ms, out.hand);
    out.spin = spin(ms);
    if (flies && ms > flies.from && ms < flies.to) {
      inHand(way.at(flies.from, _hand), holds, spin(flies.from), _from);
      inHand(way.at(flies.to, _hand), holds, spin(flies.to), _to);
      const t = even(ms, flies.from, flies.to);
      throughAir(t, spin(flies.from), spin(ms), spin(flies.to), _knife);
      // Thrown, or up there on its boards.
      const up = 2 * t - 1;
      _knife.at.addScaledVector(_v.fromArray(flies.goes), 1 - (flies.hangs ? up ** 4 : up * up));
      _knife.at.addScaledVector(_v.set(-1, 0, 0).applyQuaternion(out.hand.turn), OVER_TIP * Math.sin(Math.PI * t));
      offFinger(holds, _knife, out);
    } else if (motion === "roll" && ms < LIES.caught) {
      out.flat = between(ms, 20, LIES.from) * (1 - between(ms, LIES.to, LIES.caught - 30));
      if (ms >= LIES.from && ms <= LIES.to) onBacks(out.hand, holds, spin(ms), _knife);
      else {
        const comes = ms < LIES.from;
        const [start, end] = comes ? [0, LIES.from] : [LIES.to, LIES.caught];
        if (comes) {
          inHand(way.at(start, _hand), holds, spin(start), _from);
          onBacks(way.at(end, _hand), holds, spin(end), _to);
        } else {
          onBacks(way.at(start, _hand), holds, spin(start), _from);
          inHand(way.at(end, _hand), holds, spin(end), _to);
        }
        const t = even(ms, start, end);
        throughAir(t, spin(start), spin(ms), spin(end), _knife);
        // Round the tips, and off them up into the air.
        if (comes) _v.set(0, ROUND_TIPS, 0).applyQuaternion(out.hand.turn);
        else _v.fromArray(OFF_TIPS);
        _knife.at.addScaledVector(_v, 4 * t * (1 - t));
      }
      offFinger(holds, _knife, out);
    }
  }

  /** `shown` goes along with how he carries the knife in this frame. */
  private write(holds: Record<MeleeHold, HandGrip>, out: KnifePose): void {
    const { shown, rest } = this;
    onFinger(holds, shown.closed, shown.spin, _base);
    _v.copy(RING).applyQuaternion(_base.turn).add(_base.at).add(shown.off);
    _knife.turn.copy(shown.tilt).multiply(_base.turn);
    _knife.at.copy(RING).applyQuaternion(_knife.turn).negate().add(_v);
    _q.copy(out.turn).multiply(_r.copy(rest.turn).invert());
    _w.copy(rest.at).applyQuaternion(_q).negate().add(out.at);
    out.wrist.copy(shown.hand.at).applyQuaternion(_q).add(_w);
    out.palm.copy(_q).multiply(shown.hand.turn);
    out.at.copy(_knife.at).applyQuaternion(out.palm).add(out.wrist);
    out.turn.copy(out.palm).multiply(_knife.turn);
    out.free = true;
    out.hold = "axleReverse";
    out.toHold = "reverse";
    out.toShare = smoothstep(shown.closed);
    out.flat = shown.flat;
  }

  /** The ring rocks once now and then while he stands, never by the clock. */
  private rock({ chance, ms }: KnifeView, { speed }: Readonly<KnifeFrame>): void {
    const { now } = this;
    if (speed > IDLE.stands) this.stoodFromMs = ms;
    const apart = IDLE.apart + IDLE.more * ((chance * 7.31 + this.rocked * 0.618) % 1);
    if (ms - this.stoodFromMs < apart) return;
    now.idleAt = this.stoodFromMs + apart;
    this.stoodFromMs = now.idleAt + IDLE.takes;
    this.rocked += 1;
  }
}

/** Speeds are measured over this long. */
const MOMENT_MS = 2;

/** The knife in the hand's own frame: on the finger, or in the fist, turned so far round the finger. */
export function onFinger(holds: Record<MeleeHold, HandGrip>, closed: number, spin: number, out: Spot): Spot {
  heldBy(ORIGIN, holds.axleReverse, out);
  turnAbout(out, _w.copy(RING), FLAT, HOME);
  if (closed > 0) {
    heldBy(ORIGIN, holds.reverse, _fist);
    // (The ring stays on the finger.)
    _w.copy(RING).applyQuaternion(out.turn).add(out.at);
    _v.copy(RING).applyQuaternion(_fist.turn).add(_fist.at);
    _w.lerp(_v, closed);
    out.turn.slerp(_fist.turn, closed);
    out.at.copy(RING).applyQuaternion(out.turn).negate().add(_w);
  }
  if (spin !== 0) turnAbout(out, _w.copy(RING), FLAT, spin);
  return out;
}

/** ... of a hand that is there, open. */
function inHand(hand: Spot, holds: Record<MeleeHold, HandGrip>, spin: number, out: Spot): Spot {
  onFinger(holds, 0, spin, out);
  out.at.applyQuaternion(hand.turn).add(hand.at);
  out.turn.premultiply(hand.turn);
  return out;
}

/** ... on the backs of the fingers, where it turns round its balance. It was laid there half a turn from home. */
function onBacks(hand: Spot, holds: Record<MeleeHold, HandGrip>, spin: number, out: Spot): Spot {
  heldBy(hand, holds.roll, out);
  turnAbout(out, _w.copy(BALANCE), FLAT, spin - TURN / 2);
  return out;
}

/** From `_from` to `_to`, turning on round its balance as it did: `began`, `is` and `ends` are how far it has turned. */
function throughAir(t: number, began: number, is: number, ends: number, out: Spot): Spot {
  turnAbout(_to, _w.copy(BALANCE), FLAT, began - ends);
  _v.copy(BALANCE).applyQuaternion(_from.turn).add(_from.at);
  _w.copy(BALANCE).applyQuaternion(_to.turn).add(_to.at);
  _v.lerp(_w, t);
  out.turn.slerpQuaternions(_from.turn, _to.turn, t).multiply(_r.setFromAxisAngle(FLAT, is - began));
  out.at.copy(BALANCE).applyQuaternion(out.turn).negate().add(_v);
  return out;
}

/** The knife is there: how far that is from the finger, and how else it is turned. */
function offFinger(holds: Record<MeleeHold, HandGrip>, knife: Spot, out: Shown): void {
  onFinger(holds, out.closed, out.spin, _base);
  _q.copy(out.hand.turn).invert();
  out.off.copy(RING).applyQuaternion(knife.turn).add(knife.at).sub(out.hand.at).applyQuaternion(_q);
  out.off.sub(_w.copy(RING).applyQuaternion(_base.turn).add(_base.at));
  out.tilt.copy(_q).multiply(knife.turn).multiply(_r.copy(_base.turn).invert());
}

/** Down and out of the picture with one turn, and as others see it behind his hip. The hand is the gun's already. */
function leave(t: number, own: number, out: KnifePose): void {
  const gone = t * (0.6 + 0.4 * t);
  out.hand = 0;
  // Past his thigh first, and then back.
  out.at.x += lerp(0.2 * (1 - (1 - t) ** 2), 0.13 * gone, own);
  out.at.y -= lerp(0.4, 0.42, own) * gone;
  out.at.z += lerp(0.42 * t * t, 0.14 * gone, own);
  out.turn.multiply(_q.setFromAxisAngle(FLAT, TURN * gone));
}

/** A turn as an axis times its angle, the short way round, and back. */
export function toWay(q: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  const half = Math.hypot(q.x, q.y, q.z);
  const size = half < 1e-9 ? 2 : (2 * Math.atan2(half, Math.abs(q.w))) / half;
  return out.set(q.x, q.y, q.z).multiplyScalar(q.w < 0 ? -size : size);
}
export function toTurn(way: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  const angle = way.length();
  if (angle < 1e-9) return out.identity();
  const s = Math.sin(angle / 2) / angle;
  return out.set(way.x * s, way.y * s, way.z * s, Math.cos(angle / 2));
}

/** What is left after `s` seconds of a value and its speed. */
const left = (value: number, speed: number, pace: number, s: number) => (value + (speed + pace * value) * s) * Math.exp(-pace * s);
export const leftOf = (value: THREE.Vector3, speed: THREE.Vector3, pace: number, s: number, out: THREE.Vector3) =>
  out.copy(value).multiplyScalar(1 + pace * s).addScaledVector(speed, s).multiplyScalar(Math.exp(-pace * s));

const PER_SECOND = 1000 / MOMENT_MS;
type Two = readonly [Shown, Shown];
const speedOf = (was: Two, next: Two, key: "spin" | "closed" | "flat") => (was[1][key] - was[0][key] - next[1][key] + next[0][key]) * PER_SECOND;

/** What the motion before has too much of place and speed for the next one. */
function measure(was: Two, next: Two, out: Fade): void {
  const [before, at] = was;
  const [begins, goesOn] = next;
  out.at.subVectors(at.hand.at, begins.hand.at);
  out.atSpeed.subVectors(at.hand.at, before.hand.at).sub(goesOn.hand.at).add(begins.hand.at).multiplyScalar(PER_SECOND);
  out.off.subVectors(at.off, begins.off);
  out.offSpeed.subVectors(at.off, before.off).sub(goesOn.off).add(begins.off).multiplyScalar(PER_SECOND);
  apart(before.hand.turn, at.hand.turn, begins.hand.turn, goesOn.hand.turn, out.turn, out.turnSpeed);
  apart(before.tilt, at.tilt, begins.tilt, goesOn.tilt, out.tilt, out.tiltSpeed);
  for (const key of ["closed", "flat"] as const) {
    out[key] = at[key] - begins[key];
    out[`${key}Speed`] = speedOf(was, next, key);
  }
  out.spinSpeed = speedOf(was, next, "spin");
  // Whole turns do not count. It goes on the way it turns, and is never sent back by more than a quarter turn.
  const goes = goesOn.spin - begins.spin;
  const came = at.spin - before.spin;
  const gap = at.spin - begins.spin;
  if (Math.abs(goes) * PER_SECOND > SPINS) out.spin = within(gap, goes > 0 ? -0.5 : -1.5);
  else out.spin = within(gap, Math.abs(came) * PER_SECOND > SPINS ? (came > 0 ? -1.6 : -0.4) : -1);
}
/** Faster than this it turns (radians a second). */
const SPINS = 6;
/** Less whole turns, from so many half turns on. */
function within(angle: number, from: number): number {
  const least = from * Math.PI;
  return angle - TURN * Math.floor((angle - least) / TURN);
}

function apart(before: THREE.Quaternion, at: THREE.Quaternion, begins: THREE.Quaternion, goesOn: THREE.Quaternion, out: THREE.Vector3, speed: THREE.Vector3): void {
  toWay(_q.copy(at).multiply(_r.copy(before).invert()), speed);
  speed.sub(toWay(_q.copy(goesOn).multiply(_r.copy(begins).invert()), _v)).multiplyScalar(PER_SECOND);
  toWay(_q.copy(at).multiply(_r.copy(begins).invert()), out);
}

// `__trick("roll")`: the next look at it is this one.
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __trick: (trick: TrickId) => void }).__trick = (trick) => { nextLook.trick = trick; };
}
