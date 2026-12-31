import * as THREE from "three";
import { createEased, easeTowards, setEased, smoothstep } from "../../anim/ease";
import type { PunchCue } from "../../anim/punch";
import { type ArmChain, palmQuaternion, resetArmStretch, solveArmIK } from "./arm-ik";
import type { ShownHand } from "./fist-ways";
import { HandTurn } from "./hand-turn";
import { bringShoulder } from "./shoulder-reach";
import type { StanceSkeleton } from "./weapon-stance";

/**
 * Empty hands are fists, and they stay up: both before his chin, the left one ahead, the elbows down before the ribs.
 * It is one and the same place for himself and for the others, once from his eye and once from his shoulders, so what he
 * does with his legs and his chest does not take the fists out of the picture. A punch starts and ends there
 * (`punch-hand.ts`), a hand on an edge is laid over it (`Parkour.placeFreeArms`).
 *
 * Flat out they pump with the free arms of the body motion or of the clip: as others see it these have them, before his own
 * eyes their beat goes on at the lower edge of the picture. In a slide the right hand is on the ground.
 *
 * With nobody near they do something of their own (`show`, `fist-ways.ts`): it takes the place of the guard by its share,
 * and all the rest of this stays as it is.
 *
 * In a frame: `undo` first of all, `place` once body or clip have the arms. It keeps to the time it is given.
 */
const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

type Spot = readonly [out: number, up: number, ahead: number];
/** The wrists of the left and the right one: from his eye, along the way he looks (metres on the 1.80 m body). */
const OWN: readonly [Spot, Spot] = [[0.16, -0.145, 0.4], [0.135, -0.145, 0.345]];
/** The same as others see it, from the middle between his shoulders. */
const SEEN: readonly [Spot, Spot] = [[0.1, 0.05, 0.36], [0.115, 0.045, 0.245]];
/** Flat out before his own eyes: the middle of the beat, and how far a fist goes up and ahead from there. */
const DASH: Spot = [0.17, -0.225, 0.36];
const PUMP = { up: 0.075, ahead: 0.09, in: 0.035 };
/** How far a free hand is ahead of its shoulder in the middle of its swing, and to each end (metres). */
const SWINGS = { middle: 0.12, half: 0.24 };
/** At a jog so much of the beat is in the fists (metres), and of what the steps do to a held thing. */
const JOG_BEAT = 0.014;
const STEPS = 1.3;
/** In the air they are further apart, and hang back a little (metres, for each m/s, at most, seconds). */
const AIR = { wide: 0.035, up: 0.012, share: 0.005, most: 0.03, seconds: 0.07 };
/** The one that does not strike: back to the chin, or out ahead of a flying one and then in under the ribs. */
const COVERS: Spot = [-0.03, 0.035, -0.05];
const SIGHTS: Spot = [-0.04, 0.05, 0.12];
const TUCKED: Spot = [0.03, -0.09, -0.1];
/** Out of the way of an arm that comes across with a knife: down before the ribs. Half the time (seconds). */
const CLEARED: Spot = [0.05, -0.15, -0.09];
const CLEARS_SECONDS = 0.022;
/** The knuckles and the palm (0 to the other hand, 90 down), and where the elbow points. Seen by himself they lean in a little more. */
const KNUCKLES: Spot = [-0.24, 0.58, 0.78];
const PALM = 56 * DEG;
const ELBOW: Spot = [0.42, -0.9, -0.1];
const ELBOW_SEEN: Spot = [0.2, -0.96, 0.2];
/** The same as numbers, for the moves that start and end there. */
export const FIST_GUARD = { own: OWN, knuckles: KNUCKLES, palm: [-Math.cos(PALM), -Math.sin(PALM), 0] as Spot, elbow: ELBOW };
/**
 * A move of the fists is told from his eye. As others see it: from between his shoulders so much higher and nearer, further
 * ahead by its lead, for they see a whole arm. The shoulder comes ahead for it as in a punch, and down before his own eyes (metres).
 */
const SHOW_SEEN = { up: 0.165, ahead: -0.06, lead: 0.14 };
const SHOW_SHOULDER = { own: 0.19, seen: 0.1, down: 0.1 };
/** When a gun takes the arms out of it the shoulder goes home in this time (seconds). */
const SHOULDER_HOME = 0.12;
/** A hand that is told exactly where to be takes its elbow round at most this fast: near the shoulder it would flip (radians a second). */
const ELBOW_TURNS = 40;
/** So much of a look up and down the others see in the fists. */
const LOOK_SEEN = 0.45;
/** No straighter than this share of the arm. */
const MOST_REACH = 0.95;
/** Into a slide, and back up from the ground; into a run and out of it (half the time, seconds). */
const SLIDE_SECONDS = 0.075;
const RISES_SECONDS = 0.13;
const RUN_SECONDS = 0.05;
/** On Classic: from a gun to the fists, and back; and half the time from one view to the other (seconds). On New `Parkour.keepHands` brings the hands over. */
const HAND_OVER_SECONDS = 0.18;
const VIEW_SECONDS = 0.06;
const BREATHS_PER_SECOND = 0.42;
const BREATH = 0.0035;

/** Whose fists they are, in this frame. */
export type GuardBody = {
  /** His own eye, and the turn of his view. */
  readonly eye: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  yaw: number;
  pitch: number;
  /** 0-1: seen by himself. `clips`: they have the body (Classic), and nobody has eased that. */
  own: number;
  clips: boolean;
  /** What the steps do to a held thing: right, up, ahead (metres). */
  readonly step: THREE.Vector3;
  /** 0-1: in a run flat out. */
  dash: number;
  sliding: boolean;
  inAir: boolean;
  verticalSpeed: number;
  /** 0-1: the right arm comes across his chest. */
  clears: number;
  nowMs: number;
  dt: number;
  scale: number;
};
/**
 * Where something else wants the hands (left, right). `exact`: with the weight 1 a hand is there to the millimetre, from his
 * eye in the frame of his view for himself and for the others, in metres of the world, and nothing of the guard is added:
 * no step, no breath, no beat, no slide. Without it (the fists) that goes on under it.
 */
export type HandsShown = { readonly hands: readonly [ShownHand, ShownHand]; readonly exact?: boolean };

/** Reused: whoever asks for the fists fills it in every frame. */
export const createGuardBody = (): GuardBody => ({
  eye: new THREE.Vector3(), turn: new THREE.Quaternion(), yaw: 0, pitch: 0, own: 1, clips: false, step: new THREE.Vector3(),
  dash: 0, sliding: false, inAir: false, verticalSpeed: 0, clears: 0, nowMs: 0, dt: 0, scale: 1,
});

type Kept = {
  /** The bones before anything was laid over them, and as a gun and as the fists last had them. */
  readonly turns: THREE.Quaternion[];
  readonly gun: THREE.Quaternion[];
  readonly fist: THREE.Quaternion[];
  /** Bone by bone from the hold to the fists and back. A fist that cracks its fingers turns on meanwhile, past half a turn from the hold too. */
  readonly toFist: HandTurn[];
  readonly toGun: HandTurn[];
  written: boolean;
  readonly twist: ArmChain["twist"];
  /** Where the shoulder belongs, and how far ahead of it it was last (in the frame of his aim). */
  readonly rest: THREE.Vector3;
  readonly lead: THREE.Vector3;
  moved: ArmChain | null;
  /** Which way the elbow of an exact hand went in the last frame, in the frame of his view. */
  readonly bent: THREE.Vector3;
  bends: boolean;
};
const createTurns = () => [0, 1, 2, 3].map(() => new THREE.Quaternion());
const createWays = () => [0, 1, 2, 3].map(() => new HandTurn());
const createKept = (): Kept => ({
  toFist: createWays(), toGun: createWays(),
  turns: createTurns(), gun: createTurns(), fist: createTurns(), written: false,
  twist: { last: Number.NaN, strained: 0, roll: 0, rate: new Float32Array(1) },
  rest: new THREE.Vector3(), lead: new THREE.Vector3(), moved: null, bent: new THREE.Vector3(), bends: false,
});

const UP = new THREE.Vector3(0, 1, 0);
const _middle = new THREE.Vector3();
const _joint = new THREE.Vector3();
const _seenTurn = new THREE.Quaternion();
const _pitch = new THREE.Quaternion();
const _spot = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _seen = new THREE.Vector3();
const PLACES = [_wrist, _seen] as const;
const _way = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _hand = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _pole = new THREE.Vector3();
const _aside = new THREE.Vector3();
const _size = new THREE.Vector3();
const _parent = new THREE.Quaternion();
const RIGHT = new THREE.Vector3(1, 0, 0);

export class GuardHands {
  /** 0-1, left and right: shut. The one on the ground in a slide is open. */
  readonly closed: [number, number] = [1, 1];
  /** What they do besides standing there. Null: nothing ever. */
  show: HandsShown | null = null;
  /** 1 to 0: this much of the way home is left for shoulders that a gun took out of a move. */
  private leadLeft = 0;
  private readonly kept: readonly [Kept, Kept] = [createKept(), createKept()];
  private skeleton: StanceSkeleton | null = null;
  /** 1 to 0: this much of the hold on the gun is still on the arms. */
  private fromGun = 0;
  /** ... or of the fists, once a gun has them. */
  private fromFists = 0;
  private readonly seen = createEased();
  private readonly slides = createEased();
  private readonly runs = createEased();
  private readonly air = createEased();
  private readonly hangs = createEased();
  private readonly clears = createEased();

  /**
   * Before the clips or the motion write the arms: as they left them. A clip writes only what changes in it, so on Classic
   * the fists would be taken for its own arms. `written`: the motion has them already in this frame, and all of them.
   */
  undo(written = false): void {
    const { skeleton } = this;
    if (written) for (const kept of this.kept) kept.written = false;
    for (const kept of this.kept) {
      if (!kept.moved) continue;
      kept.moved.upper.position.copy(kept.rest);
      resetArmStretch(kept.moved);
      kept.moved = null;
    }
    if (!skeleton) return;
    for (let i = 0; i < 2; i += 1) {
      const kept = this.kept[i];
      const chain = i === 0 ? skeleton.left : skeleton.right;
      if (kept.written && chain) for (let n = 0; n < BONES; n += 1) boneOf(chain, n).quaternion.copy(kept.turns[n]);
      kept.written = false;
    }
  }

  /** Another body, or back to the menu. */
  reset(): void {
    this.undo();
    this.skeleton = null;
    for (const one of this.kept) {
      one.twist.last = Number.NaN;
      one.bends = false;
      one.lead.set(0, 0, 0);
    }
    this.leadLeft = 0;
    for (const one of [this.slides, this.runs, this.air, this.hangs, this.clears]) setEased(one, 0);
    this.fromGun = this.fromFists = 0;
  }

  /**
   * In place of `place` while a gun has the hands, before the arms go to it. A move it cut had the shoulders ahead: without
   * this they are home in one frame, and the elbows jump. `turn`: of his view.
   */
  leave(skeleton: StanceSkeleton, turn: THREE.Quaternion, dt: number): void {
    if (this.leadLeft <= 0) return;
    this.leadLeft = Math.max(0, this.leadLeft - dt / SHOULDER_HOME);
    const share = smoothstep(this.leadLeft);
    for (let i = 0; i < 2; i += 1) {
      const chain = i === 0 ? skeleton.left : skeleton.right;
      const kept = this.kept[i];
      if (!chain?.upper.parent || share <= 0) continue;
      kept.rest.copy(chain.upper.position);
      kept.moved = chain;
      chain.upper.parent.matrixWorld.decompose(_joint, _parent, _size);
      _way.copy(kept.lead).multiplyScalar(share / _size.x).applyQuaternion(turn).applyQuaternion(_parent.invert());
      chain.upper.position.add(_way);
      chain.upper.updateMatrixWorld(true);
    }
  }

  /** On Classic, once a gun has the arms: they come to it out of the fists, and it is from there that they go up again. */
  giveToGun(skeleton: StanceSkeleton, dt: number): void {
    this.skeleton = skeleton;
    this.fromFists = Math.max(0, this.fromFists - dt / HAND_OVER_SECONDS);
    const stays = smoothstep(this.fromFists);
    for (let i = 0; i < 2; i += 1) {
      const chain = i === 0 ? skeleton.left : skeleton.right;
      const kept = this.kept[i];
      if (!chain) continue;
      kept.written = stays > 0;
      for (let n = 0; n < BONES; n += 1) {
        const { quaternion } = boneOf(chain, n);
        kept.turns[n].copy(quaternion);
        if (stays > 0) kept.toGun[n].turn(quaternion, kept.fist[n], stays);
        kept.toFist[n].begin();
        kept.gun[n].copy(quaternion);
      }
      if (stays > 0) boneOf(chain, 0).updateMatrixWorld(true);
    }
    this.fromGun = 1;
  }

  /** On Classic, once the knife has the right arm: it comes to it out of the hold on the gun, and it is from there that a gun takes it over. */
  keepRight({ right }: StanceSkeleton): void {
    if (!right) return;
    const kept = this.kept[1];
    const stays = smoothstep(this.fromGun);
    for (let n = 0; n < BONES; n += 1) {
      const { quaternion } = boneOf(right, n);
      if (stays > 0) kept.toFist[n].turn(quaternion, kept.gun[n], stays);
      kept.toGun[n].begin();
      kept.fist[n].copy(quaternion);
    }
    if (stays > 0) boneOf(right, 0).updateMatrixWorld(true);
  }

  /** Both fists to their places, over the arms as they are (`wants` 0-1: by how much, and `wantsRight` where that hand has a knife). Their matrices have to be current, and are when this returns. */
  place(skeleton: StanceSkeleton, cue: Readonly<PunchCue>, body: Readonly<GuardBody>, wants = cue.fists, wantsRight = wants): void {
    const { left, right } = skeleton;
    const { dt } = body;
    if (body.clips && this.fromFists === 1) easeTowards(this.seen, body.own, VIEW_SECONDS, dt);
    else setEased(this.seen, body.own);
    const own = clamp(this.seen.value, 0, 1);
    easeTowards(this.slides, body.sliding ? 1 : 0, body.sliding ? SLIDE_SECONDS : RISES_SECONDS, dt);
    easeTowards(this.runs, body.dash, RUN_SECONDS, dt);
    const { show } = this;
    this.closed[0] = show ? show.hands[0].shut : 1;
    this.closed[1] = (1 - smoothstep(this.slides.value)) * (show ? show.hands[1].shut : 1);
    this.fromGun = Math.max(0, this.fromGun - dt / HAND_OVER_SECONDS);
    easeTowards(this.air, body.inAir ? 1 : 0, AIR.seconds, dt);
    easeTowards(this.hangs, body.inAir ? clamp(-body.verticalSpeed * AIR.share, -AIR.most, AIR.most) : 0, AIR.seconds, dt);
    easeTowards(this.clears, body.clears, CLEARS_SECONDS, dt);
    if (!left || !right || wants <= 0) {
      for (const one of this.kept) {
        one.twist.last = Number.NaN;
        one.bends = false;
      }
      return;
    }
    this.skeleton = skeleton;
    _middle.setFromMatrixPosition(left.upper.matrixWorld).add(_joint.setFromMatrixPosition(right.upper.matrixWorld)).multiplyScalar(0.5);
    _seenTurn.setFromAxisAngle(UP, body.yaw).multiply(_pitch.setFromAxisAngle(RIGHT, body.pitch * LOOK_SEEN));
    // Flat out the others see the free arms themselves.
    const share = wants * (1 - clamp(this.runs.value, 0, 1) * (1 - own));
    this.fromFists = this.leadLeft = 1;
    this.one(left, 0, cue, body, share, wants);
    if (wantsRight > 0) this.one(right, 1, cue, body, wantsRight * (share / wants) * (1 - smoothstep(this.slides.value)), wantsRight);
    else {
      this.kept[1].twist.last = Number.NaN;
      this.kept[1].written = false;
    }
  }

  private one(chain: ArmChain, i: 0 | 1, cue: Readonly<PunchCue>, body: Readonly<GuardBody>, share: number, wants: number): void {
    const kept = this.kept[i];
    const told = this.show && this.show.hands[i].weight > 1e-3 ? this.show.hands[i] : null;
    const exact = told && this.show?.exact ? told : null;
    const whole = exact?.weight ?? 0;
    // Flat out, too, the others see it where it is told to be.
    if (exact) share = lerp(share, wants, whole);
    if (share < 1e-3 && this.fromGun === 0) {
      kept.twist.last = Number.NaN;
      return;
    }
    for (let n = 0; n < BONES; n += 1) kept.turns[n].copy(boneOf(chain, n).quaternion);
    kept.written = true;
    const { step, scale } = body;
    const shown = exact ? null : told;
    const guards = 1 - (shown?.weight ?? 0);
    const own = clamp(this.seen.value, 0, 1);
    const dash = clamp(this.runs.value, 0, 1);
    const side = i === 0 ? -1 : 1;
    // How far its free arm has swung, -1 behind to 1 ahead.
    chain.hand.updateWorldMatrix(true, false);
    _joint.setFromMatrixPosition(chain.upper.matrixWorld);
    _way.setFromMatrixPosition(chain.hand.matrixWorld).sub(_joint);
    const ahead = -Math.sin(body.yaw) * _way.x - Math.cos(body.yaw) * _way.z;
    const beat = clamp((ahead / scale - SWINGS.middle) / SWINGS.half, -1, 1);
    const apart = AIR.wide * this.air.value;
    const breath = BREATH * Math.sin((body.nowMs / 1000) * BREATHS_PER_SECOND * Math.PI * 2 + i);

    // As he sees it, from his eye.
    const spot = OWN[i];
    _wrist.set(
      side * lerp(spot[0] + apart, DASH[0] - PUMP.in * beat, dash),
      lerp(spot[1] + AIR.up * this.air.value, DASH[1] + PUMP.up * beat, dash),
      -lerp(spot[2], DASH[2] + PUMP.ahead * beat, dash),
    );
    // ... and as the others do, from between his shoulders.
    const place = SEEN[i];
    _seen.set(side * (place[0] + apart), place[1] + AIR.up * this.air.value, -place[2]);
    if (shown) {
      const { at, lead } = shown;
      _spot.set(side * at.x, at.y, -at.z);
      _wrist.lerp(_spot, 1 - guards);
      _spot.y += SHOW_SEEN.up;
      _spot.z -= SHOW_SEEN.ahead + SHOW_SEEN.lead * lead;
      _seen.lerp(_spot, 1 - guards);
    }
    for (const at of PLACES) {
      at.x += step.x * STEPS;
      at.y += step.y * STEPS + this.hangs.value + breath * guards;
      at.z -= step.z * STEPS + JOG_BEAT * beat * (1 - dash) * guards;
      if (i === 0) add(at, CLEARED, side, clamp(this.clears.value, 0, 1));
      if (i === cue.other) {
        add(at, COVERS, side, cue.pulled * (1 - cue.legs));
        add(at, SIGHTS, side, cue.reach);
        add(at, TUCKED, side, cue.pulled * cue.legs);
      }
    }
    _wrist.multiplyScalar(scale).applyQuaternion(body.turn).add(body.eye);
    _seen.multiplyScalar(scale).applyQuaternion(_seenTurn).add(_middle);
    _wrist.lerpVectors(_seen, _wrist, own);
    if (exact) _wrist.lerp(toWorld(exact.at, side, body.turn).add(body.eye), whole);
    this.bring(chain, i, told, body, own, share);
    _wrist.sub(_joint).clampLength(0, (chain.foreOffset + chain.handOffset) * scale * MOST_REACH).add(_joint);

    _turn.copy(_seenTurn).slerp(body.turn, own);
    _spot.set(side * KNUCKLES[0], KNUCKLES[1], -KNUCKLES[2]).normalize();
    _palm.set(-side * Math.cos(PALM), -Math.sin(PALM), 0);
    _pole.set(side * lerp(ELBOW_SEEN[0], ELBOW[0], own), lerp(ELBOW_SEEN[1], ELBOW[1], own), -lerp(ELBOW_SEEN[2], ELBOW[2], own));
    if (shown) {
      turnTo(_spot, shown.knuckles, side, 1 - guards);
      turnTo(_palm, shown.palm, side, 1 - guards);
      turnTo(_pole, shown.elbow, side, 1 - guards);
    }
    _spot.applyQuaternion(_turn);
    _palm.applyQuaternion(_turn);
    _pole.applyQuaternion(_turn);
    if (exact) {
      _spot.lerp(toWorld(exact.knuckles, side, body.turn), whole);
      _palm.lerp(toWorld(exact.palm, side, body.turn), whole);
      _pole.normalize().lerp(toWorld(exact.elbow, side, body.turn), whole);
      followElbow(kept, body);
    } else kept.bends = false;
    if (!palmQuaternion(chain, _spot, _palm, _hand)) return;
    const { twist } = chain;
    chain.twist = kept.twist;
    if (share >= 1e-3) solveArmIK(chain, _wrist, _hand, _pole, share);
    chain.twist = twist;
    const stays = smoothstep(this.fromGun);
    for (let n = 0; n < BONES; n += 1) {
      const { quaternion } = boneOf(chain, n);
      if (stays > 0) kept.toFist[n].turn(quaternion, kept.gun[n], stays);
      kept.toGun[n].begin();
      kept.fist[n].copy(quaternion);
    }
    if (stays > 0) boneOf(chain, 0).updateMatrixWorld(true);
  }

  /** The shoulder ahead for what the arm is too short for: moves `_joint` along. */
  private bring(chain: ArmChain, i: 0 | 1, shown: ShownHand | null, body: Readonly<GuardBody>, own: number, share: number): void {
    const kept = this.kept[i];
    const lead = shown ? shown.lead * shown.weight * share : 0;
    kept.lead.set(0, 0, 0);
    if (lead < 1e-3) return;
    kept.rest.copy(chain.upper.position);
    kept.moved = chain;
    _aside.set(Math.cos(body.yaw), 0, -Math.sin(body.yaw));
    const most = lerp(SHOW_SHOULDER.seen, SHOW_SHOULDER.own, own) * lead * body.scale;
    bringShoulder(chain, _aside, i === 0 ? 1 : -1, _wrist, most, SHOW_SHOULDER.down * own * lead * body.scale, own);
    _way.setFromMatrixPosition(chain.upper.matrixWorld);
    kept.lead.subVectors(_way, _joint).applyQuaternion(_parent.copy(body.turn).invert());
    _joint.copy(_way);
  }
}

/** `_pole`, square to the arm from `_joint` to `_wrist`, and no further round it than an elbow gets in this frame. */
function followElbow(kept: Kept, { turn, dt }: Readonly<GuardBody>): void {
  _way.subVectors(_wrist, _joint).normalize();
  _aside.copy(_pole).addScaledVector(_way, -_pole.dot(_way));
  if (_aside.lengthSq() < 1e-6) return;
  _pole.copy(_aside.normalize());
  _aside.copy(kept.bent).applyQuaternion(turn);
  _aside.addScaledVector(_way, -_aside.dot(_way));
  if (kept.bends && _aside.lengthSq() > 1e-3) {
    _aside.normalize();
    const goes = Math.atan2(_told.crossVectors(_aside, _pole).dot(_way), _aside.dot(_pole));
    const most = ELBOW_TURNS * dt;
    if (Math.abs(goes) > most) _pole.copy(_aside).applyAxisAngle(_way, clamp(goes, -most, most));
  }
  kept.bent.copy(_pole).applyQuaternion(_parent.copy(turn).invert());
  kept.bends = true;
}

/** From one way it points to another, by a share: `to` is told out to the hand's own side, up and ahead. */
function turnTo(from: THREE.Vector3, to: THREE.Vector3, side: number, share: number): void {
  from.x += (side * to.x - from.x) * share;
  from.y += (to.y - from.y) * share;
  from.z += (-to.z - from.z) * share;
}

/** Out to the hand's own side, up and ahead of his view: the same way in the world. */
function toWorld({ x, y, z }: THREE.Vector3, side: number, view: THREE.Quaternion): THREE.Vector3 {
  return _told.set(side * x, y, -z).applyQuaternion(view);
}
const _told = new THREE.Vector3();

function add(at: THREE.Vector3, [out, up, ahead]: Spot, side: number, share: number): void {
  at.x += side * out * share;
  at.y += up * share;
  at.z -= ahead * share;
}

/** The collarbone and the three bones of an arm. */
const BONES = 4;
function boneOf({ upper, fore, hand }: ArmChain, n: number): THREE.Object3D {
  return n === 0 ? upper.parent ?? upper : n === 1 ? upper : n === 2 ? fore : hand;
}
