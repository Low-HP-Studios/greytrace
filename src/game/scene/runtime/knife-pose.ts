import * as THREE from "three";
import type { KnifeCue } from "../../audio/knife-sounds";
import type { MeleeStrike } from "../../melee/melee";
import type { HandGrip } from "../../weapons/grips";
import type { MeleeHold, MeleeLook, MeleeRest } from "../../weapons/melee-looks";

/**
 * What the makers of the knife's motions write and `knife-hand.ts` puts on the bones and the model: `knife-strikes.ts`
 * and, for a karambit, `claw-strikes.ts` for what it does to others, `knife-show.ts` for the draw, the way away, the look at it and the small life at rest, and
 * `trick-show.ts` in its place for a karambit.
 *
 * Everything is in the frame of his aim, in both views: the origin is his own eye, +X his right, +Y up, +Z back, so
 * the crosshair is on -Z. Metres in the world. `KnifeHand` turns it into the world and back.
 */
export type KnifePose = {
  /** The knife in its own frame (melee-looks/index.ts): the middle of the grip, +Z the tip, +Y the spine. Without `spin`. */
  readonly at: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  /** How the hand has it: from one of the made holds to another one (0-1). Where the knife goes, the hand goes. */
  hold: MeleeHold;
  toHold: MeleeHold;
  toShare: number;
  /** The hand stays and the knife turns about its own +X through the finger ring (radians). Clear of the fingers with `axle`. */
  spin: number;
  /**
   * The hand and the knife each go their own way: the wrist is at `wrist` and the hand turned by `palm`, whatever the
   * holds say of it, and those give the fingers alone. For a knife that leaves the hand, or changes its place in it.
   */
  free: boolean;
  readonly wrist: THREE.Vector3;
  readonly palm: THREE.Quaternion;
  /** The shackle about its pin (radians, at most `look.ring.turns` degrees to each side). */
  ring: number;
  /** 0-1: the arm goes with it. At 0 the arm is as if the hand were empty, and the knife is where `at` says without a hand. */
  hand: number;
  /** Drawn at all. */
  shown: boolean;
  /** 0-1: how far his shoulder may come ahead when the arm is too short, 1 as for a punch, up to 1.4 for the one in the air. */
  shoulder: number;
  /** 0-1: drawn where it really is and not at the size of a held thing. 1 whenever it touches something of the world. */
  real: number;
  /** Which way the elbow goes, and how much of that (0-1): at 0 it finds its own way. */
  readonly elbow: THREE.Vector3;
  elbowShare: number;
  /**
   * 0-1: before his own eyes the forearm comes from exactly there, `fore` from the wrist to the elbow, and what is behind the
   * elbow is out of the picture. The shoulder, which he does not see, is where that needs it.
   */
  arm: number;
  readonly fore: THREE.Vector3;
  /** The bars and, last, the slot. Comes filled with what the hits and the last kill make of them. */
  readonly lights: number[];
  /** 0-1: the fingers are straight, for a knife that lies on their backs. */
  flat: number;
  /** 0-1: how far a row of tricks has grown, and the boards of its fan clap shut in this frame. */
  grown: number;
  claps: boolean;
  /** 0-1: from their place at rest all the way open, for a strike. */
  opens: number;
  /** The motion that begins in this frame goes on from the one before by itself: nothing has to be mixed. */
  softened: boolean;
  /** Noises to begin in this frame. Comes empty. Use fixed objects, nothing new per frame. */
  readonly sounds: Readonly<KnifeCue>[];
};

export const createKnifePose = (): KnifePose => ({
  at: new THREE.Vector3(), turn: new THREE.Quaternion(), hold: "fist", toHold: "fist", toShare: 0, spin: 0, ring: 0, hand: 1, shown: true,
  free: false, wrist: new THREE.Vector3(), palm: new THREE.Quaternion(),
  shoulder: 0, real: 0, elbow: new THREE.Vector3(0.35, -0.9, 0), elbowShare: 0, arm: 0, fore: new THREE.Vector3(0.4, -0.7, 0.6), lights: [], flat: 0, grown: 0, claps: false, opens: 0, softened: false, sounds: [],
});

/** What they are told. The same object in every frame: read it, never write it, never keep it. */
export type KnifeFrame = {
  look: MeleeLook;
  /** The places before his own eyes of this body. */
  rest: Record<MeleeHold, MeleeRest>;
  holds: Record<MeleeHold, HandGrip>;
  nowMs: number;
  /** Seconds since the last frame, 0 in a still one: nothing may move then. */
  dt: number;
  /** 0-1: seen by himself; from outside 0. After V it goes from one to the other in about a quarter of a second. */
  own: number;
  /** Down in the world, and how fast he goes (m/s): what hangs and what rests goes by them. */
  readonly down: THREE.Vector3;
  speed: number;
  /** Where the hit is to be (`MeleeView.aim`), and what is there: the tip or the edge goes up to it and no further. */
  readonly aim: THREE.Vector3;
  meets: MeleeStrike["kind"];
  /** The joint of the right shoulder, and how far a wrist can be from it with the arm straight. */
  readonly shoulder: THREE.Vector3;
  arm: number;
};

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _spun = new THREE.Quaternion();
const _off = new THREE.Vector3();
const FLAT = new THREE.Vector3(1, 0, 0);

/** The turn of a knife whose blade and spine look these ways. */
export function turnTo(blade: Readonly<THREE.Vector3Tuple>, spine: Readonly<THREE.Vector3Tuple>, out: THREE.Quaternion): THREE.Quaternion {
  _z.fromArray(blade).normalize();
  _y.fromArray(spine);
  _y.addScaledVector(_z, -_y.dot(_z)).normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
}

/** The place and turn of the knife itself, `spin` counted in, for the place and turn its hold goes by. */
export function spinKnife(look: MeleeLook, at: THREE.Vector3, turn: THREE.Quaternion, spin: number, outAt: THREE.Vector3, outTurn: THREE.Quaternion): void {
  _spun.setFromAxisAngle(FLAT, spin);
  _off.fromArray(look.sockets.ring.at).applyQuaternion(turn).add(at);
  outTurn.copy(turn).multiply(_spun);
  outAt.fromArray(look.sockets.ring.at).applyQuaternion(outTurn).negate().add(_off);
}

/** Moves the knife, turned as it is and not spun, until this place on it (`at` of a socket) is at `target`. */
export function bringTo(pose: KnifePose, place: readonly [number, number, number], target: THREE.Vector3): void {
  pose.at.fromArray(place).applyQuaternion(pose.turn).negate().add(target);
}
