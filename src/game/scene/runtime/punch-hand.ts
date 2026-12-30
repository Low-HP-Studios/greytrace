import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { PunchBeat, rollOf, wayOf } from "../../anim/punch";
import type { GunPlace, RunKind } from "../../anim/run-carry";
import type { MeleeView } from "../../melee/melee";
import type { MeleeRow } from "../../melee/melee-data";
import { type ArmChain, palmQuaternion, resetArmStretch, solveArmIK } from "./arm-ik";
import { HandTurn } from "./hand-turn";
import type { StanceSkeleton } from "./weapon-stance";

/**
 * The fist of a punch: drawn back, out to the place the rules hit (`MeleeView.aim`), and home to
 * wherever the arm is by then: its hold on the gun, the guard, or a free arm. It runs after everything
 * else has placed the arms and starts and ends on what they did, so nothing jumps. The trunk's share
 * is `anim/punch.ts`; both go by the same `PunchBeat`.
 */
const DEG = Math.PI / 180;
const { lerp } = THREE.MathUtils;

/** From the wrist to the front of a fist (metres on the 1.80 m body). */
const WRIST_TO_FRONT = 0.1;
/** So much of the turn from the forearm to the way of the blow is the wrist's. */
const KNUCKLES_AHEAD = 0.5;
/** Straighter than this the elbow would lock. */
const STRAIGHT = 0.965;
/**
 * What the arm still lacks the shoulder goes ahead, most of all before his own eyes, where his head
 * cannot go along (metres). It is under and beside the picture there.
 */
const MOST_SHOULDER = { punch: { own: 0.5, seen: 0.1 }, flying: { own: 0.66, seen: 0.16 } };
/** ... and down there, so that the arm comes into the picture from below and not from beside it (metres). */
const OWN_SHOULDER_DOWN = { punch: 0.06, flying: 0.13 };
/** The big one as he sees it himself: from the upper right into the picture, its elbow under it. */
const OWN_FLYING = { back: [0.1, 0.13, 0.06] as Way, bulge: [0.05, 0.04, 0] as Way, elbow: [0.55, -0.7] as const };
/** The further ahead the shoulder comes the lower and the more to the side, or he would look along his sleeve. */
const OWN_SHOULDER_ASIDE = { down: 1.35, out: 0.5 };
const SLEEVE_BY = 0.3;
/** At the air he sees his arm go out as far as it is long, not to the end of the reach (metres from the eye). */
const OWN_AIR = { punch: 0.72, flying: 0.86 };

/** Out to the side of the fist, up, and ahead along the aim (metres). */
type Way = readonly [out: number, up: number, ahead: number];
type Path = {
  /** Where the fist is drawn back to: from its home, or from the shoulder. */
  back: Way;
  fromShoulder: boolean;
  /** How far the way out and the way home go round. */
  bulge: Way;
  round: Way;
  /** At the air: on through it. */
  through: Way;
  /** The palm: 0 inward, 90 down (degrees); as it sets off and as it lands. */
  palm: readonly [number, number];
  /** Where the elbow points: out and up, as it sets off and as it lands. */
  elbow: readonly [number, number, number, number];
};
const BARE: Path = {
  back: [0.02, -0.02, -0.08], fromShoulder: false, bulge: [0.03, 0.01, 0], round: [-0.01, -0.06, 0], through: [-0.09, -0.05, 0.03],
  palm: [2, 64], elbow: [0.35, -0.9, 0.3, -0.95],
};
/** Out from under the gun, past its side, and home round it from below. */
const BESIDE_GUN: Path = {
  back: [0.055, -0.03, -0.13], fromShoulder: false, bulge: [0.05, -0.01, 0], round: [0.09, -0.07, 0], through: [-0.05, -0.05, 0.03],
  palm: [-55, 58], elbow: [0.5, -0.85, 0.35, -0.93],
};
/** From behind the ear over the top. */
const OVERHAND: Path = {
  back: [0.17, 0.15, -0.16], fromShoulder: true, bulge: [0.09, 0.17, 0], round: [0.02, -0.1, 0], through: [-0.16, -0.16, 0.03],
  palm: [20, 84], elbow: [0.95, 0.3, 0.9, 0.05],
};
const OVERHAND_BESIDE_GUN: Path = {
  back: [0.2, 0.05, -0.08], fromShoulder: true, bulge: [0.08, 0.1, 0], round: [0.1, -0.08, 0], through: [-0.1, -0.1, 0.03],
  palm: [-20, 78], elbow: [0.8, -0.35, 0.85, -0.3],
};
const pathOf = ({ kind, armed }: MeleeView): Path => (kind === "flying" ? (armed ? OVERHAND_BESIDE_GUN : OVERHAND) : armed ? BESIDE_GUN : BARE);

/** What it struck pushes it back this far, and it shakes there (metres, ms). */
const PUSHED_BACK = 0.016;
const PUSH_MS = 22;
const SHAKE = 0.007;
const SHAKE_MS = 26;
const SHAKE_EVERY_MS = 41;
const THROUGH_MS = 42;
/** The flying one is heavier. */
const HEAVY_BLOW = 1.7;
/** The arm of a punch that another one overtook, or that was gone at once, gets home in this time (seconds). */
const LEFT_SECONDS = 0.12;
/** The place it goes to may move by itself: it is followed over about this time (seconds). */
const AIM_SECONDS = 0.012;
/** ... and at most this fast (m/s): after V the way of the fist is another one. */
const AIM_PACE = 7;

/** A gun out of the way of the left fist: to the right, drawn in, its muzzle up and out. As he sees it, and from outside. */
const place = (right: number, up: number, ahead: number, yaw: number, pitch: number, roll: number): GunPlace => ({ right, up, ahead, yaw, pitch, roll });
const ASIDE: Record<RunKind, { own: GunPlace; seen: GunPlace }> = {
  long: { own: place(0.045, -0.02, -0.05, -9, 9, -12), seen: place(0.03, -0.03, -0.05, -20, 15, -12) },
  heavy: { own: place(0.035, -0.02, -0.04, -6, 5, -8), seen: place(0.02, -0.01, -0.04, -11, 4, -8) },
  pistol: { own: place(0.075, -0.03, -0.06, -13, 15, -14), seen: place(0.04, 0, -0.1, -24, 22, -12) },
};
const FLYING_ASIDE = 1.25;
/** A blow is felt in the gun too (metres, ms). */
const GUN_JOLT = 0.014;
const GUN_JOLT_MS = 45;

/** The view nods at a landing: to its side and up (shares of `MELEE.viewPush`), there and back in about this time (ms). */
const PUSH_VIEW_MS = 34;

type Arm = {
  /** Local turns of the collarbone and the three arm bones, as last shown. */
  readonly shown: THREE.Quaternion[];
  /** 1 to 0: this much of them is still on the bones after their punch was gone. */
  left: number;
  /** `away` and `closed` as they were then. */
  wasOut: number;
  wasClosed: number;
  serial: number;
  out: number;
  readonly turn: HandTurn;
  readonly twist: ArmChain["twist"];
};
const createArm = (): Arm => ({
  shown: [0, 1, 2, 3].map(() => new THREE.Quaternion()), left: 0, wasOut: 0, wasClosed: 0, serial: -1, out: 0, turn: new HandTurn(),
  twist: { last: Number.NaN, strained: 0, roll: 0, rate: new Float32Array(1) },
});

/** Whose fist it is. */
export type PunchBody = {
  /** His own eye, and the way he looks (radians). */
  eye: THREE.Vector3;
  yaw: number;
  pitch: number;
  /** 0-1: seen by himself. */
  own: number;
};

const _home = new THREE.Vector3();
const _homeQuat = new THREE.Quaternion();
const _size = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _way = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _to = new THREE.Vector3();
const _back = new THREE.Vector3();
const _at = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _fore = new THREE.Vector3();
const _fist = new THREE.Quaternion();
const _parent = new THREE.Quaternion();
const _shift = new THREE.Vector3();
const _before = [0, 1, 2, 3].map(() => new THREE.Quaternion());
const _now = new THREE.Quaternion();

export class PunchHand {
  /** 0-1, left and right: this hand is where the punch has it, not where it was; and how far its fist is closed. */
  readonly away: [number, number] = [0, 0];
  readonly closed: [number, number] = [0, 0];
  /** 0-1: his own shoulder came far ahead for it, and the sleeve before his eyes goes out of the picture. */
  sleeve = 0;
  private readonly beat = new PunchBeat();
  private readonly arms: readonly [Arm, Arm] = [createArm(), createArm()];
  /** From the eye to where the fist goes, followed softly. */
  private readonly aim = new THREE.Vector3();
  private fresh = false;
  private readonly rests = [new THREE.Vector3(), new THREE.Vector3()] as const;
  private readonly moved: [ArmChain | null, ArmChain | null] = [null, null];

  /** Before anything of a new frame reads the arms: both as long again as they are. */
  undo(): void {
    const { moved, rests } = this;
    for (let i = 0; i < 2; i += 1) {
      const chain = moved[i];
      if (!chain) continue;
      chain.upper.position.copy(rests[i]);
      resetArmStretch(chain);
      moved[i] = null;
    }
  }

  /** Another body, or back to the menu. */
  reset(): void {
    this.undo();
    for (const arm of this.arms) {
      arm.left = arm.out = 0;
      arm.serial = -1;
    }
    this.away.fill(0);
    this.closed.fill(0);
  }

  /** After the arms are placed. `dt` 0 in a still step. */
  place(skeleton: StanceSkeleton, view: MeleeView, row: Readonly<MeleeRow>, body: Readonly<PunchBody>, dt: number): void {
    const { beat, arms, away } = this;
    beat.read(view, row);
    this.sleeve = 0;
    for (let i = 0; i < 2; i += 1) {
      const arm = arms[i];
      const chain = i === 0 ? skeleton.left : skeleton.right;
      const strikes = view.active && (view.hand === "left") === (i === 0);
      const { serial } = arm;
      if (arm.serial !== (strikes ? view.serial : -1)) {
        // What is left of its punch goes home from where the arm is.
        if (serial >= 0) {
          arm.left = 1;
          arm.wasOut = away[i];
          arm.wasClosed = this.closed[i];
        }
        arm.serial = strikes ? view.serial : -1;
        arm.turn.begin();
        if (strikes && chain) {
          arm.twist.last = chain.twist.last;
          arm.twist.strained = arm.twist.roll = 0;
          this.fresh = true;
        }
      }
      if (!chain) continue;
      if (!strikes && arm.left <= 0) {
        away[i] = this.closed[i] = arm.out = 0;
        continue;
      }
      if (strikes) this.strike(chain, i, view, body, dt);
      else arm.out = this.closed[i] = 0;
      if (arm.left > 0) {
        arm.left = Math.max(0, arm.left - dt / LEFT_SECONDS);
        this.keep(chain, arm);
      }
      away[i] = Math.max(arm.out, arm.wasOut * smoothstep(arm.left));
      this.closed[i] = Math.max(this.closed[i], arm.wasClosed * smoothstep(arm.left));
      note(chain, arm);
    }
  }

  private keep(chain: ArmChain, arm: Arm): void {
    const share = smoothstep(arm.left);
    bonesOf(chain, (bone, n) => bone.quaternion.slerp(arm.shown[n], share));
    chain.upper.parent?.updateMatrixWorld(true);
  }

  private strike(chain: ArmChain, i: number, view: MeleeView, body: Readonly<PunchBody>, dt: number): void {
    const { beat, aim } = this;
    const arm = this.arms[i];
    const path = pathOf(view);
    const flies = view.kind === "flying";
    const side = i === 0 ? -1 : 1;
    const { own } = body;
    chain.hand.updateWorldMatrix(true, false);
    chain.hand.matrixWorld.decompose(_home, _homeQuat, _size);
    const scale = _size.x;
    _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);

    // Where it goes: with him until it lands, then the place it struck.
    _to.subVectors(view.aim, body.eye);
    if (view.meets === "none") {
      const reach = _to.length();
      _to.multiplyScalar(lerp(1, Math.min(1, OWN_AIR[view.kind] / Math.max(reach, 0.1)), own));
    }
    // Out to the hand's side, up and along the aim.
    _right.set(Math.cos(body.yaw), 0, -Math.sin(body.yaw));
    const cos = Math.cos(body.pitch);
    _way.set(-Math.sin(body.yaw) * cos, Math.sin(body.pitch), -Math.cos(body.yaw) * cos);
    _up.crossVectors(_right, _way);
    // Eased as he sees it, so a turn of the view takes the fist along at once.
    _to.set(_to.dot(_right), _to.dot(_up), _to.dot(_way));
    if (this.fresh || (view.landed && view.strike.kind !== "none")) aim.copy(_to);
    else aim.add(_to.sub(aim).multiplyScalar(1 - Math.exp(-dt / AIM_SECONDS)).clampLength(0, AIM_PACE * dt));
    this.fresh = false;
    _to.copy(body.eye).addScaledVector(_right, aim.x).addScaledVector(_up, aim.y).addScaledVector(_way, aim.z);

    // The wrist behind the front of the fist, on the line from the shoulder.
    _fore.subVectors(_to, _shoulder);
    const far = _fore.length();
    _fore.multiplyScalar(1 / Math.max(far, 1e-3));
    const front = WRIST_TO_FRONT * scale;
    _to.copy(_shoulder).addScaledVector(_fore, Math.max(0.12 * scale, far - front));

    const from = _back.copy(path.fromShoulder ? _shoulder : _home);
    // Seen by himself the big one comes in from where he can see it.
    const ownWay = flies ? own : 0;
    offset(from, path.back, side, scale * (1 - ownWay));
    if (ownWay > 0) offset(from, OWN_FLYING.back, side, scale * ownWay);
    const { drawn, out, since, home } = beat;
    if (since < 0) {
      _at.lerpVectors(_home, from, drawn).lerp(_to, out);
      const round = scale * 4 * out * (1 - out);
      offset(_at, path.bulge, side, round * (1 - ownWay));
      if (ownWay > 0) offset(_at, OWN_FLYING.bulge, side, round * ownWay);
    } else {
      _at.copy(_to);
      const struck = view.strike.kind !== "none";
      if (struck) {
        const blow = (flies ? HEAVY_BLOW : 1) * scale;
        _at.addScaledVector(_fore, -PUSHED_BACK * blow * (1 - Math.exp(-since / PUSH_MS)));
        const shake = SHAKE * blow * Math.exp(-since / SHAKE_MS) * Math.sin((since / SHAKE_EVERY_MS) * Math.PI * 2);
        _at.addScaledVector(_up, shake).addScaledVector(_right, shake * 0.6 * side);
      } else offset(_at, path.through, side, scale * (1 - Math.exp(-since / (flies ? THROUGH_MS * 2 : THROUGH_MS))) * (1 - home));
      _at.lerp(_home, home);
      offset(_at, path.round, side, scale * 4 * home * (1 - home) * wayOf(view.serial));
    }
    const share = smoothstep(view.share);
    _at.lerpVectors(_home, _at, share);

    // The fist: closed and straight on the forearm, the palm going over from inward to down.
    const goes = since < 0 ? smoothstep((drawn * 0.4 + out * 0.6) / 0.62) : 1 - smoothstep((home - 0.25) / 0.75);
    const turned = since < 0 ? out : 1 - home;
    const palm = (lerp(path.palm[0], path.palm[1], turned) * DEG) + rollOf(view.serial) * turned;
    const [outFrom, upFrom, outTo, upTo] = path.elbow;
    _pole.copy(_right).multiplyScalar(side * lerp(outFrom, lerp(outTo, OWN_FLYING.elbow[0], ownWay), turned))
      .addScaledVector(_up, lerp(upFrom, lerp(upTo, OWN_FLYING.elbow[1], ownWay), turned));
    const weight = goes * share;
    arm.out = since < 0 ? smoothstep(Math.max(drawn * 0.5, out * 1.2)) * share : (1 - home) * share;
    this.closed[i] = Math.max(since < 0 ? smoothstep((drawn + out * 2) / 1.2) : 1 - smoothstep((home - 0.45) / 0.55), 0) * share;

    // The solve wants an arm a little bent and its collarbone its own way: over the first and the last bit it comes in joint by joint.
    const solved = smoothstep(4 * (since < 0 ? drawn * 0.5 + out : 1 - home)) * smoothstep(4 * share);
    if (solved < 1) bonesOf(chain, (bone, n) => _before[n].copy(bone.quaternion));

    this.bringShoulder(chain, i, _at, lerp(MOST_SHOULDER[view.kind].seen, MOST_SHOULDER[view.kind].own, own) * scale, OWN_SHOULDER_DOWN[view.kind] * own * arm.out, own);

    // Its own count of the wrist's turns: the hold on the gun keeps the one it had.
    const { twist } = chain;
    chain.twist = arm.twist;
    // The first solve is only for the way of the forearm: it does not count as a turn of the wrist.
    const { last, roll } = arm.twist;
    solveArmIK(chain, _at, _homeQuat, _pole, 1, 1 - weight);
    arm.twist.last = last;
    arm.twist.roll = roll;
    _fore.setFromMatrixPosition(chain.fore.matrixWorld);
    _shoulder.setFromMatrixPosition(chain.hand.matrixWorld);
    _fore.subVectors(_shoulder, _fore).normalize();
    // The knuckles look where it goes, more than the forearm does.
    _fore.lerp(_way, KNUCKLES_AHEAD).normalize();
    _palm.copy(_right).multiplyScalar(-side * Math.cos(palm)).addScaledVector(_up, -Math.sin(palm));
    if (palmQuaternion(chain, _fore, _palm, _fist)) {
      arm.turn.turn(_homeQuat, _fist, weight);
      solveArmIK(chain, _at, _homeQuat, _pole, 1, 1 - weight);
    }
    chain.twist = twist;
    if (solved < 1) {
      bonesOf(chain, (bone, n) => bone.quaternion.slerpQuaternions(_before[n], _now.copy(bone.quaternion), solved));
      chain.upper.parent?.updateMatrixWorld(true);
    }
    this.moved[i] ??= chain;
  }

  /** The shoulder goes ahead by what the arm is too short (metres, at most `most`), and `down`. */
  private bringShoulder(chain: ArmChain, i: number, to: THREE.Vector3, most: number, down: number, own: number): void {
    const { upper } = chain;
    this.rests[i].copy(upper.position);
    this.moved[i] = chain;
    _shoulder.setFromMatrixPosition(upper.matrixWorld);
    const reach = (chain.foreOffset + chain.handOffset) * _size.x * STRAIGHT;
    _shoulder.y -= down;
    _shift.subVectors(to, _shoulder);
    const lacks = Math.max(0, _shift.length() - reach);
    if (lacks + down <= 0 || !upper.parent) return;
    // One arm behind the fist, on a way that is steeper the further it is.
    const aside = lacks * own;
    if (lacks > 0) {
      this.sleeve = smoothstep(aside / SLEEVE_BY);
      _shift.y += aside * OWN_SHOULDER_ASIDE.down;
      _shift.addScaledVector(_right, aside * OWN_SHOULDER_ASIDE.out * (i === 0 ? 1 : -1));
      _shift.multiplyScalar(-reach / _shift.length()).add(to).sub(_shoulder);
      _shift.clampLength(0, most);
    } else _shift.set(0, 0, 0);
    _shift.y -= down;
    upper.parent.matrixWorld.decompose(_shoulder, _parent, _size);
    _shift.multiplyScalar(1 / _size.x).applyQuaternion(_parent.invert());
    upper.position.add(_shift);
    upper.updateMatrixWorld(true);
  }
}

/** Adds a way to `at`, in the frame of the aim. */
function offset(at: THREE.Vector3, [out, up, ahead]: Way, side: number, size: number): void {
  at.addScaledVector(_right, out * side * size).addScaledVector(_up, up * size).addScaledVector(_way, ahead * size);
}

function bonesOf(chain: ArmChain, each: (bone: THREE.Object3D, n: number) => void): void {
  if (chain.upper.parent) each(chain.upper.parent, 0);
  each(chain.upper, 1);
  each(chain.fore, 2);
  each(chain.hand, 3);
}

function note({ upper, fore, hand }: ArmChain, { shown }: Arm): void {
  if (upper.parent) shown[0].copy(upper.parent.quaternion);
  shown[1].copy(upper.quaternion);
  shown[2].copy(fore.quaternion);
  shown[3].copy(hand.quaternion);
}

/**
 * Where a gun in the right hand is while the left one strikes, from its place on the aim. All 0 once it
 * can fire again, so a shot leaves as it always does.
 */
export function gunAside(beat: PunchBeat, view: MeleeView, kind: RunKind, own: number, out: GunPlace): GunPlace {
  const { own: seenBySelf, seen } = ASIDE[kind];
  const size = beat.aside * view.share * (view.kind === "flying" ? FLYING_ASIDE : 1);
  for (const key of PLACE) out[key] = lerp(seen[key], seenBySelf[key], own) * size;
  if (beat.since >= 0 && view.strike.kind !== "none") out.ahead -= GUN_JOLT * Math.exp(-beat.since / GUN_JOLT_MS) * Math.min(1, size * 2);
  return out;
}
const PLACE = ["right", "up", "ahead", "yaw", "pitch", "roll"] as const;

/** 0-1: the left hand is off the gun, which then need not stay within its reach. 0 before it can fire again. */
export function gunIsFree(beat: PunchBeat, view: MeleeView): number {
  return smoothstep(beat.aside * 1.6) * view.share;
}

/** 0-1: how far the view nods now. Only a blow that struck something is felt. */
export function viewNod(beat: PunchBeat, view: MeleeView): number {
  if (beat.since < 0 || view.strike.kind === "none") return 0;
  const at = beat.since / PUSH_VIEW_MS;
  // There and back: 1 after `PUSH_VIEW_MS`.
  return at * Math.exp(1 - at) * view.share * (view.kind === "flying" ? 1 : 0.7);
}

