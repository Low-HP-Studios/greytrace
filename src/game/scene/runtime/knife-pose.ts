import * as THREE from "three";
import type { KnifeCue } from "../../audio/knife-sounds";
import type { MeleeStrike } from "../../melee/melee";
import { GRIP_JOINTS, type HandGrip } from "../../weapons/grips";
import type { KnifeStance } from "../../melee/knife-stance";
import type { Moving } from "./knife-carry";
import type { MeleeHold, MeleeLook, MeleeRest } from "../../weapons/melee-looks";
import { createShownHand, type ShownHand } from "./fist-ways";

/**
 * The left hand beside the knife, told like the hands of the fists: out to its own side (so what is on his right is less
 * than 0), up and ahead. With `weight` 1 the wrist is exactly there, from his eye in the frame of his aim, in both views and
 * in metres of the world like the knife itself; at 0 the guard of the fists has the hand. `spread` 0-1: open, its fingers
 * apart and easy; `shut` goes over it. `grips` 0-1: round the knife, which it has taken for a moment; `cups` 0-1: open and about to.
 */
export type OpenHand = ShownHand & { spread: number; grips: number; cups: number };
export const createOpenHand = (): OpenHand => ({ ...createShownHand(), spread: 0, grips: 0, cups: 0 });

/**
 * What the makers of the knife's motions write and `knife-hand.ts` puts on the bones and the model: `claw-strikes.ts` for
 * what it does to others, `trick-show.ts` for the draw, the way away, the tricks and the small life at rest.
 *
 * Everything is in the frame of his aim, in both views: the origin is his own eye, +X his right, +Y up, +Z back, so
 * the crosshair is on -Z. Metres in the world. `KnifeHand` turns it into the world and back.
 */
export type KnifePose = {
  /** The knife in its own frame (melee-looks/index.ts): the middle of the grip, +Z the tip, +Y the spine. */
  readonly at: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  /** How the hand has it: from one of the made holds to another one (0-1). Where the knife goes, the hand goes. */
  hold: MeleeHold;
  toHold: MeleeHold;
  toShare: number;
  /**
   * The hand and the knife each go their own way: the wrist is at `wrist` and the hand turned by `palm`, whatever the
   * holds say of it, and those give the fingers alone. For a knife that leaves the hand, or changes its place in it.
   */
  free: boolean;
  readonly wrist: THREE.Vector3;
  readonly palm: THREE.Quaternion;
  /** The motion bends the fingers itself (`fingers`), whatever the holds say. */
  bends: boolean;
  readonly fingers: THREE.Quaternion[];
  /** So fast it turns round the finger (radians a second), for the streak of its edge. */
  spins: number;
  /** 0-1: the arm goes with it. At 0 the arm is as if the hand were empty, and the knife is where `at` says without a hand. */
  hand: number;
  /** Drawn at all. */
  shown: boolean;
  /** 0-1: how far his shoulder may come ahead when the arm is too short, 1 as for a punch. */
  shoulder: number;
  /** Which way the elbow goes, and how much of that (0-1): at 0 it finds its own way. */
  readonly elbow: THREE.Vector3;
  elbowShare: number;
  /**
   * 0-1: before his own eyes the forearm comes from exactly there, `fore` from the wrist to the elbow, and what is behind the
   * elbow is out of the picture. The shoulder, which he does not see, is where that needs it.
   */
  arm: number;
  readonly fore: THREE.Vector3;
  /**
   * The left hand. In a frame the carrying writes it first, then a strike or a trick may write over it or let it be. Whatever
   * jumps in it is made soft (`KnifeLeft`): write where the hand belongs and nothing else.
   */
  readonly left: OpenHand;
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
  at: new THREE.Vector3(), turn: new THREE.Quaternion(), hold: "reverse", toHold: "reverse", toShare: 0, hand: 1, shown: true,
  free: false, wrist: new THREE.Vector3(), palm: new THREE.Quaternion(), bends: false, fingers: Array.from({ length: GRIP_JOINTS }, () => new THREE.Quaternion()),
  spins: 0, shoulder: 0, elbow: new THREE.Vector3(0.35, -0.9, 0), elbowShare: 0, arm: 0, fore: new THREE.Vector3(0.4, -0.7, 0.6), left: createOpenHand(), lights: [], flat: 0, grown: 0, claps: false, opens: 0, softened: false, sounds: [],
});

/** What they are told. The same object in every frame: read it, never write it, never keep it. */
export type KnifeFrame = {
  look: MeleeLook;
  /** The places before his own eyes of this body. */
  rest: Record<MeleeHold, MeleeRest>;
  holds: Record<MeleeHold, HandGrip>;
  /** Seconds since the last frame, 0 in a still one: nothing may move then. */
  dt: number;
  /** 0-1: seen by himself; from outside 0. After V it goes from one to the other in about a quarter of a second. */
  own: number;
  /** Down in the world, and how fast he goes (m/s): what hangs and what rests goes by them. */
  readonly down: THREE.Vector3;
  speed: number;
  /** Crouched, sliding, in the air, in a sprint, just landed: how much, and for how long. */
  stance: KnifeStance;
  /** What that does to his hands, whatever else they do: steps, a jump, a landing, the shaking of a slide. */
  readonly moving: Moving;
  /** Where the hit is to be (`MeleeView.aim`), and what is there: the tip or the edge goes up to it and no further. */
  readonly aim: THREE.Vector3;
  meets: MeleeStrike["kind"];
  /** The joint of the right shoulder, and how far a wrist can be from it with the arm straight. */
  readonly shoulder: THREE.Vector3;
  arm: number;
  /** Both hands as they were shown in the frame before; null while the right one had no knife. */
  last: { readonly wrist: THREE.Vector3; readonly quat: THREE.Quaternion; readonly left: Readonly<OpenHand> } | null;
};

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/** The turn of a knife whose blade and spine look these ways. */
export function turnTo(blade: Readonly<THREE.Vector3Tuple>, spine: Readonly<THREE.Vector3Tuple>, out: THREE.Quaternion): THREE.Quaternion {
  _z.fromArray(blade).normalize();
  _y.fromArray(spine);
  _y.addScaledVector(_z, -_y.dot(_z)).normalize();
  _x.crossVectors(_y, _z);
  return out.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z));
}
