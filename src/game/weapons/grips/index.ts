import * as THREE from "three";
import type { WeaponId } from "../catalog";
import female from "./f-swat.json";
import male from "./m-noedge.json";

/**
 * How the two hands of a body hold each gun: fixed poses made offline by
 * scripts/blender/make_grips.py and only played back here, so the fingers
 * never move by themselves. Everything is in the gun's own frame (GLB: +X its
 * left, +Y up, +Z along the barrel, the middle of the grip at the origin).
 */

/** Order of the finger bones in a pose; each has the joints 1 to 3. */
export const GRIP_FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"] as const;
export const GRIP_JOINTS = GRIP_FINGERS.length * 3;
/** Where the index finger's joints are in a pose. */
export const INDEX_JOINT = 3;

export type HandGrip = {
  /** The hand bone: its place (metres) and rotation in the gun's frame. */
  wrist: THREE.Vector3;
  turn: THREE.Quaternion;
  /** Local rotations of the finger bones. */
  fingers: readonly THREE.Quaternion[];
};

export type GunGrip = {
  right: HandGrip;
  left: HandGrip;
  /** The strong hand's index finger on the trigger (three joints); `right` has it along the frame. */
  trigger: readonly THREE.Quaternion[];
};

export type HandRecord = { wrist: number[]; turn: number[]; fingers: number[] };
type GunRecord = { right: HandRecord; left: HandRecord; trigger: number[] };

function turns(numbers: readonly number[]): THREE.Quaternion[] {
  const out: THREE.Quaternion[] = [];
  for (let i = 0; i < numbers.length; i += 4) out.push(new THREE.Quaternion().fromArray(numbers, i).normalize());
  return out;
}

export function readHand(record: HandRecord): HandGrip {
  return {
    wrist: new THREE.Vector3().fromArray(record.wrist),
    turn: new THREE.Quaternion().fromArray(record.turn).normalize(),
    fingers: turns(record.fingers),
  };
}

/** Shapes of the left hand away from its hold: on its way, and round a magazine. */
export type HandShape = "open" | "carry";

export type BodyGrips = {
  guns: Partial<Record<WeaponId, GunGrip>>;
  shapes: Record<HandShape, readonly THREE.Quaternion[]>;
};

type BodyRecord = { shapes: Record<HandShape, number[]> } & Partial<Record<WeaponId, GunRecord>>;

function body({ shapes, ...guns }: BodyRecord): BodyGrips {
  return {
    guns: Object.fromEntries(
      Object.entries(guns).map(([gun, record]) => [
        gun,
        { right: readHand(record.right), left: readHand(record.left), trigger: turns(record.trigger) },
      ]),
    ),
    shapes: { open: turns(shapes.open), carry: turns(shapes.carry) },
  };
}

const BODIES: Record<string, BodyGrips> = { "m-noedge": body(male), "f-swat": body(female) };

/** The finger bones of a hold with the finger on the trigger, by name. */
export function gripTurns(grip: GunGrip): Map<string, THREE.Quaternion> {
  const out = new Map<string, THREE.Quaternion>();
  GRIP_FINGERS.forEach((finger, f) => {
    for (let joint = 0; joint < 3; joint += 1) {
      out.set(`RightHand${finger}${joint + 1}`, f === 1 ? grip.trigger[joint] : grip.right.fingers[f * 3 + joint]);
      out.set(`LeftHand${finger}${joint + 1}`, grip.left.fingers[f * 3 + joint]);
    }
  });
  return out;
}

/** The poses of a body; null for a body without any. */
export function getBodyGrips(characterId: string | undefined): BodyGrips | null {
  return (characterId && BODIES[characterId]) || null;
}
