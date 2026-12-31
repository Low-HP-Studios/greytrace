import * as THREE from "three";
import { leftOf, toTurn, toWay } from "./trick-show";

/** The hand, and the knife in it. */
export type Flowing = {
  readonly wrist: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  readonly inHand: THREE.Vector3;
  readonly inHandTurn: THREE.Quaternion;
};

/** One of them: what it was last, how fast, and what of both the new motion has too much of. */
class Kept<T extends THREE.Vector3 | THREE.Quaternion> {
  readonly last: T;
  readonly speed = new THREE.Vector3();
  readonly off = new THREE.Vector3();
  readonly offSpeed = new THREE.Vector3();
  constructor(empty: T) {
    this.last = empty;
  }
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
/** No faster than this a speed is taken over: metres and radians a second. */
const MOST = { at: 9, turn: 40 };

/**
 * One motion of the knife goes over into the next one with its place and its speed, wherever it is cut: what the new one
 * lacks of both dies away. So a strike flows out of the one before it, and nothing stops in one frame.
 */
export class KnifeFlow {
  private readonly wrist = new Kept(new THREE.Vector3());
  private readonly quat = new Kept(new THREE.Quaternion());
  private readonly inHand = new Kept(new THREE.Vector3());
  private readonly inHandTurn = new Kept(new THREE.Quaternion());
  private seconds = 0;
  private pace = 0;
  private lasting = false;

  /** Nothing goes on from here. */
  stop(): void {
    this.pace = 0;
    this.lasting = false;
  }

  /**
   * Once per frame with what this frame came to, which it changes. `begins`: another motion began in it, and takes over at
   * this pace (gone after about 5 / pace seconds).
   */
  step(now: Flowing, begins: number, dt: number): void {
    if (begins > 0 && this.lasting) {
      this.pace = begins;
      this.seconds = 0;
      for (const key of ["wrist", "inHand"] as const) {
        const kept = this[key];
        kept.off.copy(kept.last).addScaledVector(kept.speed, dt).sub(now[key]);
        kept.offSpeed.copy(kept.speed);
      }
      for (const key of ["quat", "inHandTurn"] as const) {
        const kept = this[key];
        toTurn(_v.copy(kept.speed).multiplyScalar(dt), _q).multiply(kept.last);
        toWay(_q.multiply(_r.copy(now[key]).invert()), kept.off);
        kept.offSpeed.copy(kept.speed);
      }
    } else this.seconds += dt;
    if (this.pace > 0) {
      const { pace, seconds } = this;
      for (const key of ["wrist", "inHand"] as const) now[key].add(leftOf(this[key].off, this[key].offSpeed, pace, seconds, _v));
      for (const key of ["quat", "inHandTurn"] as const) now[key].premultiply(toTurn(leftOf(this[key].off, this[key].offSpeed, pace, seconds, _v), _q));
      if (pace * seconds > 12) this.pace = 0;
    }
    if (dt > 0 && this.lasting) {
      for (const key of ["wrist", "inHand"] as const) this[key].speed.subVectors(now[key], this[key].last).multiplyScalar(1 / dt).clampLength(0, MOST.at);
      for (const key of ["quat", "inHandTurn"] as const) {
        toWay(_q.copy(now[key]).multiply(_r.copy(this[key].last).invert()), this[key].speed).multiplyScalar(1 / dt).clampLength(0, MOST.turn);
      }
    }
    for (const key of ["wrist", "inHand"] as const) this[key].last.copy(now[key]);
    for (const key of ["quat", "inHandTurn"] as const) this[key].last.copy(now[key]);
    this.lasting = true;
  }
}
const _r = new THREE.Quaternion();
