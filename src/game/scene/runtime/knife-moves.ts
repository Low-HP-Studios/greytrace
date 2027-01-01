import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import type { HandGrip } from "../../weapons/grips";

/**
 * What the tricks (trick-show.ts) and the strikes (claw-strikes.ts) are made of: a way for the hand, told by the ways the
 * palm and the fingers look, and the knife in a hold of that hand. All of it is worked out from the time alone, so it is the
 * same at every frame rate and can be cut anywhere.
 */

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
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
