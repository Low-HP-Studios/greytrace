import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { type ArmChain, forearmTurn, solveArmIK, turnForearm, wrapAngle } from "./arm-ik";
import type { StanceSkeleton } from "./weapon-stance";

/**
 * V with a gun in the hands, on the new motion, and on Classic while no switch runs (during
 * one the clips have the hands there, and GameplayRuntime calls `forget`). The gun hangs from
 * the eye in first person and lies in the right hand from outside: two places, 20 to 60 cm
 * apart in the middle of a climb. When the view changes, the gun goes on from where it was
 * drawn, seen from the player, and what is left of the difference fades out while the new
 * place moves on under it. The arms are solved onto the gun afterwards, so the hands on it
 * stay on it.
 *
 * The two views also hold the elbows in different ways, and with the gun beside the shoulder
 * a small change of the hand throws an elbow half way round: `keepElbows` lets them follow
 * only as fast as an arm turns. The same goes for a gun put away or drawn: the hands are taken
 * over by `Parkour.keepHands`, but the empty arm has its elbow, and its forearm its turn,
 * somewhere else than the arm that held the gun.
 *
 * Up beside the shoulder in a climb the wrist is a few centimetres from the shoulder joint,
 * and the straight way from there leads through it: the arm would fold up and come out on the
 * other side at once, whatever the elbow does. So near it the hand goes round the shoulder.
 *
 * In first person the chest also turns by up to 45 degrees after the arms' reach, and nobody
 * else does that. From outside this turn has to go out (`keepChest`), or head and shoulders
 * jump back in one frame.
 */

/** The way takes at least this long, and longer from afar (seconds; for each metre and each radian). */
const LEAST_SECONDS = 0.24;
const SECONDS_PER_METRE = 0.4;
const SECONDS_PER_RADIAN = 0.22;

/** An elbow goes round the line from shoulder to wrist at most this fast after a change (radians a second) ... */
const ELBOW_RATE = 10;
/** ... and this fast while the hand fetches a gun from its holster or takes it there (gun-draw.ts): it has to be there first. */
const DRAWING_RATE = 26;
/**
 * ... and is let go when it has been this near to where the arm wants it for a while (radians, seconds). Once is
 * not enough: with the hand close to the shoulder the wanted place sweeps past, and jumps on in the next frame.
 */
const ELBOW_THERE = 0.03;
const ELBOW_CALM = 0.15;

/** A way that leads this near past the shoulder goes round it, and one this far off is straight (metres). */
const ROUND_NEAR = 0.16;
const ROUND_FAR = 0.24;
/** How much of a way that leads this near past the shoulder (metres) goes round it (0-1). */
export const roundShare = (near: number): number => 1 - smoothstep((near - ROUND_NEAR) / (ROUND_FAR - ROUND_NEAR));

const UP = new THREE.Vector3(0, 1, 0);
const NONE = new THREE.Quaternion();
const _place = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _yaw = new THREE.Quaternion();
const _back = new THREE.Quaternion();
const _hand = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _was = new THREE.Vector3();
const _round = new THREE.Vector3();
const _reach = new THREE.Vector3();
const _grip = new THREE.Vector3();
const _joint = new THREE.Vector3();
const _chest = new THREE.Quaternion();

/** How near the straight way from `a` to `b` leads past the middle (metres). */
export function nearest(a: THREE.Vector3, b: THREE.Vector3): number {
  _round.subVectors(b, a);
  const length = _round.lengthSq();
  const t = length > 1e-8 ? THREE.MathUtils.clamp(-a.dot(_round) / length, 0, 1) : 0;
  return _round.multiplyScalar(t).add(a).length();
}

/** From `a` to `b` round the middle: the direction turns and the distance grows evenly. `out` must not be one of them. */
export function goRound(a: THREE.Vector3, b: THREE.Vector3, share: number, out: THREE.Vector3): THREE.Vector3 {
  const from = a.length();
  const to = b.length();
  const angle = a.angleTo(b);
  const sin = Math.sin(angle);
  if (from < 1e-4 || to < 1e-4 || sin < 1e-3) return out.lerpVectors(a, b, share);
  return out.copy(a).multiplyScalar(Math.sin((1 - share) * angle) / sin / from)
    .addScaledVector(b, Math.sin(share * angle) / sin / to)
    .multiplyScalar(THREE.MathUtils.lerp(from, to, share));
}

/**
 * Which way an elbow is out from the line from shoulder to wrist (from the way he looks) and how far the
 * forearm is rolled, whether they still follow, and for how long they have been there. `side`: the way
 * round the roll goes, which it keeps when it has half a turn to go.
 */
type Elbow = { bend: THREE.Vector3; roll: number; side: number; follows: boolean; known: boolean; calm: number };
const createElbow = (): Elbow => ({ bend: new THREE.Vector3(), roll: 0, side: 1, follows: false, known: false, calm: 0 });
/** With more than this to go the other way round is about as short (radians). */
const HALF_TURN = 2.4;

export class ViewChange {
  private gun: object | null = null;
  private firstPerson = false;
  /** Where the gun was drawn last, from the player's place and the way he looks. */
  private readonly place = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  /** From the new place to the one it was drawn at when the view changed. */
  private readonly way = new THREE.Vector3();
  private readonly wayTurn = new THREE.Quaternion();
  /** Where the right wrist was from its shoulder in the last frame, and when the view changed: in the old view and in the new. */
  private readonly reach = new THREE.Vector3();
  private readonly reachFrom = new THREE.Vector3();
  private readonly reachTo = new THREE.Vector3();
  /** How much of its way goes round the shoulder (0-1). */
  private round = 0;
  private t = 1;
  private seconds = LEAST_SECONDS;
  private aimFrom = 0;
  /** What is laid on the chest for the arms: its pose without it, the last frame's, and what it was when the view changed. */
  private readonly chestPose = new THREE.Quaternion();
  private readonly chestTurn = new THREE.Quaternion();
  private readonly chestFrom = new THREE.Quaternion();
  private readonly elbows = { left: createElbow(), right: createElbow() };
  /** In this frame the hands hold something else than in the last one: a gun, another gun, or nothing. */
  private swapped = false;

  /** No gun in the hands, or somebody else places it: nothing to go on from. */
  forget(): void {
    this.gun = null;
    this.t = 1;
    this.swapped = false;
    this.elbows.left.known = this.elbows.right.known = false;
    this.chestTurn.identity();
  }

  /** It is still on its way from the other view, with another gun than this one. */
  leaves(gun: object): boolean {
    return this.t < 1 && this.gun !== null && this.gun !== gun;
  }

  /** It is on its way from the other view, or sets off in this frame. */
  isOnWay(firstPerson: boolean): boolean {
    return this.gun !== null && (this.t < 1 || firstPerson !== this.firstPerson);
  }

  /** The chest as the body has it, before this view turns it after the arms. */
  readChest(chest: THREE.Object3D | null): void {
    if (chest) this.chestPose.copy(chest.quaternion);
  }

  /** After `step` and after that turn, before the arms are solved: the last view's turn goes over into this one's. */
  keepChest(chest: THREE.Object3D | null): void {
    if (!chest) return;
    _chest.copy(this.chestPose).invert().multiply(chest.quaternion);
    if (this.t < 1 && (this.chestFrom.w !== 1 || _chest.w !== 1)) {
      _chest.slerp(this.chestFrom, 1 - smoothstep(this.t));
      chest.quaternion.copy(this.chestPose).multiply(_chest);
      chest.updateMatrixWorld(true);
    }
    this.chestTurn.copy(_chest);
  }

  /**
   * In place of `step` when the hands are empty: a gun put away soon after V leaves its turn of the
   * chest behind, which goes out from there. Before the arms are placed.
   */
  putAway(chest: THREE.Object3D | null, dt: number): void {
    if (this.gun) {
      this.gun = null;
      this.swapped = true;
      if (this.t < 1) {
        this.t = 0;
        this.seconds = LEAST_SECONDS;
        this.chestFrom.copy(this.chestTurn);
      }
    }
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      this.readChest(chest);
    }
    if (this.t < 1) this.keepChest(chest);
    else this.chestTurn.identity();
  }

  /**
   * After the arms are solved or placed, in every frame `step` or `putAway` was called in. `switching`:
   * a gun is on its way down or up, and the hand let go of it may pass close to the shoulder.
   */
  keepElbows(skeleton: StanceSkeleton, yaw: number, dt: number, switching = false, drawing = false): void {
    this.rate = drawing ? DRAWING_RATE : ELBOW_RATE;
    _yaw.setFromAxisAngle(UP, yaw);
    const sets = this.t < 1 || this.swapped || switching;
    this.swapped = false;
    this.keepElbow(skeleton.left, this.elbows.left, sets, dt);
    this.keepElbow(skeleton.right, this.elbows.right, sets, dt);
  }

  private rate = ELBOW_RATE;

  private keepElbow(chain: ArmChain | null, elbow: Elbow, sets: boolean, dt: number): void {
    if (!chain) return;
    _shoulder.setFromMatrixPosition(chain.upper.matrixWorld);
    chain.hand.matrixWorld.decompose(_wrist, _hand, _scale);
    _axis.subVectors(_wrist, _shoulder).normalize();
    _bend.setFromMatrixPosition(chain.fore.matrixWorld).sub(_shoulder).projectOnPlane(_axis).normalize();
    if (!elbow.known) elbow.follows = false;
    else if (sets) elbow.follows = true;
    if (elbow.follows) {
      _was.copy(elbow.bend).applyQuaternion(_yaw).projectOnPlane(_axis).normalize();
      const angle = _was.angleTo(_bend);
      const most = this.rate * dt;
      if (angle > most) {
        // Both are square to the line, so it is the line they turn about.
        const way = _round.crossVectors(_was, _bend).dot(_axis) < 0 ? -1 : 1;
        _bend.copy(_was).applyAxisAngle(_axis, way * most);
        solveArmIK(chain, _wrist, _hand, _bend, 1);
      }
      const roll = forearmTurn(chain);
      const off = wrapAngle(roll - elbow.roll);
      if (Math.abs(off) < HALF_TURN) elbow.side = Math.sign(off) || elbow.side;
      if (Math.abs(off) > most) {
        elbow.roll = wrapAngle(elbow.roll + elbow.side * most);
        turnForearm(chain, wrapAngle(elbow.roll - roll));
      } else elbow.roll = roll;
      elbow.calm = !sets && angle < ELBOW_THERE && Math.abs(off) < ELBOW_THERE ? elbow.calm + dt : 0;
      if (elbow.calm > ELBOW_CALM) elbow.follows = false;
    } else elbow.roll = forearmTurn(chain);
    elbow.bend.copy(_bend).applyQuaternion(_back.copy(_yaw).invert());
    elbow.known = true;
  }

  /**
   * Once per frame, when `held` (the gun's group) is where this view wants it and before the
   * hands go on it. `aim` 0-1: down the sights the gun is exactly where the sight needs it.
   * `arm`: the right one, and `wrist` where it holds the gun there.
   * `anew`: the place it goes to is another one from here on, so it sets off again, if it is still on its way.
   * Returns whether it moved the gun.
   */
  step(
    held: THREE.Object3D, gun: object, firstPerson: boolean, player: THREE.Vector3, yaw: number, aim: number, dt: number,
    arm: ArmChain | null = null, wrist: THREE.Vector3 | null = null, anew = false,
  ): boolean {
    _yaw.setFromAxisAngle(UP, yaw);
    _back.copy(_yaw).invert();
    _place.subVectors(held.position, player).applyQuaternion(_back);
    _turn.copy(_back).multiply(held.quaternion);
    if (arm && wrist) {
      _joint.setFromMatrixPosition(arm.upper.matrixWorld).sub(player).applyQuaternion(_back);
      _wrist.subVectors(wrist, player).applyQuaternion(_back);
      _reach.subVectors(_wrist, _joint);
      // The wrist on the gun, as the gun lies.
      _grip.subVectors(_wrist, _place).applyQuaternion(_hand.copy(_turn).invert());
    }
    if (gun !== this.gun) {
      this.t = 1;
      this.swapped = true;
    }
    else if (firstPerson !== this.firstPerson || (anew && this.t < 1)) {
      this.way.subVectors(this.place, _place);
      this.wayTurn.copy(_turn).invert().premultiply(this.turn);
      this.t = 0;
      this.seconds = Math.max(
        LEAST_SECONDS, this.way.length() * SECONDS_PER_METRE, this.wayTurn.angleTo(NONE) * SECONDS_PER_RADIAN,
      );
      this.aimFrom = Math.min(aim, 0.99);
      this.chestFrom.copy(this.chestTurn);
      this.reachFrom.copy(this.reach);
      this.reachTo.copy(_reach);
      this.round = arm && wrist ? roundShare(nearest(this.reachFrom, _reach)) : 0;
    }
    this.gun = gun;
    this.firstPerson = firstPerson;
    const moves = this.t < 1;
    if (moves) {
      this.t = Math.min(1, this.t + dt / this.seconds);
      const left = (1 - smoothstep(this.t)) * Math.min(1, (1 - aim) / (1 - this.aimFrom));
      _place.addScaledVector(this.way, left);
      _turn.premultiply(_back.slerpQuaternions(NONE, this.wayTurn, left));
      if (this.round > 0 && arm && wrist) {
        // The arc between the two places of that moment, and what is left of it goes on the place of
        // now. An arc to the place of now would be thrown about: a climb can lead that one past the
        // joint, where its direction turns round in a frame or two.
        goRound(this.reachFrom, this.reachTo, 1 - left, _round).sub(this.reachTo).add(_reach).add(_joint);
        _wrist.copy(_grip).applyQuaternion(_turn).add(_place);
        _place.addScaledVector(_round.sub(_wrist), this.round);
      }
      held.position.copy(_place).applyQuaternion(_yaw).add(player);
      held.quaternion.copy(_yaw).multiply(_turn);
    }
    this.place.copy(_place);
    this.turn.copy(_turn);
    if (arm && wrist) this.reach.copy(_grip).applyQuaternion(_turn).add(_place).sub(_joint);
    return moves;
  }
}
