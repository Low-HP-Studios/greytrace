import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import type { KnifeCount, KnifeView } from "../../melee/knife-state";
import type { MeleeView } from "../../melee/melee";
import type { MeleeRow } from "../../melee/melee-data";
import { GRIP_JOINTS, type HandGrip } from "../../weapons/grips";
import { type MeleeHold, type MeleeLook, type MeleeRest, readLights } from "../../weapons/melee-looks";
import { normalizeBoneName } from "../CharacterModel";
import { type ArmChain, resetArmStretch, solveArmIK } from "./arm-ik";
import { createKnifePose, type KnifeFrame, type KnifePose, spinKnife, turnTo } from "./knife-pose";
import { ClawStrikes } from "./claw-strikes";
import { KnifeFan } from "./knife-fan";
import { KnifeFlow } from "./knife-flow";
import { KnifeShow } from "./knife-show";
import { KnifeStrikes, type KnifeTrail } from "./knife-strikes";
import { handOnKnife, type MeleeModel } from "./melee-model";
import type { RibRoom } from "./rib-room";
import { bringShoulder } from "./shoulder-reach";
import { TrickShow } from "./trick-show";
import { applyStanceArmIK, beginStanceFrame, createGunHandTargets, getChestFrame, type StanceSkeleton } from "./weapon-stance";

/**
 * Puts the knife into the right hand. It works out how the knife is carried in this frame (at its place in the picture,
 * and from outside beside the ribs, alive with the steps), lets the strikes (knife-strikes.ts) or the show (knife-show.ts)
 * go on from there, softens whatever was cut short, and puts arm, fingers and knife where that leads. The left arm stays
 * the free arm of the body motion.
 *
 * In a frame: `undo` first of all, `take` after the free arms are placed and before `Parkour.keepHands`, or `leave` before
 * the arms go to a gun, `draw` when every bone is where it stays. The knife is drawn in the hand as that turned out, so the two never come apart.
 */
const { clamp, lerp } = THREE.MathUtils;

/** A knife that is chosen, and everything of it that is on the graphics card (scene/use-melee-knife.ts). */
export type LoadedKnife = {
  look: MeleeLook;
  model: MeleeModel;
  trail: KnifeTrail;
};

/** Whose hand it is, in this frame. */
export type KnifeBody = {
  /** The holds of this body and its places before his own eyes. */
  holds: Record<MeleeHold, HandGrip>;
  rest: Record<MeleeHold, MeleeRest>;
  /** What is going on: the knife's state, the strike under way, and what its bars count. */
  doing: KnifeView;
  strike: MeleeView;
  row: Readonly<MeleeRow>;
  count: KnifeCount;
  /** Of the game; and seconds since the last frame, 0 in a still one. */
  nowMs: number;
  dt: number;
  /** His own eye, and the turn of his aim before the picture nods. */
  readonly eye: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  firstPerson: boolean;
  /** 0-1: seen by himself. */
  own: number;
  /** What the steps do to a held thing: right, up, ahead (metres). */
  readonly step: THREE.Vector3;
  /** V goes over softly in `own`, and not in one frame. */
  softView: boolean;
  sprints: boolean;
  /** Over the ground, 0 in the air; and up, 0 on the ground (m/s). */
  speed: number;
  verticalSpeed: number;
  /** 0-1: down in a crouch or a slide. */
  low: number;
  /** 0-1: drawn up over an edge. */
  tuck: number;
  /** 0-1: he is right at a wall, where a gun would stand up. */
  atWall: number;
  scale: number;
};

/** Reused: whoever asks for the hand fills it in every frame. */
export const createKnifeBody = (): KnifeBody => ({
  // Never read before they are filled in.
  ...({} as Pick<KnifeBody, "holds" | "rest" | "doing" | "strike" | "row" | "count">),
  nowMs: 0, dt: 0, eye: new THREE.Vector3(), turn: new THREE.Quaternion(), firstPerson: true, own: 1, softView: true, step: new THREE.Vector3(),
  sprints: false, speed: 0, verticalSpeed: 0, low: 0, tuck: 0, atWall: 0, scale: 1,
});

/** As others see it, a knife that is put away is gone after this. */
const GONE_OUTSIDE_MS = 90;
/** How long what was cut short is still mixed in (seconds). */
const SOFT = { striking: 0.06, going: 0.1, held: 0.12, coming: 0.1, looking: 0.16, away: 0.1 } satisfies Record<KnifeView["doing"], number>;
const STILL_SEEN_MS = 100;
/**
 * A karambit goes over from one motion into the next one with its speed (`KnifeFlow`): how fast it takes over (a second), and
 * how long fingers and elbow take (seconds).
 */
const FLOWS: Partial<Record<KnifeView["doing"], { pace: number; seconds: number }>> = {
  striking: { pace: 62, seconds: 0.08 }, held: { pace: 21, seconds: 0.2 }, looking: { pace: 30, seconds: 0.14 },
};
/** The right wrist this far out is about to cross his chest, and does after so much more (metres). */
const CROSSES = { from: 0.1, over: 0.15 };
/** On Classic V changes the view in one frame. */
const VIEW_SECONDS = 0.24;

/** Before his own eyes: so much of the steps, and where a sprint takes it (metres, radians). */
const OWN_STEP = 1.8;
const OWN_STEP_ROLL = 5;
const OWN_SPRINT = { right: 0.015, up: -0.03, back: 0.035, tip: 0.32, roll: -0.12 };
/** It hangs back in a jump and a fall (metres for each m/s, at most). */
/** Half the time it takes into a sprint and to a pace, and where an arm swings as in a run (seconds, m/s). */
const PACE = { seconds: 0.09, jog: 5.6 };
const AIR = { share: 0.006, most: 0.035, seconds: 0.05 };
/** The shoulder as far as in a punch (`MOST_SHOULDER` in punch-hand.ts), and down (metres). */
const SHOULDER = { own: 0.5, seen: 0.1, down: 0.06 };
/** When a gun takes the hand out of a strike the shoulder goes home in this time (seconds). */
const SHOULDER_HOME = 0.12;

/** As others see it, from the chest: left, up, ahead (metres). The wrist, and the ways the blade and its spine look. */
const SEEN = {
  wrist: [-0.2, -0.27, 0.2],
  blade: [0.22, 0.8, 0.56],
  spine: [-0.5, 0.35, -0.8],
  /** Down on his legs it is higher, or the knee has it. */
  low: [-0.17, -0.13, 0.27],
  /** Over an edge his chest hangs over his knees: beside it, and the blade ahead of him. */
  tuck: { wrist: [-0.27, -0.08, 0.13], blade: [-0.25, 0.92, 0.3] },
  /** At a wall it is nearer and straight up. */
  atWall: { wrist: [-0.24, -0.24, 0.1], blade: [0.1, 0.98, 0.12] },
  /** In a run the arm swings as an empty one: this much of it, and how far the blade rocks with it (radians for each metre). */
  swing: 0.75,
  /** ... clear of his hip and his thigh (metres), and the blade does not lean to him then. */
  clear: 0.025,
  runs: [0, 0.78, 0.62],
  rock: 1.1,
} as const;

/**
 * A knife in the reverse hold is before his face in both views, the claw toward the crosshair: his one fierce stance. From
 * outside the same place a little further in, and not all of a look up or down (metres, shares).
 */
const STANCE = {
  shift: [0.035, -0.06, 0.045], tilts: 0.5, neck: [0.1, -0.2, 0.05],
  /** At a wall, over an edge, and down on his legs: nearer to him, and lower or higher. */
  atWall: [0.03, -0.05, 0.13], tuck: [0.03, 0.04, 0.1], low: [0, 0.02, 0.03],
} as const;

/** How thick his legs are at hip, knee and foot, and what of the knife may not come nearer: places along it, and how thick it is there (metres). */
const LEG = { hip: 0.095, knee: 0.07, foot: 0.045, up: 0.7, ahead: 0.6, seconds: 0.02, pace: 5, places: [[0, 0.02], [0.07, 0.012], [0.15, 0.006]] } as const;
/** Down into a crouch it is up before his knees are. */
const LOW_AHEAD = 2;

const toFixed = (out: THREE.Vector3, from: readonly [number, number, number]) => out.fromArray(from);

type Shown = {
  /** The wrist and the hand, and the knife in the hand. */
  readonly wrist: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  readonly inHand: THREE.Vector3;
  readonly inHandTurn: THREE.Quaternion;
  readonly fingers: THREE.Quaternion[];
  readonly elbow: THREE.Vector3;
  hand: number;
  shoulder: number;
  real: number;
  ring: number;
  elbowShare: number;
  arm: number;
  readonly fore: THREE.Vector3;
};
const createShown = (): Shown => ({
  wrist: new THREE.Vector3(), quat: new THREE.Quaternion(), inHand: new THREE.Vector3(), inHandTurn: new THREE.Quaternion(),
  fingers: Array.from({ length: GRIP_JOINTS }, () => new THREE.Quaternion()), elbow: new THREE.Vector3(),
  hand: 0, shoulder: 0, real: 0, ring: 0, elbowShare: 0, arm: 0, fore: new THREE.Vector3(),
});
const EVEN = ["hand", "shoulder", "real", "ring", "elbowShare", "arm"] as const;

const RIGHT = new THREE.Vector3(1, 0, 0);
const BACK = new THREE.Vector3(0, 0, 1);
const _back = new THREE.Quaternion();
const _chest = new THREE.Vector3();
const _chestTurn = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _size = new THREE.Vector3();
const _seenAt = new THREE.Vector3();
const _seenTurn = new THREE.Quaternion();
const _knifeAt = new THREE.Vector3();
const _knifeTurn = new THREE.Quaternion();
const _right = new THREE.Vector3();
const _joint = new THREE.Vector3();
const _need = new THREE.Vector3();
const _leg = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _bend = new THREE.Vector3();

export class KnifeHand {
  /** 0-1: the right hand and the knife are drawn where they really are. */
  away = 0;
  /** 0-1: his shoulder came so far ahead that the sleeve goes out of the picture. */
  sleeve = 0;
  readonly fingers: { readonly fingers: readonly THREE.Quaternion[]; share: number };
  /** What the last `pose` came to, for tests. */
  readonly out: KnifePose = createKnifePose();
  readonly strikes = new KnifeStrikes();
  readonly claws = new ClawStrikes();
  readonly show = new KnifeShow();
  readonly tricks = new TrickShow();
  readonly fan = new KnifeFan();
  /** 0-1: a strike has the arm across his chest, or soon will: the left fist goes down out of its way (`GuardBody.clears`). */
  crosses = 0;

  private readonly frame: KnifeFrame;
  private readonly shown: Shown = createShown();
  /** What was shown when the motion changed, and how much of the way from there is done. */
  private readonly was: Shown = createShown();
  private t = 1;
  private readonly flow = new KnifeFlow();
  /** In this change the flow has the hand and the knife. */
  private flows = false;
  private before: KnifeView["doing"] = "away";
  /**
   * What the knife was off by when the motion changed. It turns on meanwhile: mixed with one that stands still it would flip
   * over past half a turn.
   */
  private measures = false;
  private readonly freeOff = new THREE.Quaternion();
  /** In a draw, and when only the view changed, the one in the hand is mixed that way too. */
  private spins = false;
  private readonly offAt = new THREE.Vector3();
  private readonly offTurn = new THREE.Quaternion();
  private seconds = 0.1;
  private serial = -1;
  private firstPerson = true;
  /** The knife as it was drawn last, in the frame of his aim, and when its motion changed. */
  private readonly drawnAt = new THREE.Vector3();
  private readonly drawnTurn = new THREE.Quaternion();
  private drawnMs = Number.NEGATIVE_INFINITY;
  private readonly fromAt = new THREE.Vector3();
  private readonly fromTurn = new THREE.Quaternion();
  private readonly air = createEased();
  private readonly sprint = createEased();
  private readonly pace = createEased();
  private readonly targets = createGunHandTargets();
  private rightOnly: StanceSkeleton | null = null;
  private skeleton: StanceSkeleton | null = null;
  /** The twist of this arm is counted apart: `Parkour` starts its own from the clip in every frame. */
  private readonly twist: ArmChain["twist"] = { last: Number.NaN, strained: 0, roll: 0, rate: new Float32Array(1) };
  private readonly upperRest = new THREE.Vector3();
  private moved: ArmChain | null = null;
  /** Where a strike had his shoulder in the last frame, in the frame of his aim, and whether it had it at all. */
  private readonly joint = new THREE.Vector3();
  private led = false;
  /** How far that was from where a gun has it, how much of the way home is left (1 to 0), and the sleeve then. */
  private readonly lead = new THREE.Vector3();
  private leadLeft = 0;
  private sleeveWas = 0;
  /** The streak that is in the world now. */
  private trail: KnifeTrail | null = null;
  private readonly elbow = new THREE.Vector3();
  /** What his legs push it away by now. */
  private readonly push = new THREE.Vector3();
  /** From one joint to the next, and how thick there. */
  private legs: (readonly [THREE.Object3D, THREE.Object3D, number, number])[] = [];

  constructor() {
    this.fingers = { fingers: this.shown.fingers, share: 0 };
    this.frame = {
      look: null as unknown as MeleeLook, rest: null as unknown as KnifeFrame["rest"], holds: null as unknown as KnifeFrame["holds"], down: new THREE.Vector3(0, -1, 0), speed: 0, nowMs: 0, dt: 0, own: 1, aim: new THREE.Vector3(), meets: "none",
      shoulder: new THREE.Vector3(), arm: 0.5,
    };
  }

  /** Before anything of a new frame reads the arm: as long again as it is. */
  undo(): void {
    if (!this.moved) return;
    this.moved.upper.position.copy(this.upperRest);
    resetArmStretch(this.moved);
    this.moved = null;
  }

  /** Another body, or back to the menu. */
  reset(): void {
    this.undo();
    this.strikes.reset();
    this.claws.reset();
    this.flow.stop();
    this.before = "away";
    this.show.reset();
    this.tricks.reset();
    this.fan.reset();
    this.shown.hand = this.fingers.share = this.away = this.sleeve = this.crosses = 0;
    this.t = 1;
    this.serial = -1;
    this.push.set(0, 0, 0);
    this.twist.last = Number.NaN;
    this.led = false;
    this.leadLeft = 0;
    this.trail?.clear();
    this.trail = null;
    for (const one of [this.air, this.sprint, this.pace]) setEased(one, 0);
  }

  /** `pose`, and the arm goes after it. */
  take(knife: LoadedKnife, body: Readonly<KnifeBody>, skeleton: StanceSkeleton, ribs: RibRoom | null): void {
    this.pose(knife, body, skeleton);
    if (body.firstPerson) ribs?.reset();
    this.solve(body, body.firstPerson ? null : ribs);
  }

  /**
   * In place of `take` while a gun has the hands, before the arms go to it. A strike it cut had the shoulder far ahead:
   * without this it is home in one frame, and `Parkour.keepHands` starts from a place the arm does not reach any more.
   */
  leave({ right: chain }: StanceSkeleton, body: Readonly<KnifeBody>): void {
    if (!chain) return;
    if (this.led) {
      _back.copy(body.turn).invert();
      this.lead.setFromMatrixPosition(chain.upper.matrixWorld).sub(body.eye).applyQuaternion(_back).sub(this.joint).negate();
      this.leadLeft = 1;
      this.sleeveWas = this.sleeve;
      this.led = false;
    }
    this.sleeve = 0;
    if (this.leadLeft <= 0) return;
    this.upperRest.copy(chain.upper.position);
    this.moved = chain;
    this.goHome(chain, body);
    this.sleeve = this.sleeveWas * smoothstep(this.leadLeft);
  }

  /** The knife in the hand as it was last drawn there. */
  private readonly lastInHand = new THREE.Vector3();
  private readonly lastInHandTurn = new THREE.Quaternion();

  private keepJoint({ upper }: ArmChain, { eye, turn }: Readonly<KnifeBody>): void {
    this.joint.setFromMatrixPosition(upper.matrixWorld).sub(eye).applyQuaternion(_r.copy(turn).invert());
  }

  /** What is left of a shoulder that was ahead. */
  private goHome({ upper }: ArmChain, body: Readonly<KnifeBody>): void {
    if (this.leadLeft <= 0 || !upper.parent) return;
    this.leadLeft = Math.max(0, this.leadLeft - body.dt / SHOULDER_HOME);
    moveShoulder({ upper }, _v.copy(this.lead).multiplyScalar(smoothstep(this.leadLeft)).applyQuaternion(body.turn));
  }

  /** Works out this frame. `skeleton`: its arms and chest as the body motion or the clip has them. */
  pose({ look }: LoadedKnife, body: Readonly<KnifeBody>, skeleton: StanceSkeleton): void {
    const { frame, out, was } = this;
    const { holds, rest, doing: view, strike, row, count, nowMs, dt } = body;
    const { right } = skeleton;
    if (!rest || !right) return;
    if (this.skeleton !== skeleton) {
      this.skeleton = skeleton;
      this.rightOnly = { ...skeleton, left: null };
      const bones = new Map<string, THREE.Object3D>();
      skeleton.model.traverse((one) => bones.set(normalizeBoneName(one.name), one));
      this.legs = ["Right", "Left"].flatMap((side) => {
        const [hip, knee, foot] = [bones.get(`${side}UpLeg`), bones.get(`${side}Leg`), bones.get(`${side}Foot`)];
        return hip && knee && foot ? [[hip, knee, LEG.hip, LEG.knee] as const, [knee, foot, LEG.knee, LEG.foot] as const] : [];
      });
    }
    _back.copy(body.turn).invert();
    frame.look = look;
    frame.rest = rest;
    frame.holds = holds;
    frame.down.set(0, -1, 0).applyQuaternion(_back);
    frame.speed = Math.hypot(body.speed, body.verticalSpeed);
    frame.nowMs = nowMs;
    frame.dt = dt;
    frame.own = body.own;
    frame.aim.subVectors(strike.aim, body.eye).applyQuaternion(_back);
    frame.meets = strike.meets;
    right.hand.updateWorldMatrix(true, false);
    right.hand.matrixWorld.decompose(_w, _q, _size);
    frame.shoulder.setFromMatrixPosition(right.upper.matrixWorld).sub(body.eye).applyQuaternion(_back);
    frame.arm = (right.foreOffset + right.handOffset) * _size.x;
    easeTowards(this.air, clamp(-body.verticalSpeed * AIR.share, -AIR.most, AIR.most), AIR.seconds, dt);
    easeTowards(this.sprint, body.sprints ? 1 : 0, PACE.seconds, dt);
    easeTowards(this.pace, clamp(body.speed / PACE.jog, 0, 1), PACE.seconds, dt);

    Object.assign(out, RESTING);
    const carried = out.hold = out.toHold = look.carried;
    out.elbow.set(0.35, -0.9, 0);
    out.sounds.length = 0;
    readLights(look.light, count.hits(nowMs), count.sinceKill(nowMs), out.lights);
    if (carried === "reverse") this.stand(body, out);
    else this.carry(holds.fist, body, skeleton, right, out);
    if (view.doing === "striking") (carried === "reverse" ? this.claws : this.strikes).pose(strike, row, frame, out);
    else if (view.doing === "away") {
      out.shown = false;
      out.hand = 0;
    } else (carried === "reverse" ? this.tricks : this.show).pose(view, frame, out);

    let begins = 0;
    if (view.serial !== this.serial || body.firstPerson !== this.firstPerson) {
      const turned = view.serial === this.serial;
      const flows = carried === "reverse" && !turned && FLOWS[this.before] ? FLOWS[view.doing] : undefined;
      this.before = view.doing;
      if (turned ? !body.softView : !out.softened) {
        keep(this.shown, was);
        this.fromAt.copy(this.drawnAt);
        this.fromTurn.copy(this.drawnTurn);
        // Gone and here again at once is no other knife.
        this.t = nowMs - this.drawnMs > STILL_SEEN_MS ? 1 : 0;
        this.seconds = turned ? VIEW_SECONDS : SOFT[view.doing];
        this.measures = true;
        this.spins = turned || view.doing === "coming";
        this.flows = flows !== undefined;
        if (flows) {
          begins = flows.pace;
          this.seconds = flows.seconds;
        }
      }
      this.serial = view.serial;
      this.firstPerson = body.firstPerson;
    }
    this.t = Math.min(1, this.t + dt / this.seconds);
    this.mix(look, holds, out);
    if (carried === "reverse") {
      if (view.doing === "going" || view.doing === "away" || (this.t < 1 && !this.flows)) this.flow.stop();
      this.flow.step(this.shown, begins, dt);
    }
    if (body.own < 1 && out.shown) this.keepOffLegs(body);
    else this.push.set(0, 0, 0);
    this.fingers.share = this.shown.hand;
    this.crosses = carried === "reverse" ? smoothstep((CROSSES.from - this.shown.wrist.x) / CROSSES.over) * this.shown.hand * out.arm : 0;
    if (look.fan) this.fan.step(this.shown.inHandTurn, out.grown, out.claps, out.opens, nowMs, dt);
    // (Drawn into the picture only by his own eyes.)
    this.away = this.shown.real * body.own;
  }

  /**
   * From outside: a knee that comes up in a step, a crouch or over an edge pushes the knife and its hand ahead of it. His
   * own eyes see neither the one nor the other there.
   */
  private keepOffLegs({ eye, own, scale, dt }: Readonly<KnifeBody>): void {
    const { shown } = this;
    _need.set(0, 0, 0);
    for (const [top, foot, wide, narrow] of this.legs) {
      foot.updateWorldMatrix(true, false);
      _joint.setFromMatrixPosition(top.matrixWorld).sub(eye).applyQuaternion(_back);
      _leg.setFromMatrixPosition(foot.matrixWorld).sub(eye).applyQuaternion(_back).sub(_joint);
      for (const [along, thick] of LEG.places) {
        // In the hand, or on its own where the hand has let go of it.
        if (shown.hand > 0) _v.copy(BACK).multiplyScalar(along).applyQuaternion(shown.inHandTurn).add(shown.inHand).applyQuaternion(shown.quat).add(shown.wrist);
        else _v.copy(BACK).multiplyScalar(along).applyQuaternion(_knifeTurn).add(_knifeAt);
        _v.sub(_joint).add(_need);
        const t = clamp(_v.dot(_leg) / _leg.lengthSq(), 0, 1);
        _v.addScaledVector(_leg, -t);
        const clear = lerp(wide, narrow, t) * scale + thick;
        const lacks = clear * clear - _v.lengthSq();
        if (lacks <= 0) continue;
        // Out of it on the side it is on, and up along the leg's front where it lies near the middle.
        _w.copy(this.frame.down).multiplyScalar(-1).addScaledVector(BACK, -LEG.ahead);
        _w.addScaledVector(_leg, -_w.dot(_leg) / _leg.lengthSq()).normalize();
        _w.multiplyScalar(LEG.up).addScaledVector(_v, 1 / clear).normalize();
        const goes = _v.dot(_w);
        _need.addScaledVector(_w, Math.sqrt(goes * goes + lacks) - goes);
      }
    }
    // Quickly, but never in one frame: a leg can come up on either side of it.
    _need.sub(this.push).multiplyScalar(1 - Math.exp(-dt / LEG.seconds)).clampLength(0, LEG.pace * dt);
    this.push.add(_need);
    shown.wrist.addScaledVector(this.push, 1 - own);
    _knifeAt.addScaledVector(this.push, 1 - own);
  }

  /** The hand on the knife, the knife in the hand, and what is left of the motion before. */
  private mix(look: MeleeLook, holds: Record<MeleeHold, HandGrip>, out: KnifePose): void {
    const { shown, was } = this;
    const from = holds[out.hold];
    const to = holds[out.toHold];
    const goes = out.hold === out.toHold ? 0 : clamp(out.toShare, 0, 1);
    handOnKnife(from, out.at, out.turn, shown.wrist, shown.quat);
    if (out.free) {
      shown.wrist.copy(out.wrist);
      shown.quat.copy(out.palm);
    } else if (goes > 0) {
      handOnKnife(to, out.at, out.turn, _v, _q);
      shown.wrist.lerp(_v, goes);
      shown.quat.slerp(_q, goes);
    }
    for (let i = 0; i < GRIP_JOINTS; i += 1) {
      shown.fingers[i].copy(from.fingers[i]).slerp(to.fingers[i], goes);
      if (out.flat > 0) shown.fingers[i].slerp(holds.roll.fingers[i], out.flat);
    }
    spinKnife(look, out.at, out.turn, out.spin, _knifeAt, _knifeTurn);
    _q.copy(shown.quat).invert();
    shown.inHand.subVectors(_knifeAt, shown.wrist).applyQuaternion(_q);
    shown.inHandTurn.copy(_q).multiply(_knifeTurn);
    shown.elbow.copy(out.elbow);
    shown.fore.copy(out.fore);
    for (const key of EVEN) shown[key] = out[key];
    if (this.t >= 1) return;
    const left = 1 - smoothstep(this.t);
    if (this.measures) {
      this.offAt.subVectors(was.inHand, shown.inHand);
      this.offTurn.copy(shown.inHandTurn).invert().premultiply(was.inHandTurn);
      this.freeOff.copy(_knifeTurn).invert().premultiply(this.fromTurn);
      this.measures = false;
    }
    if (this.flows) {
      for (let i = 0; i < GRIP_JOINTS; i += 1) shown.fingers[i].slerp(was.fingers[i], left);
      shown.elbow.lerp(was.elbow, left);
      shown.fore.lerp(was.fore, left);
    } else if (was.hand > 0) {
      // A hand that lets go of it leaves from where it had it.
      const stays = shown.hand > 0 ? left : 1;
      shown.wrist.lerp(was.wrist, stays);
      shown.quat.slerp(was.quat, stays);
      if (this.spins) {
        shown.inHand.addScaledVector(this.offAt, stays);
        shown.inHandTurn.premultiply(_q.identity().slerp(this.offTurn, stays));
      } else {
        shown.inHand.lerp(was.inHand, stays);
        shown.inHandTurn.slerp(was.inHandTurn, stays);
      }
      for (let i = 0; i < GRIP_JOINTS; i += 1) shown.fingers[i].slerp(was.fingers[i], stays);
      shown.elbow.lerp(was.elbow, stays);
      shown.fore.lerp(was.fore, stays);
    }
    for (const key of EVEN) shown[key] = lerp(shown[key], was[key], left);
    _knifeAt.lerp(this.fromAt, left);
    _knifeTurn.premultiply(_q.identity().slerp(this.freeOff, left));
  }

  /** At its place before his own eyes, alive with the steps. */
  private carryOwn({ at, blade, spine }: MeleeRest, { step }: Readonly<KnifeBody>, out: KnifePose): void {
    const sprint = this.sprint.value;
    const low = this.air.value;
    out.at.fromArray(at);
    turnTo(blade, spine, out.turn);
    out.at.x += step.x * OWN_STEP + OWN_SPRINT.right * sprint;
    out.at.y += step.y * OWN_STEP + OWN_SPRINT.up * sprint + low;
    out.at.z += -step.z * OWN_STEP + OWN_SPRINT.back * sprint;
    // The tip comes back in a sprint, and the fist rolls with the steps.
    out.turn.premultiply(_q.setFromAxisAngle(RIGHT, OWN_SPRINT.tip * sprint + step.y * OWN_STEP_ROLL * 1.5 - low * 2));
    out.turn.premultiply(_q.setFromAxisAngle(BACK, OWN_SPRINT.roll * sprint - step.x * OWN_STEP_ROLL * 2));
  }

  /** The stance with a knife in the reverse hold, the same from outside. */
  private stand(body: Readonly<KnifeBody>, out: KnifePose): void {
    this.carryOwn(this.frame.rest.reverse, body, out);
    const seen = 1 - body.own;
    if (seen <= 0) return;
    const { down } = this.frame;
    out.at.addScaledVector(toFixed(_v, STANCE.shift), seen);
    out.at.addScaledVector(toFixed(_v, STANCE.low), seen * body.low);
    out.at.addScaledVector(toFixed(_v, STANCE.tuck), seen * body.tuck);
    out.at.addScaledVector(toFixed(_v, STANCE.atWall), seen * body.atWall);
    // Back by a share of his look up or down, about his neck: his fists stay before his chin.
    _q.setFromAxisAngle(RIGHT, Math.atan2(-down.z, -down.y) * (1 - STANCE.tilts) * seen);
    toFixed(_v, STANCE.neck);
    out.at.sub(_v).applyQuaternion(_q).add(_v).multiplyScalar(lerp(1, body.scale, seen));
    out.turn.premultiply(_q);
  }

  /** How it is carried in this very frame, in the frame of his aim. */
  private carry(hold: HandGrip, body: Readonly<KnifeBody>, skeleton: StanceSkeleton, right: ArmChain, out: KnifePose): void {
    const { own, scale } = body;
    const sprint = this.sprint.value;
    const low = this.air.value;
    this.carryOwn(this.frame.rest.fist, body, out);
    if (own >= 1) return;

    if (!getChestFrame(skeleton, _chest, _chestTurn)) return;
    const { atWall } = body;
    const down = smoothstep(clamp(body.low * LOW_AHEAD, 0, 1));
    toFixed(_v, SEEN.wrist).lerp(toFixed(_w, SEEN.low), down).lerp(toFixed(_w, SEEN.tuck.wrist), body.tuck).lerp(toFixed(_w, SEEN.atWall.wrist), atWall).multiplyScalar(scale);
    // Where an empty hand would be now, from the chest.
    _w.setFromMatrixPosition(right.hand.matrixWorld).sub(_chest).applyQuaternion(_q.copy(_chestTurn).invert());
    const swing = SEEN.swing * smoothstep(this.pace.value * 0.5 + 0.5 * sprint) * (1 - atWall) * (1 - Math.max(down, body.tuck));
    const rocks = clamp(_w.z / scale, -0.3, 0.4) * SEEN.rock * swing;
    _v.lerp(_w, swing);
    _v.x -= SEEN.clear * scale * Math.max(swing, down);
    turnTo(
      mixed(mixed(mixed(SEEN.blade, SEEN.runs, swing, _bladeWay), SEEN.tuck.blade, body.tuck, _bladeWay), SEEN.atWall.blade, atWall, _bladeWay), SEEN.spine, _seenTurn,
    );
    _seenTurn.premultiply(_q.setFromAxisAngle(RIGHT, rocks));
    // From the wrist to the middle of the grip.
    _seenAt.copy(hold.wrist).applyQuaternion(_seenTurn).negate().add(_v);
    _seenAt.y += low;
    _seenAt.applyQuaternion(_chestTurn).add(_chest).sub(body.eye).applyQuaternion(_back);
    _seenTurn.premultiply(_chestTurn).premultiply(_back);
    out.at.lerpVectors(_seenAt, out.at, own);
    out.turn.slerpQuaternions(_seenTurn, _r.copy(out.turn), own);
  }

  /** The arm after it, over whatever it does now. `ribs`: from outside it stays clear of them. */
  private solve(body: Readonly<KnifeBody>, ribs: RibRoom | null): void {
    const { shown, targets, rightOnly } = this;
    const chain = this.skeleton?.right;
    this.sleeve = 0;
    this.led = false;
    if (!chain || !rightOnly || shown.hand <= 0) {
      this.twist.last = Number.NaN;
      return;
    }
    targets.rightWrist.copy(shown.wrist).applyQuaternion(body.turn).add(body.eye);
    targets.rightQuat.copy(body.turn).multiply(shown.quat);
    _right.copy(RIGHT).applyQuaternion(body.turn).setY(0).normalize();
    this.upperRest.copy(chain.upper.position);
    this.moved = chain;
    this.goHome(chain, body);
    // (`frame.arm` is both of them in the world.)
    const size = this.frame.arm / (chain.foreOffset + chain.handOffset);
    const [upper, fore] = [chain.foreOffset * size, chain.handOffset * size];
    const lays = shown.arm * body.own;
    if (lays > 0) {
      // Where he sees it come from; the shoulder is as near to its own place as that lets it be.
      this.elbow.copy(shown.fore).normalize().applyQuaternion(body.turn).multiplyScalar(fore).add(targets.rightWrist);
      _v.setFromMatrixPosition(chain.upper.matrixWorld).sub(this.elbow);
      _v.multiplyScalar((upper / Math.max(_v.length(), 1e-3) - 1) * lays);
      moveShoulder(chain, _v);
      this.sleeve = smoothstep(lays * 2);
      this.led = true;
    }
    if (shown.shoulder * (1 - lays) > 0) {
      const most = lerp(SHOULDER.seen, SHOULDER.own, body.own) * shown.shoulder * (1 - lays) * body.scale;
      const sleeve = bringShoulder(chain, _right, -1, targets.rightWrist, most, SHOULDER.down * body.own * shown.shoulder * (1 - lays), body.own) ?? 0;
      this.sleeve = Math.max(this.sleeve, sleeve);
      this.led = true;
    }
    if (this.led) this.keepJoint(chain, body);
    const { twist } = chain;
    chain.twist = this.twist;
    beginStanceFrame(body.dt);
    applyStanceArmIK(rightOnly, "pistol", targets, shown.hand, 0, 0, undefined, ribs);
    if (shown.elbowShare > 0) {
      // From where the elbow is to where the motion wants it.
      _v.setFromMatrixPosition(chain.upper.matrixWorld);
      _bend.setFromMatrixPosition(chain.fore.matrixWorld).sub(_v);
      _w.setFromMatrixPosition(chain.hand.matrixWorld).sub(_v).normalize();
      _bend.addScaledVector(_w, -_bend.dot(_w)).normalize();
      _pole.copy(shown.elbow).normalize().applyQuaternion(body.turn);
      if (lays > 0) {
        _joint.subVectors(this.elbow, _v);
        _joint.addScaledVector(_w, -_joint.dot(_w)).normalize();
        _pole.lerp(_joint, body.own);
      }
      _pole.lerpVectors(_bend, _pole, shown.elbowShare);
      // (The collarbone has swung already. Again, and the elbow jumps as soon as there is any share at all.)
      solveArmIK(chain, targets.rightWrist, targets.rightQuat, _pole, shown.hand, 0, this.frame.look.carried !== "reverse");
    }
    // (`Parkour.keepHands` goes by his eye in first person, and from outside by the shoulder as the collarbone has it by now.)
    if (this.led && !body.firstPerson) this.keepJoint(chain, body);
    chain.twist = twist;
  }

  /**
   * Last of all: the knife is in the hand as that turned out, or on its own way. `visible`: he is drawn at all. Also without
   * a knife in the picture, with the time of the frame (`nowMs`): the streak has to end.
   */
  draw({ look, model, trail }: LoadedKnife, body: Readonly<KnifeBody>, visible: boolean): void {
    const { shown, out } = this;
    const { root } = model;
    const chain = this.skeleton?.right;
    root.visible = visible && out.shown && chain !== undefined;
    // From outside a karambit goes with the hand the gun has taken, by its ring, and is gone before that has the grip:
    // on a way of its own it would hang in the air beside him.
    // (Before the first play there is no state to ask: only a knife that is drawn has one.)
    const goes = root.visible && look.carried === "reverse" && body.doing.doing === "going" && body.own < 0.5 && body.softView;
    if (goes && body.doing.ms > GONE_OUTSIDE_MS) root.visible = false;
    if (root.visible && chain) {
      root.position.copy(_knifeAt).applyQuaternion(body.turn).add(body.eye);
      root.quaternion.copy(body.turn).multiply(_knifeTurn);
      // On Classic the hand is at the gun in one frame: the knife goes without it.
      if (shown.hand > 0 && (body.softView || body.doing.doing !== "going")) {
        // A hand that is only on its way to it does not have it yet.
        chain.hand.updateWorldMatrix(true, false);
        chain.hand.matrixWorld.decompose(_v, _q, _size);
        root.position.lerp(_w.copy(shown.inHand).applyQuaternion(_q).add(_v), shown.hand);
        root.quaternion.slerp(_r.copy(_q).multiply(shown.inHandTurn), shown.hand);
      }
      if (look.carried === "reverse") {
        chain.hand.updateWorldMatrix(true, false);
        chain.hand.matrixWorld.decompose(_v, _q, _size);
        if (goes) {
          root.position.copy(this.lastInHand).applyQuaternion(_q).add(_v);
          root.quaternion.copy(_q).multiply(this.lastInHandTurn);
        } else if (body.doing.doing !== "going") {
          _r.copy(_q).invert();
          this.lastInHand.subVectors(root.position, _v).applyQuaternion(_r);
          this.lastInHandTurn.copy(_r).multiply(root.quaternion);
        }
      }
      root.updateMatrixWorld(true);
      _back.copy(body.turn).invert();
      this.drawnAt.subVectors(root.position, body.eye).applyQuaternion(_back);
      this.drawnMs = body.nowMs;
      this.drawnTurn.copy(_back).multiply(root.quaternion);
      model.ring.rotation.y = shown.ring;
      model.light(out.lights);
      if (look.fan) model.fan(this.fan.opening);
    }
    this.trail = trail;
    if (body.strike) trail.step(body.strike, model, root.visible, body.nowMs);
  }
}

/** By a way in the world. */
function moveShoulder({ upper }: Pick<ArmChain, "upper">, by: THREE.Vector3): void {
  if (!upper.parent) return;
  upper.parent.matrixWorld.decompose(_w, _q, _size);
  upper.position.add(by.multiplyScalar(1 / _size.x).applyQuaternion(_q.invert()));
  upper.updateMatrixWorld(true);
}

const _bladeWay: [number, number, number] = [0, 0, 0];
function mixed(a: readonly [number, number, number], b: readonly [number, number, number], t: number, out: [number, number, number]) {
  for (let i = 0; i < 3; i += 1) out[i] = lerp(a[i], b[i], t);
  return out;
}

const RESTING = {
  toShare: 0, spin: 0, free: false, ring: 0, hand: 1, shown: true, shoulder: 0, real: 0, elbowShare: 0, arm: 0, flat: 0, grown: 0, claps: false, opens: 0, softened: false,
} as const;

function keep(from: Shown, to: Shown): void {
  to.wrist.copy(from.wrist);
  to.quat.copy(from.quat);
  to.inHand.copy(from.inHand);
  to.inHandTurn.copy(from.inHandTurn);
  to.elbow.copy(from.elbow);
  to.fore.copy(from.fore);
  for (let i = 0; i < GRIP_JOINTS; i += 1) to.fingers[i].copy(from.fingers[i]);
  for (const key of EVEN) to[key] = from[key];
}
