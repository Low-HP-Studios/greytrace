import * as THREE from "three";
import type { WeaponId } from "../../weapons/catalog";
import { type BodyGrips, GRIP_FINGERS, GRIP_JOINTS, type GunGrip, type HandShape, INDEX_JOINT } from "../../weapons/grips";
import { isBodyAnchor, type ReloadFrame } from "../../weapons/reload-choreography";
import { normalizeBoneName } from "../CharacterModel";
import { IK_DEBUG_ENABLED, recordJitterFrame } from "./ik-debug";

/**
 * Puts the finger poses of the held gun (weapons/grips) on the hands. A pose is
 * fixed; the fingers move only on their way from one to another: a new gun, the
 * trigger, a reload's left hand. Runs after the arms are solved.
 */

/** Time constants of the way from one pose to the next (seconds). */
const HOLD_SECONDS = 0.045;
const TRIGGER_SECONDS = 0.022;

/** A reload's hand opens over the first part of a move and closes over the last. */
const LEAVING = 0.12;
const ARRIVING = 0.72;

type Finger = {
  bone: THREE.Bone;
  /** What the clip or the body motion has here, and what was last written over it. */
  base: THREE.Quaternion;
  written: THREE.Quaternion;
  /** The pose now, on its way to the one asked for. */
  pose: THREE.Quaternion;
};

export type GripHand = "Right" | "Left";

export class GripFingers {
  private readonly hands: Record<GripHand, Finger[]>;
  private fresh = true;

  constructor(model: THREE.Object3D, private readonly grips: BodyGrips | null) {
    const bones = new Map<string, THREE.Bone>();
    model.traverse((child) => {
      if ((child as THREE.Bone).isBone) bones.set(normalizeBoneName(child.name).toLowerCase(), child as THREE.Bone);
    });
    const hand = (side: GripHand): Finger[] =>
      GRIP_FINGERS.flatMap((finger) =>
        [1, 2, 3].flatMap((joint) => {
          const bone = bones.get(`${side}Hand${finger}${joint}`.toLowerCase());
          return bone
            ? [{ bone, base: bone.quaternion.clone(), written: new THREE.Quaternion(0, 0, 0, 0), pose: bone.quaternion.clone() }]
            : [];
        })
      );
    this.hands = { Right: hand("Right"), Left: hand("Left") };
  }

  get(gun: WeaponId): GunGrip | null {
    const complete = this.hands.Right.length === GRIP_JOINTS && this.hands.Left.length === GRIP_JOINTS;
    return complete ? this.grips?.guns[gun] ?? null : null;
  }

  /**
   * One frame with `grip` in the hands. The weights are the arms' own; `trigger`:
   * the index finger is on it; `reload`: the left hand is away on its own work; `planted`:
   * it is on a block, flat ("open") or hooked over its edge ("hook").
   */
  apply(
    grip: GunGrip,
    rightWeight: number,
    leftWeight: number,
    trigger: boolean,
    reload: ReloadFrame | null,
    dt: number,
    planted: "open" | "hook" | null = null,
  ): void {
    const hold = this.fresh ? 1 : 1 - Math.exp(-dt / HOLD_SECONDS);
    const pull = this.fresh ? 1 : 1 - Math.exp(-dt / TRIGGER_SECONDS);
    this.fresh = false;
    const { Right, Left } = this.hands;
    const left = planted === "open" ? this.shape("open") : reload && !planted ? this.leftShape(grip, reload) : grip.left.fingers;
    for (let i = 0; i < GRIP_JOINTS; i += 1) {
      const index = i - INDEX_JOINT;
      const isIndex = index >= 0 && index < 3;
      Right[i].pose.slerp(isIndex && trigger ? grip.trigger[index] : grip.right.fingers[i], isIndex ? pull : hold);
      Left[i].pose.slerp(left[i], hold);
      lay(Right[i], rightWeight);
      lay(Left[i], leftWeight);
    }
  }

  /** Open on the way, closing as it arrives. */
  private leftShape(grip: GunGrip, reload: ReloadFrame): readonly THREE.Quaternion[] {
    const { handFrom, handTo, handBlend } = reload;
    const at = handTo === handFrom || handBlend > ARRIVING ? handTo : handBlend < LEAVING ? handFrom : null;
    if (at === "grip") return grip.left.fingers;
    return this.shape(at !== null && (at === "mag" || isBodyAnchor(at)) || reload.magMode === "hand" ? "carry" : "open");
  }

  private shape(shape: HandShape): readonly THREE.Quaternion[] {
    return this.grips!.shapes[shape];
  }

  /** ?ikdebug: notes how the hands and fingers moved on `gun` this frame. */
  record(gun: THREE.Object3D, right: THREE.Object3D | null, left: THREE.Object3D | null, dt: number): void {
    if (!IK_DEBUG_ENABLED) return;
    const { Right, Left } = this.hands;
    recordJitterFrame(gun, right, left, Right.map(({ bone }) => bone), Left.map(({ bone }) => bone), dt);
  }

  /** Empty hands of the body motion, laid on by `weight`: loose fists, the left one flat on a block by `open`. */
  loose(open: number, weight: number): void {
    const fist = this.get("arc");
    if (!fist) return;
    this.fresh = false;
    const { Right, Left } = this.hands;
    const flat = this.shape("open");
    for (let i = 0; i < GRIP_JOINTS; i += 1) {
      const index = i - INDEX_JOINT;
      Left[i].pose.copy(fist.left.fingers[i]).slerp(flat[i], open);
      Right[i].pose.copy(index >= 0 && index < 3 ? fist.trigger[index] : fist.right.fingers[i]);
      lay(Left[i], weight);
      lay(Right[i], weight);
    }
  }

  /** Nothing in the hands: the clip or the motion has the fingers again. */
  release(): void {
    if (this.fresh) return;
    this.fresh = true;
    for (const hand of [this.hands.Right, this.hands.Left]) for (const finger of hand) lay(finger, 0);
  }
}

function lay(finger: Finger, weight: number): void {
  const { bone, base, written, pose } = finger;
  // A clip writes only what changes, so what is on the bone may still be our own.
  if (!bone.quaternion.equals(written)) base.copy(bone.quaternion);
  bone.quaternion.slerpQuaternions(base, pose, Math.min(1, weight));
  written.copy(bone.quaternion);
}
