import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { HandGrip } from "../../weapons/grips";
import type { MeleeHold, Place } from "../../weapons/melee-looks";

/**
 * What the tricks (trick-show.ts) and the strikes (claw-strikes.ts) are made of: a way for the hand, told by the ways the
 * palm and the fingers look, and the knife in a hold of that hand. All of it is worked out from the time alone, so it is the
 * same at every frame rate and can be cut anywhere.
 */

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _basis = new THREE.Matrix4();
/** Across the knife: about this it spins. */
export const FLAT: Readonly<THREE.Vector3> = new THREE.Vector3(1, 0, 0);

/** A place with a turn: of the hand (its bone) or of the knife (its grip). */
export type Spot = { readonly at: THREE.Vector3; readonly turn: THREE.Quaternion };
export const createSpot = (): Spot => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion() });

/** How far `t` is from `from` to `to`, softly. */
export const between = (t: number, from: number, to: number) => smoothstep((t - from) / (to - from));

/** The turn of the hand bone whose fingers point `along` and whose palm looks to `palm`. */
export function turnHand(along: THREE.Vector3, palm: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _y.copy(along).normalize();
  _x.copy(palm).addScaledVector(_y, -palm.dot(_y)).normalize().negate();
  _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
}

/** Where the hand is at a moment: this place `on` the knife, held in this way, is `at` a place in the frame of his aim. */
export type HandKey = { ms: number; hold: MeleeHold; on: Place; at: Place; along: Place; palm: Place };

/** wrist, along, palm */
const NUMBERS = 9;

export class HandWay {
  private holds: Record<MeleeHold, HandGrip> | null = null;
  private readonly values: Float64Array;
  private readonly slopes: Float64Array;

  constructor(private readonly keys: readonly HandKey[]) {
    this.values = new Float64Array(keys.length * NUMBERS);
    this.slopes = new Float64Array(keys.length * NUMBERS);
  }

  /** For the holds of this body: does nothing when they are the ones of last time. */
  fit(holds: Record<MeleeHold, HandGrip>): void {
    if (holds === this.holds) return;
    this.holds = holds;
    const { keys, values, slopes } = this;
    keys.forEach((key, i) => {
      const { wrist, turn } = holds[key.hold];
      turnHand(_v.fromArray(key.along), _w.fromArray(key.palm), _q);
      _y.fromArray(key.on).sub(wrist).applyQuaternion(_r.copy(turn).invert()).applyQuaternion(_q).negate().add(_x.fromArray(key.at));
      _y.toArray(values, i * NUMBERS);
      _v.normalize().toArray(values, i * NUMBERS + 3);
      _w.addScaledVector(_v, -_w.dot(_v)).normalize().toArray(values, i * NUMBERS + 6);
    });
    // Soft through every key, still at the first and the last.
    for (let i = 1; i < keys.length - 1; i += 1) {
      for (let n = 0; n < NUMBERS; n += 1) {
        const [before, here, after] = [values[(i - 1) * NUMBERS + n], values[i * NUMBERS + n], values[(i + 1) * NUMBERS + n]];
        const [came, goes] = [(here - before) / (keys[i].ms - keys[i - 1].ms), (after - here) / (keys[i + 1].ms - keys[i].ms)];
        // Where it turns back it stands for a moment, and it never overshoots a key.
        slopes[i * NUMBERS + n] = came * goes <= 0 ? 0 : (2 * came * goes) / (came + goes);
      }
    }
  }

  at(ms: number, out: Spot): Spot {
    const { keys, values, slopes } = this;
    let i = 0;
    while (i < keys.length - 2 && ms > keys[i + 1].ms) i += 1;
    const span = keys[i + 1].ms - keys[i].ms;
    const t = THREE.MathUtils.clamp((ms - keys[i].ms) / span, 0, 1);
    const [a, b] = [i * NUMBERS, (i + 1) * NUMBERS];
    const far = t * t * (3 - 2 * t);
    const leaves = t * (1 - t) * (1 - t) * span;
    const comes = t * t * (t - 1) * span;
    const read = (n: number) => values[a + n] * (1 - far) + values[b + n] * far + slopes[a + n] * leaves + slopes[b + n] * comes;
    out.at.set(read(0), read(1), read(2));
    turnHand(_v.set(read(3), read(4), read(5)), _w.set(read(6), read(7), read(8)), out.turn);
    return out;
  }
}

/** Turns it about an axis of its own through a place on it. */
export function turnAbout(spot: Spot, place: THREE.Vector3, axis: Readonly<THREE.Vector3>, angle: number): void {
  _x.copy(place).applyQuaternion(spot.turn).add(spot.at);
  spot.turn.multiply(_r.setFromAxisAngle(axis, angle));
  spot.at.copy(place).applyQuaternion(spot.turn).negate().add(_x);
}

/** The knife in this hold of a hand. */
export function heldBy(hand: Spot, grip: HandGrip, out: Spot): Spot {
  out.turn.copy(hand.turn).multiply(_q.copy(grip.turn).invert());
  out.at.copy(grip.wrist).applyQuaternion(out.turn).negate().add(hand.at);
  return out;
}
