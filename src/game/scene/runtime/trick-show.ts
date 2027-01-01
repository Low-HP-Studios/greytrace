import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import { type KnifeView, nextLook } from "../../melee/knife-state";
import { isLongLook, isPlay, ROW, type TimedTrickId, TRICK_TIMES } from "../../melee/knife-tricks";
import { GRIP_JOINTS, type HandGrip } from "../../weapons/grips";
import { type MeleeHold, type Place, readLights } from "../../weapons/melee-looks";
import { getLeftHold } from "../../weapons/melee-looks/holds";
import { between, createSpot, FLAT, heldBy, type Spot, turnAbout, turnHand } from "./knife-moves";
import type { KnifeFrame, KnifePose } from "./knife-pose";
import { handOnKnife } from "./melee-model";
import type { SpinView } from "../../melee/knife-spin";
import { CUES, LIES, type Motion, type Moves, SPIN_LIVES, SPIN_WAY, type Takes, type Told, TRICK_MOVES } from "./trick-moves";
import { createPosed, type Posed, PoseWay, NumberWay, toTurn, toWay } from "./trick-way";

export { toTurn, toWay };

/**
 * What he does with the knife for himself: drawn round the finger into the palm, put away, the long looks and the tricks of the
 * inspect key, round the finger for as long as he presses it quickly, and what the hand plays by itself while he stands
 * (melee/knife-tricks.ts). They flow one into the other.
 *
 * Every motion is told in trick-moves.ts by where the hand is and how it is turned, how far the knife has turned round the
 * finger, and how the fingers are. A motion that begins takes over place and speed of the one before it, and what is too much
 * of both dies away softly (`Fade`): so one may begin at any moment of another, and nothing ever stops in one frame. All of it
 * goes by the time alone, so it is the same at every frame rate.
 *
 * The places are those before his own eyes, wherever he carries the knife meanwhile. It is from there that a motion sets off,
 * and there that it ends. What he does with his feet meanwhile goes on in both hands (`KnifeFrame.moving`).
 */
const TURN = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
const RING: Readonly<THREE.Vector3> = new THREE.Vector3(0, -0.012, -0.058);
const SPINE: Readonly<THREE.Vector3> = new THREE.Vector3(0, 1, 0);
/** So far from its place the grip may be turned in the fist (radians) until the fingers give way, and until they are open. */
const FITS = { from: 0.03, to: 0.25 };
/** About where it is in balance: round this place it turns in the air. */
const BALANCE: Readonly<THREE.Vector3> = new THREE.Vector3(0, -0.018, 0.022);
/** What is seen of a motion at a moment. */
type Shown = {
  readonly hand: Posed;
  /** Round the finger, 0 as in his fist (radians). The edge leads when it grows. */
  spin: number;
  /** 0-1: the fist is shut on the grip; the index finger straight; and all of them, for a knife on their backs. */
  closed: number;
  points: number;
  flat: number;
  /** Off the finger: how far the ring is from it, and how else the knife is turned, both in the hand. */
  readonly off: THREE.Vector3;
  readonly tilt: THREE.Quaternion;
};
const createShown = (): Shown => ({ hand: createPosed(), spin: 0, closed: 1, points: 0, flat: 0, off: new THREE.Vector3(), tilt: new THREE.Quaternion() });

/** 0-1 from one moment to the other, evenly. */
const even = (ms: number, from: number, to: number) => clamp((ms - from) / (to - from), 0, 1);

/** The rare one lights all of it as it is caught. */
const FLASH_MS = 900;

/** The bars come on one by one in a long look (ms). */
const LOOK_LIGHTS = { from: 250, apart: 160 };
/** What is left of a motion after it is over is gone by then (ms). */
const HOME_MS = 700;
/** From the end of a motion until the grip is in the palm again and the boards clap shut (ms). */
const LANDS_MS = 95;
/** The bars of a row go out before it is forgotten (ms). */
const BARS_FADE = { from: 450, to: ROW.endsMs };
/** From the palm to the backs of the fingers round theirs (metres). */
const ROUND_TIPS = 0.075;
/** ... and shorter where another trick begins on their backs. */
const CUT_TIPS = 0.03;
/** ... and off their backs: right, up, back. */
const OFF_TIPS: Place = [0.02, 0.06, 0.07];

/**
 * What is too much at first of place and speed is gone in about 5 / so many seconds: the hand, and on its way home; the
 * knife round the finger; the fingers; and a knife that is off the finger.
 */
const PACE = { hand: 30, home: 36, spin: 38, fingers: 60, off: 40, arm: 26 };

type Fade = {
  readonly at: THREE.Vector3; readonly atSpeed: THREE.Vector3;
  readonly turn: THREE.Vector3; readonly turnSpeed: THREE.Vector3;
  readonly off: THREE.Vector3; readonly offSpeed: THREE.Vector3;
  readonly tilt: THREE.Vector3; readonly tiltSpeed: THREE.Vector3;
  /** Of the way the forearm goes. */
  readonly fore: THREE.Vector3;
  spin: number; spinSpeed: number; closed: number; closedSpeed: number; points: number; pointsSpeed: number; flat: number; flatSpeed: number; arm: number;
  /** It lay on the backs of the fingers. */
  round: boolean;
};
/** A motion, how much faster than its own time it goes, and what is left of the one before it. */
type Part = { motion: Motion; pace: number; startMs: number; fade: Fade | null };

const zero = () => new THREE.Vector3();
const createFade = (): Fade => ({
  at: zero(), atSpeed: zero(), turn: zero(), turnSpeed: zero(), off: zero(), offSpeed: zero(), tilt: zero(), tiltSpeed: zero(), fore: zero(),
  spin: 0, spinSpeed: 0, closed: 0, closedSpeed: 0, points: 0, pointsSpeed: 0, flat: 0, flatSpeed: 0, arm: 0, round: false,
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
const _hand = createPosed();
const _there = createPosed();
const _left = createPosed();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _knife = createSpot();
const _lights: number[] = [];

/** From outside: nearer to him and lower, and back by a share of his look up or down about his neck (metres). */
const SEEN = { shift: new THREE.Vector3(0.03, -0.05, 0.02), neck: new THREE.Vector3(0.1, -0.2, 0.05), tilts: 0.5 };
const RIGHT = new THREE.Vector3(1, 0, 0);
const BACK = new THREE.Vector3(0, 0, 1);
/** So much of his steps, his jumps and his landings is in a hand that plays, before his own eyes and from outside. */
const MOVES = { own: 0.8, seen: 0.7 };
/** The left hand comes for the knife, and goes again, so long before and after it has it (ms): then it lets everything else be. */
const FETCHES = { before: 360, after: 300 };
/** ... goes from its own way over to where the knife is, and the knife from one hand's way to the other's (ms). */
const LINES_UP = 300;

/** How far the left hand goes aside while the knife turns: out, up, ahead (metres), and how fast. */
const OUT_OF_WAY = { goes: new THREE.Vector3(0.05, -0.045, 0), seconds: 0.03 };

type Track = { way: PoseWay; turns: NumberWay; left: PoseWay | null };
const spinWay = new PoseWay(SPIN_WAY);
const NO_SPIN: SpinView = { ms: 0, turns: 0, speed: 0, shut: 0, wild: 0, caughtMs: -1e6 };
const isDraw = (motion: Told) => motion === "draw" || motion === "otherDraw" || motion === "shortDraw";
/** The dip of a catch begins before the grip is in the palm (ms). */
const SPIN_CATCH_MS = 50;
const track = ({ way, turns, left }: Moves): Track => ({
  way: new PoseWay(way), turns: new NumberWay(turns), left: left ? new PoseWay(left.way) : null,
});

export class TrickShow {
  /** How far the arm is told from where he carries it. */
  private restArm = 0;
  private readonly now: Part = { motion: "held", pace: 1, startMs: 0, fade: null };
  private readonly then: Part = { motion: "held", pace: 1, startMs: 0, fade: null };
  private readonly tracks = new Map(Object.entries(TRICK_MOVES).map(([motion, moves]) => [motion as Told, track(moves)]));
  /** The knife as he carries it in this frame, the hand on it, and how fast that went. */
  private readonly rest = createSpot();
  private readonly restHand = createSpot();
  private readonly restSpeed = new THREE.Vector3();
  private readonly restWas = new THREE.Vector3();
  private readonly seenTurn = new THREE.Quaternion();
  private readonly seenAt = new THREE.Vector3();
  /** What his feet do to the hand in this frame, and how fast that goes. */
  private readonly movedTurn = new THREE.Quaternion();
  private readonly moveSpeed = new THREE.Vector3();
  private readonly movedWas = new THREE.Vector3();
  /** Of the spin; and the last turn that was heard. */
  private spun: SpinView = NO_SPIN;
  private heard = 0;
  private caught = false;
  private readonly fore = new THREE.Vector3(0.4, -0.7, 0.6);
  private readonly shown = createShown();
  /** The motion before and the new one: a moment before the change, and at it; at it, and a moment after. */
  private readonly was = [createShown(), createShown()] as const;
  private readonly next = [createShown(), createShown()] as const;
  private readonly fades = [createFade(), createFade()];
  private serial = -1;
  private readonly aside = createEased();
  /** What ended by itself had the grip in the palm before: no clap. */
  private quiet = false;
  /** How far into this motion the last frame was: what lies between has just happened. */
  private lastMs = -1;

  /** As others see him the left hand brings it out of the sheath (sheath-draw.ts): the right one waits for it where he carries it. */
  handed = false;

  /** Another run. */
  reset(): void {
    this.serial = this.lastMs = -1;
    setEased(this.aside, 0);
  }

  /**
   * Once per frame while the knife is coming, held, played with or going (never in a strike, never "away"). `out` comes as
   * the knife is carried in this very frame.
   */
  pose(view: KnifeView, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { holds, look } = frame;
    this.spun = view.spin;
    this.carried(frame, out);
    const { now } = this;
    if (view.serial !== this.serial) {
      this.quiet = !view.cut && view.from === "looking" && (view.trick === "spin" || isLongLook(view.trick) || isPlay(view.trick));
      this.begin(view, holds, out);
    }
    if (view.doing === "going") {
      if (this.lastMs < 0) out.sounds.push(CUES.away);
      this.lastMs = view.ms;
      leave(view.ms / view.wholeMs, frame.own, out);
      return;
    }
    this.sound(now, view.ms, out);
    // Home again, he carries it.
    if (now.motion !== "held" || (now.fade && view.ms < HOME_MS)) {
      this.at(now, view.ms, holds, this.shown);
      this.write(holds, out);
      if (now.motion !== "held") out.spins = this.spinSpeed(now, view.ms);
      if (now.motion !== "held" && now.motion !== "spin") this.leftHand(now.motion, view.ms * now.pace, frame, out);
    }
    // The open hand beside it keeps out of the circle of the claw.
    if (frame.dt > 0) easeTowards(this.aside, now.motion === "held" ? 0 : 1, OUT_OF_WAY.seconds, frame.dt);
    if (out.left.cups === 0) out.left.at.addScaledVector(OUT_OF_WAY.goes, this.aside.value * frame.own);
    if (view.doing === "coming") {
      out.hand = between(view.ms, 0, view.short ? 45 : 70);
      // It comes out of the hand behind his hip, and does not wait for it in the air.
      out.shown = view.cut || out.hand > 0.8;
    }

    // One more bar for each press in a row, and all of them while he looks at it.
    const { lit, rest } = look.light;
    const looks = view.doing === "looking";
    const stays = view.doing === "held" ? 1 - between(view.ms, BARS_FADE.from, BARS_FADE.to) : 1;
    const long = looks && isLongLook(view.trick);
    for (let i = 0; i < Math.min(long ? look.light.bars.length : view.inRow, look.light.bars.length); i += 1) {
      const comes = long ? between(view.ms, LOOK_LIGHTS.from + i * LOOK_LIGHTS.apart, LOOK_LIGHTS.from + (i + 1) * LOOK_LIGHTS.apart) : 1;
      out.lights[i] = Math.max(out.lights[i], lerp(rest, lit, stays * comes));
    }
    out.grown = view.grown * stays;
    if (looks && view.rare && view.ms >= FLASH_MS) {
      readLights(look.light, look.light.bars.length, view.ms - FLASH_MS, _lights);
      for (let i = 0; i < out.lights.length; i += 1) out.lights[i] = Math.max(out.lights[i], _lights[i]);
    }
    this.lastMs = view.ms;
  }

  /** How he has it in this frame, and where the picture of a motion goes from outside and over his steps. */
  private carried({ holds, own, down, moving, dt }: Readonly<KnifeFrame>, out: KnifePose): void {
    this.restArm = out.arm;
    if (out.arm > 0) this.fore.normalize().lerp(_v.copy(out.fore).normalize(), out.arm);
    this.rest.at.copy(out.at);
    this.rest.turn.copy(out.turn);
    if (out.free) {
      this.restHand.at.copy(out.wrist);
      this.restHand.turn.copy(out.palm);
    } else handOnKnife(holds[out.hold], out.at, out.turn, this.restHand.at, this.restHand.turn);
    if (dt > 0) {
      this.restSpeed.subVectors(this.restHand.at, this.restWas).divideScalar(dt).clampLength(0, 2);
      this.restWas.copy(this.restHand.at);
    }
    this.seenTurn.setFromAxisAngle(RIGHT, Math.atan2(-down.z, -down.y) * (1 - SEEN.tilts) * (1 - own));
    const share = lerp(MOVES.seen, MOVES.own, own);
    _v.copy(moving.at).multiplyScalar(share);
    if (dt > 0) {
      this.moveSpeed.subVectors(_v, this.movedWas).divideScalar(dt).clampLength(0, 2);
      this.movedWas.copy(_v);
    }
    this.seenAt.copy(SEEN.shift).multiplyScalar(1 - own).add(_v);
    this.movedTurn.setFromAxisAngle(BACK, moving.roll * share).premultiply(_q.setFromAxisAngle(RIGHT, moving.tip * share));
  }

  private toSeen(spot: Spot): void {
    spot.at.add(this.seenAt).sub(SEEN.neck).applyQuaternion(this.seenTurn).add(SEEN.neck);
    spot.turn.premultiply(this.movedTurn).premultiply(this.seenTurn);
  }

  /** Round the finger (radians a second). */
  private spinSpeed({ motion, pace }: Part, realMs: number): number {
    if (motion === "spin") return this.spun.speed * TURN;
    const { turns } = this.tracks.get(motion as Told)!;
    return ((turns.at(realMs * pace + MOMENT_MS) - turns.at(realMs * pace)) / MOMENT_MS) * 1000 * pace * TURN;
  }

  /** The left hand, where the motion has something for it. One that is only to be out of the way swings along in a run, and as the others see him it is out in the air and on the ground in a slide. */
  private leftHand(motion: Told, ms: number, { own, moving, holds }: Readonly<KnifeFrame>, { left: out, at, turn }: KnifePose): void {
    const { left } = TRICK_MOVES[motion];
    const way = this.tracks.get(motion)!.left;
    if (!left || !way || ms < left.from || ms > left.to) return;
    const { takes } = left;
    const fetches = takes !== undefined && ms > takes.nears - FETCHES.before && ms < takes.gone + FETCHES.after;
    const { goes } = moving;
    if (!fetches && !isDraw(motion) && (goes === "run" || (own < 0.5 && (goes === "air" || goes === "slide")))) return;
    way.at(ms, _left);
    this.toSeen(_left);
    const grip = fetches ? getLeftHold(holds) : null;
    const there = takes && grip ? onKnife(takes, grip, ms, at, turn, _left) : 0;
    const grips = there > 0 ? between(ms, takes!.touches, takes!.has) * (1 - between(ms, takes!.lets, takes!.opens)) : 0;
    out.weight = 1;
    out.lead = left.lead ?? 0;
    out.shut = _left.shut * (1 - grips);
    out.spread = 1 - _left.shut;
    out.grips = grips;
    out.cups = there;
    // Its own side is on the left, and ahead is more than 0.
    out.at.set(-_left.at.x, _left.at.y, -_left.at.z);
    _v.set(0, 1, 0).applyQuaternion(_left.turn);
    out.knuckles.set(-_v.x, _v.y, -_v.z);
    _v.set(-1, 0, 0).applyQuaternion(_left.turn);
    out.palm.set(-_v.x, _v.y, -_v.z);
    _v.copy(_left.fore).applyQuaternion(this.seenTurn);
    out.elbow.set(-_v.x, _v.y, -_v.z);
  }

  /** Another motion, from where the one before it is and as fast as that. */
  private begin(view: KnifeView, holds: Record<MeleeHold, HandGrip>, out: KnifePose): void {
    const { now, then, was, next, fades } = this;
    const mine = this.serial >= 0 && (view.from === "held" || view.from === "looking" || view.from === "coming") && view.doing !== "going";
    then.motion = view.doing === "looking" ? view.trick : view.doing === "coming" && !this.handed ? (view.short ? "shortDraw" : view.other ? "otherDraw" : "draw") : "held";
    then.pace = view.doing === "looking" ? view.pace : 1;
    then.startMs = view.startMs;
    then.fade = null;
    if (mine) {
      // What was due before it was over.
      this.sound(now, view.fromMs, out);
      this.at(now, view.fromMs - MOMENT_MS, holds, was[0], -MOMENT_MS);
      this.at(now, view.fromMs, holds, was[1]);
      this.at(then, then.startMs, holds, next[0]);
      this.at(then, then.startMs + MOMENT_MS, holds, next[1], MOMENT_MS);
      const fade = now.fade === fades[0] ? fades[1] : fades[0];
      measure(was, next, fade);
      fade.round = now.motion === "roll" && was[1].flat > 0.5;
      // (Home it is carried on as it was.)
      if (then.motion === "held") fade.fore.set(0, 0, 0);
      then.fade = fade;
    }
    Object.assign(now, then);
    out.softened = mine;
    this.serial = view.serial;
    this.lastMs = view.startMs - 1;
  }

  private sound({ motion, pace, fade }: Part, ms: number, out: KnifePose): void {
    if (motion === "held") {
      this.heard = 0;
      if (!fade || this.quiet || this.lastMs >= LANDS_MS || ms < LANDS_MS) return;
      out.sounds.push(CUES.clap);
      out.claps = true;
      return;
    }
    if (motion === "spin") {
      const { turns, caughtMs } = this.spun;
      const goes = Math.floor(turns + 0.75);
      if (goes > this.heard && caughtMs < 0) out.sounds.push(CUES.tick);
      this.heard = goes;
      if (caughtMs >= 0 && !this.caught) {
        out.sounds.push(CUES.tap);
        out.claps = true;
      }
      this.caught = caughtMs >= 0;
      return;
    }
    this.heard = 0;
    for (const [at, cue] of TRICK_MOVES[motion].cues) if (this.lastMs * pace < at && ms * pace >= at) out.sounds.push(cue);
  }

  /** How it is `ms` into a motion, with what is left of the one before. `off`: so far from this frame (ms). */
  private at(part: Part, ms: number, holds: Record<MeleeHold, HandGrip>, out: Shown, off = 0): void {
    const { fade, motion } = part;
    this.target(part, Math.max(0, ms), holds, out);
    // How he carries it goes on, too.
    out.hand.at.addScaledVector(motion === "held" ? this.restSpeed : this.moveSpeed, off / 1000);
    if (!fade) return;
    const s = Math.max(0, ms - part.startMs) / 1000;
    const hand = motion === "held" ? PACE.home : PACE.hand;
    out.hand.at.add(leftOf(fade.at, fade.atSpeed, hand, s, _v));
    out.hand.turn.premultiply(toTurn(leftOf(fade.turn, fade.turnSpeed, hand, s, _v), _q));
    out.spin += left(fade.spin, fade.spinSpeed, PACE.spin, s);
    out.closed = clamp(out.closed + left(fade.closed, fade.closedSpeed, PACE.fingers, s), 0, 1);
    out.points = clamp(out.points + left(fade.points, fade.pointsSpeed, PACE.fingers, s), 0, 1);
    out.hand.arm = clamp(out.hand.arm + left(fade.arm, 0, PACE.arm, s), 0, 1);
    out.hand.fore.addScaledVector(fade.fore, left(1, 0, PACE.arm, s));
    out.flat = clamp(out.flat + left(fade.flat, fade.flatSpeed, PACE.fingers, s), 0, 1);
    leftOf(fade.off, fade.offSpeed, PACE.off, s, _v);
    if (fade.round) {
      const behind = clamp(_v.x / fade.off.x, 0, 1);
      _v.y += CUT_TIPS * 4 * behind * (1 - behind);
    }
    out.off.add(_v);
    out.tilt.premultiply(toTurn(leftOf(fade.tilt, fade.tiltSpeed, PACE.off, s, _v), _q));
  }

  private target({ motion, pace }: Part, realMs: number, holds: Record<MeleeHold, HandGrip>, out: Shown): void {
    out.off.set(0, 0, 0);
    out.tilt.identity();
    out.spin = out.flat = out.closed = out.points = 0;
    if (motion === "held") {
      out.hand.at.copy(this.restHand.at);
      out.hand.turn.copy(this.restHand.turn);
      out.hand.arm = this.restArm;
      out.hand.fore.copy(this.fore);
      out.closed = 1;
      offFinger(holds, this.rest, out);
      return;
    }
    if (motion === "spin") {
      this.round(realMs, out);
      return;
    }
    const ms = realMs * pace;
    const { flies, left } = TRICK_MOVES[motion];
    const { way, turns } = this.tracks.get(motion)!;
    way.at(ms, out.hand);
    out.closed = out.hand.shut;
    out.points = out.hand.points;
    const spin = (at: number) => turns.at(at) * TURN;
    out.spin = spin(ms);
    if (flies && ms > flies.from && ms < flies.to) {
      inHand(way.at(flies.from, _hand), holds, spin(flies.from), _from);
      inHand(way.at(flies.to, _there), holds, spin(flies.to), _to);
      const t = even(ms, flies.from, flies.to);
      throughAir(t, spin(flies.from), spin(ms), spin(flies.to), _knife);
      // Thrown, or up there on its boards.
      const up = 2 * t - 1;
      _knife.at.addScaledVector(_v.fromArray(flies.goes), 1 - (flies.hangs ? up ** 4 : up * up));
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
    } else if (left?.takes && ms > left.takes.nears - LINES_UP && ms < left.takes.gone + LINES_UP) this.withLeft(motion, ms, holds, spin, out);
    this.toSeen(out.hand);
    out.hand.fore.applyQuaternion(this.seenTurn);
  }

  /** Round the finger, `ms` after that began: a moment away from this frame it is as fast as now. */
  private round(ms: number, out: Shown): void {
    const { turns, speed, wild, shut, caughtMs, ms: now } = this.spun;
    const { circle, more, trembles, often, dip, dips } = SPIN_LIVES;
    spinWay.at(wild * 1000, out.hand);
    out.closed = shut;
    out.spin = (turns + (speed * (ms - now)) / 1000) * TURN;
    const wide = (circle + more * wild) * (1 - shut);
    // The hand leans against the weight of the knife, which is on the other side of the finger.
    out.hand.at.x += Math.cos(out.spin) * wide;
    out.hand.at.y -= Math.sin(out.spin) * wide;
    const shakes = trembles * wild * wild;
    out.hand.at.x += Math.sin(out.spin * often) * shakes;
    out.hand.at.y += Math.cos(out.spin * often + 1) * shakes;
    const s = clamp((caughtMs + ms - now + SPIN_CATCH_MS) / dips, 0, 1);
    if (s > 0 && caughtMs > -SPIN_CATCH_MS) out.hand.at.y -= dip * Math.sin(Math.PI * s) ** 2;
    this.toSeen(out.hand);
    out.hand.fore.applyQuaternion(this.seenTurn);
  }

  /** The left hand has it: the right finger goes out of the ring, and comes back into it. */
  private withLeft(motion: Told, ms: number, holds: Record<MeleeHold, HandGrip>, spin: (ms: number) => number, out: Shown): void {
    const { takes } = TRICK_MOVES[motion].left!;
    const { way, left } = this.tracks.get(motion)!;
    const grip = getLeftHold(holds);
    if (!takes || !left || !grip) return;
    const { nears, frees, off, meets, through, gone } = takes;
    // The grip leans away from the palm: behind it the other hand's fingers need room.
    const lean = (knife: Spot, share: number) => turnAbout(knife, _w.copy(RING), SPINE, -takes.leans * share);
    if (ms <= frees || ms >= through) {
      lean(inHand(out.hand, holds, out.spin, _knife), between(ms, nears - LINES_UP, nears) * (1 - between(ms, gone, gone + LINES_UP)));
      offFinger(holds, _knife, out);
      return;
    }
    // Where the right hand let it go, as the left one goes, and where the right one comes for it.
    inLeft(left.at(ms, _left), grip, _knife);
    lean(inHand(way.at(frees, _there), holds, spin(frees), _from), 1);
    lean(inHand(way.at(meets, _there), holds, spin(meets), _to), 1);
    mix(_from, _knife, between(ms, off, off + LINES_UP), _knife);
    mix(_knife, _to, between(ms, meets - LINES_UP, meets), _knife);
    const away = ms < meets ? Math.max(between(ms, frees, off) * (1 - between(ms, off, off + 2 * LINES_UP)), between(ms, meets - LINES_UP, meets)) : 1 - between(ms, meets, through);
    onFinger(holds, 0, 0, _base, out.points);
    out.hand.at.addScaledVector(_v.copy(FLAT).applyQuaternion(_base.turn).applyQuaternion(out.hand.turn), takes.out * away);
    offFinger(holds, _knife, out);
  }

  private write(holds: Record<MeleeHold, HandGrip>, out: KnifePose): void {
    const { shown } = this;
    // A fist is shut only on a grip that lies in it: while the knife turns the fingers wait, or it would go through them.
    const turned = Math.abs(shown.spin - Math.round(shown.spin / TURN) * TURN);
    shown.closed *= 1 - between(turned, FITS.from, FITS.to);
    onFinger(holds, shown.closed, shown.spin, _base, shown.points);
    _v.copy(RING).applyQuaternion(_base.turn).add(_base.at).add(shown.off);
    _knife.turn.copy(shown.tilt).multiply(_base.turn);
    _knife.at.copy(RING).applyQuaternion(_knife.turn).negate().add(_v);
    out.wrist.copy(shown.hand.at);
    out.palm.copy(shown.hand.turn);
    out.at.copy(_knife.at).applyQuaternion(out.palm).add(out.wrist);
    out.turn.copy(out.palm).multiply(_knife.turn);
    out.free = out.bends = true;
    out.hold = "axleReverse";
    out.toHold = "reverse";
    out.toShare = smoothstep(shown.closed);
    out.flat = shown.flat;
    for (let i = 0; i < GRIP_JOINTS; i += 1) {
      out.fingers[i].copy(holds.axleReverse.fingers[i]).slerp(holds.point.fingers[i], shown.points).slerp(holds.reverse.fingers[i], out.toShare);
      if (shown.flat > 0) out.fingers[i].slerp(holds.roll.fingers[i], shown.flat);
    }
    // The forearm goes where the motion wants it, and the elbow that way too.
    this.fore.copy(shown.hand.fore);
    out.arm = shown.hand.arm;
    out.fore.copy(shown.hand.fore);
    // (Crossed before him it is carried with a whole arm and no word of the elbow.)
    const wants = this.now.motion === "held" ? out.arm - this.restArm : out.arm;
    if (wants > 0) {
      out.elbow.copy(out.fore);
      out.elbowShare = wants;
    }
  }
}

/** Speeds are measured over this long. */
const MOMENT_MS = 2;

type Bases = { readonly hook: THREE.Quaternion; readonly point: THREE.Quaternion; readonly hookRing: THREE.Vector3; readonly pointRing: THREE.Vector3; readonly bulge: THREE.Vector3 };
const bases = new WeakMap<object, Bases>();

/**
 * Of a body: the knife on the finger that hooks and on the one that points, with the claw where it lies in the fist. As the
 * finger straightens the ring goes along with it, by the shortest turn.
 */
function basesOf(holds: Record<MeleeHold, HandGrip>): Bases {
  let made = bases.get(holds);
  if (made) return made;
  const [hook, point, fist] = [holds.axleReverse, holds.point, holds.reverse].map((grip) => heldBy(ORIGIN, grip, createSpot()));
  const ringOf = ({ at, turn }: Spot) => RING.clone().applyQuaternion(turn).add(at);
  const axisOf = ({ turn }: Spot) => FLAT.clone().applyQuaternion(turn);
  // Round its finger to where another turn of the knife comes nearest.
  const near = (spot: Spot, wanted: THREE.Quaternion) => {
    _q.copy(spot.turn).invert().multiply(wanted);
    return spot.turn.clone().multiply(_r.setFromAxisAngle(FLAT, 2 * Math.atan2(_q.x, _q.w)));
  };
  const hookTurn = near(hook, fist.turn);
  const straightens = new THREE.Quaternion().setFromUnitVectors(axisOf(hook), axisOf(point));
  const pointTurn = near(point, straightens.multiply(hookTurn));
  const [hookRing, pointRing] = [ringOf(hook), ringOf(point)];
  // On an arc about the knuckle, not straight.
  const bulge = axisOf(hook).add(axisOf(point)).normalize().multiplyScalar(-0.13 * hookRing.distanceTo(pointRing));
  made = { hook: hookTurn, point: pointTurn, hookRing, pointRing, bulge };
  bases.set(holds, made);
  return made;
}

/** The knife in the hand's own frame: on the finger that hooks or points, or in the fist, turned so far round the finger. */
export function onFinger(holds: Record<MeleeHold, HandGrip>, closed: number, spin: number, out: Spot, points = 0): Spot {
  const { hook, point, hookRing, pointRing, bulge } = basesOf(holds);
  out.turn.copy(hook);
  _w.copy(hookRing);
  if (points > 0) {
    out.turn.slerp(point, points);
    _w.lerp(pointRing, points).addScaledVector(bulge, 4 * points * (1 - points));
  }
  if (closed > 0) {
    heldBy(ORIGIN, holds.reverse, _fist);
    // (The ring stays on the finger.)
    _w.lerp(_v.copy(RING).applyQuaternion(_fist.turn).add(_fist.at), closed);
    out.turn.slerp(_fist.turn, closed);
  }
  out.at.copy(RING).applyQuaternion(out.turn).negate().add(_w);
  if (spin !== 0) turnAbout(out, _w.copy(RING), FLAT, spin);
  return out;
}

/** ... of a hand that is there. */
function inHand(hand: Posed, holds: Record<MeleeHold, HandGrip>, spin: number, out: Spot): Spot {
  onFinger(holds, hand.shut, spin, out, hand.points);
  out.at.applyQuaternion(hand.turn).add(hand.at);
  out.turn.premultiply(hand.turn);
  return out;
}

/** ... in the left fist: that hand is told like the right one, in a mirror of its bone. */
function inLeft(hand: Spot, grip: HandGrip, out: Spot): Spot {
  _x.set(0, 1, 0).applyQuaternion(hand.turn);
  _z.set(-1, 0, 0).applyQuaternion(hand.turn);
  _y.crossVectors(_z, _x);
  _q.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
  out.turn.copy(_q).multiply(_r.copy(grip.turn).invert());
  out.at.copy(grip.wrist).applyQuaternion(out.turn).negate().add(hand.at);
  return out;
}

/** Where the left hand has the knife, and on its way there and back: `hand` comes as it is told. How far (0-1) it goes by the knife. */
function onKnife({ nears, touches, opens, gone, under }: Takes, grip: HandGrip, ms: number, at: THREE.Vector3, turn: THREE.Quaternion, hand: Spot): number {
  const there = between(ms, nears - LINES_UP, nears) * (1 - between(ms, opens, gone));
  if (there <= 0) return 0;
  _q.copy(turn).multiply(grip.turn);
  _v.set(1, 0, 0).applyQuaternion(_q);
  _w.set(0, 0, 1).applyQuaternion(_q);
  _to.at.copy(grip.wrist).applyQuaternion(turn).add(at);
  // Up to the grip out of where its palm does not look, at first from beside the other hand, and away again the same way.
  const off = 1 - between(ms, nears, touches) + between(ms, opens, gone);
  _to.at.addScaledVector(_w, -under * off);
  turnHand(_v, _w, _to.turn);
  _to.at.addScaledVector(_y.copy(ASIDE).applyQuaternion(turn), off);
  mix(hand, _to, there, hand);
  return there;
}

/** In the frame of the knife (metres): toward the blade, and to the side on which the other palm is not. */
const ASIDE: Readonly<THREE.Vector3> = new THREE.Vector3(-0.05, 0, 0.065);

/** From one to the other. `out` may be one of them. */
function mix(a: Spot, b: Spot, t: number, out: Spot): void {
  _y.lerpVectors(a.at, b.at, t);
  _r.copy(a.turn).slerp(b.turn, t);
  out.at.copy(_y);
  out.turn.copy(_r);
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
  onFinger(holds, out.closed, out.spin, _base, out.points);
  _q.copy(out.hand.turn).invert();
  out.off.copy(RING).applyQuaternion(knife.turn).add(knife.at).sub(out.hand.at).applyQuaternion(_q);
  out.off.sub(_w.copy(RING).applyQuaternion(_base.turn).add(_base.at));
  out.tilt.copy(_q).multiply(knife.turn).multiply(_r.copy(_base.turn).invert());
}

/** So often it turns on its way out. */
const LEAVES_TURNS = 1.5;
/** Out of the picture with a quick turn, first where it is and then down, and as others see it behind his hip. The hand is the gun's already. */
function leave(t: number, own: number, out: KnifePose): void {
  const gone = t * (0.6 + 0.4 * t);
  out.hand = 0;
  // Past his thigh first, and then back.
  out.at.x += lerp(0.2 * (1 - (1 - t) ** 2), 0.09 * gone, own);
  out.at.y -= lerp(0.4 * gone, 0.5 * t * t - 0.06 * t, own);
  out.at.z += lerp(0.42 * t * t, 0.14 * gone, own);
  turnAbout(out, _w.copy(BALANCE), FLAT, LEAVES_TURNS * TURN * t * (1.3 - 0.3 * t));
  out.spins = own > 0.5 ? LEAVES_TURNS * TURN / (TRICK_TIMES.goingMs / 1000) : 0;
}

/** What is left after `s` seconds of a value and its speed. */
const left = (value: number, speed: number, pace: number, s: number) => (value + (speed + pace * value) * s) * Math.exp(-pace * s);
export const leftOf = (value: THREE.Vector3, speed: THREE.Vector3, pace: number, s: number, out: THREE.Vector3) =>
  out.copy(value).multiplyScalar(1 + pace * s).addScaledVector(speed, s).multiplyScalar(Math.exp(-pace * s));

const PER_SECOND = 1000 / MOMENT_MS;
type Two = readonly [Shown, Shown];
const speedOf = (was: Two, next: Two, key: "spin" | "closed" | "points" | "flat") => (was[1][key] - was[0][key] - next[1][key] + next[0][key]) * PER_SECOND;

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
  out.arm = at.hand.arm - begins.hand.arm;
  out.fore.subVectors(at.hand.fore, begins.hand.fore);
  for (const key of ["closed", "points", "flat"] as const) {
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
  (window as unknown as { __trick: (trick: TimedTrickId) => void }).__trick = (trick) => { nextLook.trick = trick; };
}
