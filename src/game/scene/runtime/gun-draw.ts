import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { HAND_ALONE } from "../../Weapon";
import type { GunGrip } from "../../weapons/grips";
import type { ArmChain } from "./arm-ik";
import { HandTurn } from "./hand-turn";
import type { GunHandTargets } from "./weapon-stance";

/**
 * A gun on its way between the hands and its place on the body, seen from outside: on the back over the right shoulder,
 * or on the right thigh. The gun never moves by itself. It hangs in its place until the right hand has closed round its
 * grip, comes round to the front in that hand, and the left one takes it there; put away it goes the same way back.
 *
 * All of it goes by `WeaponSwitchState.lowered`, so a switch that turns round in the middle turns the hand round where it
 * is. In the part of it at the holster's end (`HAND_ALONE`) the hand is without the gun. From one gun to the next it goes
 * straight from place to place, and it sets off from wherever it was last drawn.
 *
 * Once per frame, after the gun is where it is held and the hands know their places on it: `carry` moves both.
 */

/** Just after V the hand may have set off too late to be there in time. It then has at least this long, and the change of the view takes it the rest of the way (ms). */
export const LATE_MS = 160;

/** In the chest's frame: +x his left, +y up, +z ahead (metres). */
type At = readonly [number, number, number];

/** Half way a long gun hangs straight down beside the right shoulder, sights ahead and a little in; a sidearm swings up in front. */
const WAYS = {
  back: {
    /** The gun's place beside the right shoulder, coming from the front and from the back. */
    front: [-0.15, -0.02, 0.24] as At,
    behind: [-0.2, 0.16, -0.17] as At,
    /** How its barrel looks there: how far out, and how far ahead (radians from straight down). */
    out: 0.3,
    ahead: 0.5,
    /** The hand that leaves the back or goes there keeps clear of the shoulder. */
    clear: [-0.16, 0.16, -0.02] as At,
  },
  thigh: {
    front: [-0.04, -0.3, 0.25] as At,
    behind: [-0.12, -0.3, 0.08] as At,
    out: 0.12,
    ahead: 0.45,
    clear: [-0.16, -0.24, 0.06] as At,
  },
} as const;
export type HolsterPlace = keyof typeof WAYS;

/** The left hand has let go by this share of the gun's way, and waits this near to the chest. */
const LEFT_LETS_GO = 0.42;
const LEFT_WAITS: At = [0.07, -0.16, 0.25];
/** How much of the way to there from its hold it goes; and how soon it is there (seconds). */
const LEFT_COMES_IN = 0.62;
const LEFT_SECONDS = 0.07;
const LEFT_SETS_OFF = 0.07;
/** With no gun to go to, the right hand comes round to here. */
const RIGHT_COMES_TO: At = [-0.12, -0.12, 0.22];
/** The hand opens as it leaves and closes over this last part of its way. */
const CLOSES_FROM = 0.72;
/** An arm is never straighter than this, whatever it reaches for. */
const STRAIGHT = 0.985;

const TO_GROUP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _hang = new THREE.Quaternion();
const _l = new THREE.Vector3();
const _m = new THREE.Quaternion();
const _basis = new THREE.Matrix4();
const _back = new THREE.Quaternion();

/** The gun's own way, 0 in both hands to 1 in its place. */
export const gunAway = (lowered: number): number => smoothstep(lowered / (1 - HAND_ALONE));

export type Holstered = { position: THREE.Vector3; quaternion: THREE.Quaternion; place: HolsterPlace };

export class GunDraw {
  /** The right hand has the gun (1) or is open (0), and the same for the left one. */
  rightHolds = 1;
  leftHolds = 1;
  /** How free the right elbow is to go up, as over the shoulder (0-1). */
  elbowUp = 0;
  /** Runs at the moment. */
  on = false;
  /** The gun as it lies in the right hand, or would: a change of the view (view-change.ts) goes on from there, and `goAlong` follows it. */
  readonly inHand = new THREE.Object3D();
  private readonly grip = new THREE.Vector3();
  private readonly gripTurn = new THREE.Quaternion();
  private inHolster = false;
  /** In this frame the hand sets off on a way of its own, or takes the gun: whatever it still had to go is in that. */
  anew = false;

  /** Where the right hand was last drawn, in the chest's frame. */
  private readonly last = new THREE.Vector3();
  private readonly lastTurn = new THREE.Quaternion();
  private readonly lastLeft = new THREE.Vector3();
  private readonly lastLeftTurn = new THREE.Quaternion();
  private known = false;
  /** The hand's own way. */
  private readonly from = new THREE.Vector3();
  private readonly fromTurn = new THREE.Quaternion();
  private readonly turn = new HandTurn();
  private goal: GunGrip | "front" | null = null;
  private gone = 0;
  private readonly left = new THREE.Vector3();
  private readonly leftTurn = new THREE.Quaternion();
  private leftKnown = false;
  /** It sets off softly: so long it has been on its way (seconds). */
  private leftGoes = 0;

  reset(): void {
    this.known = this.leftKnown = this.on = this.inHolster = false;
    this.goal = null;
    this.rightHolds = this.leftHolds = 1;
    this.elbowUp = 0;
  }

  /** At the end of every frame: where the hands are. */
  remember(right: THREE.Object3D, left: THREE.Object3D, chest: THREE.Vector3, chestTurn: THREE.Quaternion): void {
    _back.copy(chestTurn).invert();
    right.matrixWorld.decompose(_a, _q, _b);
    this.last.subVectors(_a, chest).applyQuaternion(_back);
    this.lastTurn.copy(_back).multiply(_q);
    left.matrixWorld.decompose(_a, _q, _b);
    this.lastLeft.subVectors(_a, chest).applyQuaternion(_back);
    this.lastLeftTurn.copy(_back).multiply(_q);
    this.known = true;
  }

  /** Another gun in the picture while the hand is still on its way out of the other view: it sets off from where it is. */
  setOff(): void {
    this.goal = null;
  }

  /** No switch: the next one starts anew. */
  rest(): void {
    this.on = this.leftKnown = this.inHolster = false;
    this.goal = null;
    this.rightHolds = this.leftHolds = 1;
    this.elbowUp = 0;
  }

  /**
   * `gun` is where both hands would hold it now, `targets` their places on it; both are changed. `own` is its place,
   * `next` that of the gun it makes room for, or null for empty hands, each with how this body holds the gun; `comes`: this gun is the one that is drawn. `leftMs`: until
   * the hand has to be where it goes. `chest`: the chest's place and frame.
   */
  carry(
    gun: THREE.Object3D, targets: GunHandTargets, lowered: number, comes: boolean, own: Holstered, ownGrip: GunGrip, next: Holstered | null, nextGrip: GunGrip | null,
    leftMs: number, arm: ArmChain, leftArm: ArmChain | null, chest: THREE.Vector3, chestTurn: THREE.Quaternion, dt: number,
  ): void {
    this.on = true;
    const way = WAYS[own.place];
    _back.copy(chestTurn).invert();
    // How the right hand lies on the gun, in the gun's frame: that never changes.
    _r.copy(gun.quaternion).invert();
    const grip = _c.subVectors(targets.rightWrist, gun.position).applyQuaternion(_r);
    const gripTurn = _hang.copy(_r).multiply(targets.rightQuat);
    const leftAt = _l.subVectors(targets.leftWrist, gun.position).applyQuaternion(_r);
    const leftTurn = _m.copy(_r).multiply(targets.leftQuat);

    // The left hand waits near the hold it let go of, or near the one it will take.
    _a.set(...LEFT_WAITS).applyQuaternion(chestTurn).add(chest);
    _b.copy(targets.leftWrist).lerp(_a, LEFT_COMES_IN).sub(chest).applyQuaternion(_back);
    _q.copy(_back).multiply(targets.leftQuat);
    if (leftArm) palmIn(leftArm, _q);
    if (!this.leftKnown && this.known) {
      this.left.copy(this.lastLeft);
      this.leftTurn.copy(this.lastLeftTurn);
      this.leftKnown = true;
      this.leftGoes = 0;
    }
    if (this.leftKnown) {
      // (The mean pace over this frame, so that every frame rate goes the same way.)
      const part = 1 - Math.exp((setsOff(this.leftGoes) - setsOff(this.leftGoes + dt)) / LEFT_SECONDS);
      this.leftGoes += dt;
      this.left.lerp(_b, part);
      this.leftTurn.slerp(_q, part);
    } else {
      this.left.copy(_b);
      this.leftTurn.copy(_q);
      this.leftKnown = true;
      this.leftGoes = LEFT_SETS_OFF;
    }

    const away = gunAway(lowered);
    const rests = lowered >= 1 - HAND_ALONE;
    this.anew = rests !== this.inHolster;
    if (away > 0) {
      this.place(gun, away, own, way, chest, chestTurn);
      if (!rests) this.withinReach(gun, grip, arm, away);
      targets.rightWrist.copy(grip).applyQuaternion(gun.quaternion).add(gun.position);
      targets.rightQuat.copy(gun.quaternion).multiply(gripTurn);
    }

    this.leftHolds = 1 - smoothstep(away / LEFT_LETS_GO);
    if (targets.hasLeft) {
      targets.leftWrist.copy(leftAt).applyQuaternion(gun.quaternion).add(gun.position);
      targets.leftQuat.copy(gun.quaternion).multiply(leftTurn);
      _a.copy(this.left).applyQuaternion(chestTurn).add(chest);
      targets.leftWrist.lerp(_a, 1 - this.leftHolds);
      _q.copy(chestTurn).multiply(this.leftTurn);
      targets.leftQuat.slerp(_q, 1 - this.leftHolds);
    }

    if (!rests) {
      this.goal = null;
      this.gone = 0;
      this.rightHolds = 1;
    } else {
      // Whose grip it goes to: this gun's, the next one's, or none.
      const holster = comes ? own : next;
      const hold = comes ? ownGrip : nextGrip;
      const goal = hold ?? "front";
      if (goal !== this.goal) {
        this.goal = goal;
        this.anew = true;
        this.gone = 0;
        this.turn.begin();
        if (this.known) {
          this.from.copy(this.last);
          this.fromTurn.copy(this.lastTurn);
        } else {
          this.from.subVectors(targets.rightWrist, chest).applyQuaternion(_back);
          this.fromTurn.copy(_back).multiply(targets.rightQuat);
        }
      }
      this.gone += dt * 1000;
      const time = Math.min(1, this.gone / Math.max(1, this.gone + leftMs));
      // (Hardly slower at the ends: it snatches the gun.)
      const share = THREE.MathUtils.lerp(time, smoothstep(time), 0.55);
      if (!holster || !hold) {
        _b.set(...RIGHT_COMES_TO);
        _q.copy(this.fromTurn);
      } else {
        const { right } = hold;
        _b.copy(right.wrist).applyQuaternion(TO_GROUP).applyQuaternion(holster.quaternion).add(holster.position).sub(chest).applyQuaternion(_back);
        _q.copy(_back).multiply(holster.quaternion).multiply(TO_GROUP).multiply(right.turn);
      }
      // Round the shoulder: a bow through the clear places at both ends.
      const fromClear = WAYS[this.from.z < -0.02 ? "back" : "thigh"].clear;
      const toClear = holster ? WAYS[holster.place].clear : RIGHT_COMES_TO;
      const far = smoothstep((this.from.distanceTo(_b) - 0.12) / 0.2);
      _x.copy(this.from).lerp(_d.set(...fromClear), far * 0.8);
      _y.copy(_b).lerp(_d.set(...toClear), far * 0.8);
      bow(this.from, _x, _y, _b, share, _a);
      targets.rightWrist.copy(_a).applyQuaternion(chestTurn).add(chest);
      _r.copy(this.fromTurn);
      this.turn.turn(_r, _q, share);
      targets.rightQuat.copy(chestTurn).multiply(_r);
      this.rightHolds = !hold ? 0 : smoothstep((share - CLOSES_FROM) / (1 - CLOSES_FROM));
      if (this.gone < 60 && !comes) this.rightHolds = Math.max(this.rightHolds, 1 - this.gone / 60);
    }
    // Up over the shoulder the elbow is over the hand.
    _a.subVectors(targets.rightWrist, chest).applyQuaternion(_back);
    this.elbowUp = smoothstep((0.12 - _a.z) / 0.2) * smoothstep((_a.y + 0.12) / 0.2);
    targets.rightComfort = targets.leftComfort = false;

    this.inHolster = rests;
    this.grip.copy(grip);
    this.gripTurn.copy(gripTurn);
    this.inHand.quaternion.copy(targets.rightQuat).multiply(_r.copy(gripTurn).invert());
    this.inHand.position.copy(targets.rightWrist).sub(_a.copy(grip).applyQuaternion(this.inHand.quaternion));
  }

  /** After `carry`, when `inHand` was moved: the right hand goes there, with what is in it. */
  goAlong(gun: THREE.Object3D, targets: GunHandTargets): void {
    const { position, quaternion } = this.inHand;
    targets.rightWrist.copy(this.grip).applyQuaternion(quaternion).add(position);
    targets.rightQuat.copy(quaternion).multiply(this.gripTurn);
    if (this.inHolster) return;
    // What the left one still has of it comes too.
    _q.copy(quaternion).multiply(_r.copy(gun.quaternion).invert());
    _a.subVectors(targets.leftWrist, gun.position).applyQuaternion(_q).add(position);
    targets.leftWrist.lerp(_a, this.leftHolds);
    _r.copy(_q).multiply(targets.leftQuat);
    targets.leftQuat.slerp(_r, this.leftHolds);
    gun.position.copy(position);
    gun.quaternion.copy(quaternion);
  }

  private place(gun: THREE.Object3D, away: number, own: Holstered, way: (typeof WAYS)[HolsterPlace], chest: THREE.Vector3, chestTurn: THREE.Quaternion): void {
    _a.copy(gun.position);
    _x.set(...way.front).applyQuaternion(chestTurn).add(chest);
    _y.set(...way.behind).applyQuaternion(chestTurn).add(chest);
    bow(_a, _x, _y, own.position, away, gun.position);
    // Hanging: the barrel down, the sights ahead.
    _x.set(-Math.sin(way.out), -1, Math.sin(way.ahead)).normalize();
    _y.set(0, 0, 1).addScaledVector(_x, -_x.z).normalize();
    _z.crossVectors(_x, _y);
    _q.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z)).premultiply(chestTurn);
    _r.copy(gun.quaternion).slerp(_q, away);
    _q.slerp(own.quaternion, away);
    gun.quaternion.copy(_r).slerp(_q, away);
  }

  /** The gun comes nearer rather than the arm longer. */
  private withinReach(gun: THREE.Object3D, grip: THREE.Vector3, arm: ArmChain, away: number): void {
    arm.upper.matrixWorld.decompose(_a, _q, _b);
    const most = (arm.foreOffset + arm.handOffset) * _b.x * STRAIGHT;
    _d.copy(grip).applyQuaternion(gun.quaternion).add(gun.position).sub(_a);
    const over = _d.length() - most;
    if (over > 0) gun.position.addScaledVector(_d.normalize(), -over * (1 - smoothstep((away - 0.85) / 0.15)));
  }
}

const _ahead = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _roll = new THREE.Quaternion();
/** Turns a waiting left hand about its fingers until the palm looks to his right, as one rests before the chest. */
function palmIn(arm: ArmChain, turn: THREE.Quaternion): void {
  _ahead.copy(arm.palmD).applyQuaternion(turn);
  _palm.copy(arm.palmN).applyQuaternion(turn);
  _x.set(-0.9, -0.3, 0).projectOnPlane(_ahead).normalize();
  const angle = Math.atan2(_y.crossVectors(_palm, _x).dot(_ahead), _palm.dot(_x));
  turn.premultiply(_roll.setFromAxisAngle(_ahead, angle * 0.8));
}

/** A bow from `a` to `d`, setting off toward `b` and coming in from `c`. */
function bow(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const s = 1 - t;
  const A = s * s * s, B = 3 * s * s * t, C = 3 * s * t * t, D = t * t * t;
  return out.set(a.x * A + b.x * B + c.x * C + d.x * D, a.y * A + b.y * B + c.y * C + d.y * D, a.z * A + b.z * B + c.z * C + d.z * D);
}

/** Seconds at full pace after `at` seconds of setting off. */
function setsOff(at: number): number {
  return at < LEFT_SETS_OFF ? (at * at) / (2 * LEFT_SETS_OFF) : at - LEFT_SETS_OFF / 2;
}
