import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { KnifeCue } from "../../audio/knife-sounds";
import type { HandGrip } from "../../weapons/grips";
import type { MeleeHold, MeleeLook } from "../../weapons/melee-looks";
import { type ArmChain, palmQuaternion, solveArmIK } from "./arm-ik";
import { HandTurn } from "./hand-turn";

/**
 * The knife between its sheath on the left thigh and the right hand, as others see him. The right arm is too short to get
 * there, so the left hand does it: one finger into the ring, out of the sheath, round on the finger and over into the
 * right hand before his belly; put away it goes the same way back, while the right hand is on its way to the gun already.
 *
 * Three shares say all of it, and each only ever moves evenly, so a switch that turns round in the middle turns the hand
 * round where it is: `reach` (the left hand is at the knife), `out` (0 in the sheath, 1 before the belly) and `over`
 * (the right hand has it). Before his own eyes none of this runs, and the knife comes as its tricks have it.
 *
 * In a frame: `step`, then `place` once both arms are solved, then `show` after the knife was drawn in the right hand.
 */

/** Seconds: to the sheath, out of it and up, over into the other hand, and the left hand back to its own work. */
const DRAWS = { reach: 0.13, rise: 0.19, over: 0.07, back: 0.16 };
/** Put away: the left hand comes for it, down and into the sheath, and off it. */
const STOWS = { takes: 0.09, down: 0.17, leaves: 0.12 };
/** A blow or a trick does not wait for it. */
const AT_ONCE = 0.05;
/** ... and the left hand goes from it to what the blow wants of it in this time. */
const LETS_GO = 0.11;

/** Where the left hand gives it to the right one, from the knife there; and how it lies: along its fingers, and out of its palm. In the chest's frame: his left, up, ahead. */
const GIVES = { at: new THREE.Vector3(0.1, -0.05, -0.01), fingers: new THREE.Vector3(-0.62, 0.1, 0.78), palm: new THREE.Vector3(-0.78, -0.12, -0.61) };
/** At the sheath: the fingers down, the palm to the leg. */
const TAKES = { fingers: new THREE.Vector3(0, -1, 0.15), palm: new THREE.Vector3(-1, 0, 0) };
/** So far straight out of the sheath before it may turn, and how wide the way goes round (metres). */
const PULLS = 0.16;
const ROUND = new THREE.Vector3(0.13, -0.1, 0.05);
/** On its way to the sheath and back the hand keeps so far out from the hip. */
const CLEARS = new THREE.Vector3(0.07, 0, 0.03);
/** Where its elbow goes at the sheath and before the belly. */
const ELBOW = { down: new THREE.Vector3(0.72, 0.1, -0.68), up: new THREE.Vector3(0.78, -0.6, -0.15) };
/** The finger is in the ring over this last share of the way there. */
const HOOKS_FROM = 0.55;

/** From here on it turns on the finger. */
const TURNS_FROM = 0.3;

const TURN = Math.PI * 2;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _size = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _s = new THREE.Quaternion();
const _knife = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);

export type SheathFrame = {
  look: MeleeLook;
  holds: Record<MeleeHold, HandGrip>;
  left: ArmChain;
  right: ArmChain;
  /** The chest's place and frame. */
  chest: THREE.Vector3;
  turn: THREE.Quaternion;
  /** The knife in its sheath, in the world. */
  at: THREE.Vector3;
  stands: THREE.Quaternion;
  /** ... and where the right hand carries it, also while it does not have it yet. */
  goesTo: THREE.Vector3;
  lies: THREE.Quaternion;
};

/** Out of the sheath, and into the other palm. (How it goes in belongs to the knife being put away: trick-show.ts.) */
const CUES = { leaves: { sound: "draw" }, over: { sound: "seat" } } as const satisfies Record<string, KnifeCue>;

export class SheathDraw {
  reach = 0;
  out = 0;
  over = 0;
  /** What is to be heard of this frame. */
  readonly cues: KnifeCue[] = [];
  /** The fingers of the left hand, one hooked into the ring. */
  readonly fingers: THREE.Quaternion[] = [];

  /** The left hand on the ring, in the knife's frame; the knife then turns about the ring by an angle of its own. */
  private readonly wrist = new THREE.Vector3();
  private readonly hand = new THREE.Quaternion();
  private made: object | null = null;
  private mixed: ArmChain | null = null;
  private readonly ring = new THREE.Vector3();
  /** About the ring: at the sheath, and where it is given over. */
  private readonly angles = [0, 0];
  private aimed = false;
  /** Where the right hand carries it, in the chest's frame. */
  private readonly mate = new THREE.Vector3(-0.2, -0.12, 0.36);
  private readonly mateTurn = new THREE.Quaternion();
  private wants = false;
  private readonly way = new HandTurn();

  reset(): void {
    this.reach = this.out = this.over = 0;
    this.aimed = this.wants = false;
    this.cues.length = 0;
    this.way.begin();
  }

  /** In his hand or in the sheath, with nothing between. */
  settle(inHand: boolean): void {
    this.reset();
    if (inHand) this.out = this.over = 1;
  }

  /** It is on its way, or a hand is. */
  get on(): boolean {
    return this.reach > 0 || (this.out > 0 && this.out < 1) || (this.out > 0 && this.over < 1);
  }

  /** How far its boards may be open (0 to 1): in the sheath they are shut. */
  get opens(): number {
    return this.over >= 1 ? 1 : Math.max(0, this.out * 1.5 - 0.5);
  }

  get inSheath(): boolean {
    return this.out <= 0;
  }

  /** `wants`: it is to be in the right hand. `soon`: it will be, and the left hand may go there now. `hurry`: now. */
  step(wants: boolean, soon: boolean, hurry: boolean, dt: number): void {
    this.cues.length = 0;
    this.wants = wants;
    let left = dt;
    const was = this.out;
    /** Moves one share and says how much of the time is left after it. */
    const go = (key: "reach" | "out" | "over", to: 0 | 1, seconds: number, time: number): number => {
      const needs = Math.abs(to - this[key]) * seconds;
      if (needs <= time) {
        this[key] = to;
        return time - needs;
      }
      this[key] += Math.sign(to - this[key]) * (time / seconds);
      return 0;
    };
    if (wants) {
      if (this.over < 1) {
        if (hurry) {
          // (From wherever it is: no way of the left hand is cut short, it only has nothing in it any more.)
          this.out = Math.max(this.out, 1e-3);
          left = go("over", 1, AT_ONCE, left);
        } else {
          left = go("reach", 1, DRAWS.reach, left);
          if (left > 0) left = go("out", 1, DRAWS.rise, left);
          if (left > 0) left = go("over", 1, DRAWS.over, left);
          if (this.over >= 1) this.cues.push(CUES.over);
        }
      }
      if (this.over >= 1) {
        go("reach", 0, hurry || this.out < 1 ? LETS_GO : DRAWS.back, left);
        if (this.reach <= 0) this.out = 1;
      }
      if (was === 0 && this.out > 0) this.cues.push(CUES.leaves);
    } else if (this.out > 0) {
      if (this.over >= 1 && this.reach <= 0) this.aimed = false;
      const rest = Math.min(go("reach", 1, STOWS.takes, left), go("over", 0, STOWS.takes, left));
      if (rest > 0) left = go("out", 0, STOWS.down, rest);
      if (this.out <= 0) go("reach", 0, STOWS.leaves, left);
    } else if (soon) go("reach", 1, DRAWS.reach, left);
    else go("reach", 0, STOWS.leaves, left);
    if (this.reach <= 0) this.way.begin();
  }

  /** The made hold of the right hand in a mirror: the finger through the ring from outside. */
  private make({ holds, look, left, right }: SheathFrame): void {
    if (this.made === holds && this.mixed === left) return;
    this.made = holds;
    this.mixed = left;
    const { wrist, turn, fingers } = holds.axleReverse;
    this.ring.fromArray(look.sockets.ring.at);
    this.wrist.set(-wrist.x, wrist.y, wrist.z);
    _a.copy(right.palmD).applyQuaternion(turn);
    _b.copy(right.palmN).applyQuaternion(turn);
    palmQuaternion(left, _a.setX(-_a.x), _b.setX(-_b.x), this.hand);
    this.fingers.length = 0;
    for (const { x, y, z, w } of fingers) this.fingers.push(new THREE.Quaternion(x, -y, -z, w));
  }

  /** The hand on the ring of a knife that is turned about it by `angle`. */
  private onRing(angle: number, wrist: THREE.Vector3, hand: THREE.Quaternion): void {
    _q.setFromAxisAngle(X, angle);
    wrist.subVectors(this.wrist, this.ring).applyQuaternion(_q).add(this.ring);
    hand.copy(_q).multiply(this.hand);
  }

  /** The angle at which a hand on a knife that stands so looks most like that. */
  private best(left: ArmChain, stands: THREE.Quaternion, fingers: THREE.Vector3, palm: THREE.Vector3): number {
    let most = Number.NEGATIVE_INFINITY;
    let best = 0;
    for (let i = 0; i < 48; i += 1) {
      const angle = (i / 48) * TURN;
      this.onRing(angle, _d, _r);
      _r.premultiply(stands);
      const fits = _e.copy(left.palmD).applyQuaternion(_r).dot(fingers) + 0.6 * _e.copy(left.palmN).applyQuaternion(_r).dot(palm);
      if (fits > most) [most, best] = [fits, angle];
    }
    return best;
  }

  /** The left arm, over whatever it does now. Once both arms are solved, in every frame seen from outside. */
  place(frame: Readonly<SheathFrame>): void {
    this.make(frame);
    const { left, chest, turn, at, stands } = frame;
    const { angles, mate, mateTurn } = this;
    _s.copy(turn).invert();
    // (Put away it goes back from where it was last.)
    if (this.wants) {
      mate.subVectors(frame.goesTo, chest).applyQuaternion(_s);
      mateTurn.copy(_s).multiply(frame.lies);
    }
    if (this.reach <= 0) return;
    // (Once it turns on the finger it goes on to where it set off for.)
    if (!this.aimed || (this.wants && this.out < TURNS_FROM)) {
      this.aimed = true;
      angles[0] = this.best(left, _knife.copy(_s).multiply(stands), TAKES.fingers, TAKES.palm);
      angles[1] = this.best(left, mateTurn, GIVES.fingers, GIVES.palm);
      angles[1] = angles[0] + Math.atan2(Math.sin(angles[1] - angles[0]), Math.cos(angles[1] - angles[0]));
    }
    // At the sheath, in the chest's frame.
    this.onRing(angles[0], _a, _r);
    _a.applyQuaternion(stands).add(at).sub(chest).applyQuaternion(_s);
    _r.premultiply(stands).premultiply(_s);
    // Before the belly: near the right hand, as a hand lies there by itself.
    _b.copy(mate).add(GIVES.at);
    palmQuaternion(left, GIVES.fingers, GIVES.palm, _q);
    const { out } = this;
    const t = smoothstep(out) * 0.6 + out * 0.4;
    // (Out along the case, and round.)
    _c.set(0, 0, -PULLS).applyQuaternion(stands).applyQuaternion(_s).add(_a);
    _d.copy(_b).add(ROUND);
    const wrist = bow(_a, _c, _d, _b, t, _e);
    const hand = _r.slerp(_q, smoothstep((t - 0.2) / 0.8));

    // From where the arm has it now to there.
    left.hand.matrixWorld.decompose(_a, _q, _size);
    _a.sub(chest).applyQuaternion(_s);
    _q.premultiply(_s);
    const share = smoothstep(this.reach);
    wrist.lerpVectors(_a, wrist, share).addScaledVector(CLEARS, 4 * share * (1 - share));
    this.way.turn(_q, hand, share);
    // The elbow too.
    _b.setFromMatrixPosition(left.upper.matrixWorld);
    _c.setFromMatrixPosition(left.fore.matrixWorld).sub(_b);
    _d.setFromMatrixPosition(left.hand.matrixWorld).sub(_b).normalize();
    _c.addScaledVector(_d, -_c.dot(_d)).normalize();
    _d.lerpVectors(ELBOW.down, ELBOW.up, t).normalize().applyQuaternion(turn);
    _c.lerp(_d, share);
    solveArmIK(left, _a.copy(wrist).applyQuaternion(turn).add(chest), _q.premultiply(turn), _c, 1, 0, false);
  }

  /** How far the left hand is round the ring. */
  get hooked(): number {
    return smoothstep((this.reach - HOOKS_FROM) / (1 - HOOKS_FROM));
  }

  /**
   * `knife` stands where the right hand has it, if that has any of it: this puts it where it really is.
   */
  show(frame: Readonly<SheathFrame>, knife: THREE.Object3D): void {
    const { at, stands, left } = frame;
    if (this.over >= 1 || this.out <= 0) return;
    const { angles, out } = this;
    // On the finger, turned about it; near the sheath it is in that still, should the arm have come up short.
    const t = smoothstep((out - TURNS_FROM) / (1 - TURNS_FROM));
    this.onRing(angles[0] + (angles[1] - angles[0]) * t, _a, _q);
    left.hand.updateWorldMatrix(true, false);
    left.hand.matrixWorld.decompose(_b, _r, _size);
    _r.multiply(_q.invert());
    _b.sub(_a.applyQuaternion(_r));
    const loose = smoothstep(out / 0.25);
    _b.lerp(_a.copy(_c.set(0, 0, -0.1 * out / 0.25).applyQuaternion(stands)).add(at), 1 - loose);
    _r.slerp(stands, 1 - loose);
    const share = smoothstep(this.over);
    knife.position.lerpVectors(_b, knife.position, share);
    knife.quaternion.slerp(_r, 1 - share);
    knife.updateMatrixWorld(true);
  }
}

/** A bow from `a` to `d`, setting off toward `b` and coming in from `c`. */
function bow(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const s = 1 - t;
  return out.copy(a).multiplyScalar(s * s * s).addScaledVector(b, 3 * s * s * t).addScaledVector(c, 3 * s * t * t).addScaledVector(d, t * t * t);
}
