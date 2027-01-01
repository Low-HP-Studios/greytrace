import * as THREE from "three";
import { CUPPED_HAND, EASY_HAND, RUNNING_HAND, SPREAD_HAND } from "../../anim/free-arms";
import type { WeaponId } from "../../weapons/catalog";
import { type BodyGrips, GRIP_FINGERS, GRIP_JOINTS, type GunGrip, INDEX_JOINT } from "../../weapons/grips";
import { isHandAway, type ReloadFrame } from "../../weapons/reload-choreography";
import { type GunReloadRig, POUCHES } from "../../weapons/reload-rig";
import type { FingerShape } from "../../weapons/reloads/finger-shapes";
import { GRIP, type HandState, type HandStation, isPouch } from "../../weapons/reloads/plan";
import { normalizeBoneName } from "../CharacterModel";
import { FingerShaper } from "./finger-shaper";
import { IK_DEBUG_ENABLED, recordJitterFrame } from "./ik-debug";

/**
 * Puts the finger poses of the held gun (weapons/grips) on the hands. A pose is
 * fixed; the fingers move only on their way from one to another: a new gun, the
 * trigger, a hand at one of a reload's stations. Runs after the arms are solved.
 */

/** Time constants of the way from one pose to the next (seconds). */
const HOLD_SECONDS = 0.045;
/** A whole hand shuts to a fist, and opens again, in no less than this (seconds). */
const FIST_SHUTS_SECONDS = 0.035;
const FIST_OPENS_SECONDS = 0.13;
/** The left one beside a knife that strikes: it is flung open. */
export const FLUNG_OPEN_SECONDS = 0.045;
const { clamp } = THREE.MathUtils;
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
/** In the order of the made holds (`GRIP_FINGERS`). */
export type KnifeFingers = {
  readonly fingers: readonly THREE.Quaternion[];
  readonly share: number;
  /** 0-1: the knife's motion has the left hand too, and so far it is open with its fingers apart. */
  readonly left: number;
  readonly spread: number;
  /** 0-1: about to take the knife; and it has it, with these fingers. */
  readonly cups: number;
  readonly grips: number;
  readonly leftFingers: readonly THREE.Quaternion[] | null;
};

export class GripFingers {
  private readonly hands: Record<GripHand, Finger[]>;
  private readonly shaper: FingerShaper;
  private fresh = true;
  /** 0-1, left and right: closed to a fist, over whatever the hand does. */
  private readonly fists: [number, number] = [0, 0];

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
    this.shaper = new FingerShaper(model);
  }

  /** Before `apply` or `loose`: how far each hand is a fist (0-1). It gets there no faster than a hand can. */
  setFists(left: number, right: number, dt: number, leftOpens = FIST_OPENS_SECONDS): void {
    const { fists } = this;
    fists[0] = clamp(left, fists[0] - dt / leftOpens, fists[0] + dt / FIST_SHUTS_SECONDS);
    fists[1] = clamp(right, fists[1] - dt / FIST_OPENS_SECONDS, fists[1] + dt / FIST_SHUTS_SECONDS);
  }

  get(gun: WeaponId): GunGrip | null {
    const complete = this.hands.Right.length === GRIP_JOINTS && this.hands.Left.length === GRIP_JOINTS;
    return complete ? this.grips?.guns[gun] ?? null : null;
  }

  /**
   * One frame with `grip` in the hands. The weights are the arms' own; `trigger`:
   * the index finger is on it; `reload`: a hand may be away on its own work, at the stations of `rig`;
   * `planted`: the left hand is on a block, flat ("open") or hooked over its edge ("hook").
   */
  apply(
    grip: GunGrip,
    rightWeight: number,
    leftWeight: number,
    trigger: boolean,
    reload: ReloadFrame | null,
    rig: GunReloadRig,
    dt: number,
    planted: "open" | "hook" | null = null,
    openRight = 0,
    openLeft = 0,
  ): void {
    const hold = this.fresh ? 1 : 1 - Math.exp(-dt / HOLD_SECONDS);
    const pull = this.fresh ? 1 : 1 - Math.exp(-dt / TRIGGER_SECONDS);
    this.fresh = false;
    const { Right, Left } = this.hands;
    const left = planted === "open"
      ? this.shaper.get("Left", "open")
      : (reload && !planted && this.shapeAway("Left", reload.left, reload, rig)) || grip.left.fingers;
    const right = reload && this.shapeAway("Right", reload.right, reload, rig);
    for (let i = 0; i < GRIP_JOINTS; i += 1) {
      const index = i - INDEX_JOINT;
      const isIndex = index >= 0 && index < 3;
      _finger.copy(right ? right[i] : isIndex && trigger ? grip.trigger[index] : grip.right.fingers[i]);
      // Open on the way to a gun in its holster, or off it.
      if (openRight > 0) _finger.slerp(this.shaper.get("Right", "open")[i], openRight);
      Right[i].pose.slerp(_finger, isIndex ? pull : hold);
      _finger.copy(left[i]);
      if (openLeft > 0) _finger.slerp(this.shaper.get("Left", EASY_HAND)[i], openLeft);
      Left[i].pose.slerp(_finger, hold);
      lay(Right[i], rightWeight);
      lay(Left[i], leftWeight);
    }
    this.close();
  }

  /** Open on the way (or round what it carries), closing as it arrives. Null: on its hold. */
  private shapeAway(side: GripHand, hand: HandState, reload: ReloadFrame, rig: GunReloadRig): readonly THREE.Quaternion[] | null {
    if (!isHandAway(hand) || reload.release > 0.5) return null;
    const { from, to, blend, way } = hand;
    const at = to === from || blend > (way?.until ?? ARRIVING) ? to : blend < LEAVING && !way ? from : null;
    if (at === GRIP) return null;
    if (way && (at === null || isPouch(at))) return this.shaper.get(side, way.fingers);
    return this.shaper.get(side, at === null ? carriedFingers(side, reload, rig) : fingersAt(at, rig));
  }

  /** ?ikdebug: notes how the hands and fingers moved on `gun` this frame. */
  record(gun: THREE.Object3D, right: THREE.Object3D | null, left: THREE.Object3D | null, dt: number): void {
    if (!IK_DEBUG_ENABLED) return;
    const { Right, Left } = this.hands;
    recordJitterFrame(gun, right, left, Right.map(({ bone }) => bone), Left.map(({ bone }) => bone), dt);
  }

  /**
   * Empty hands, laid on by `weight`: at ease, lightly closed by `closed` in a run, the left one flat on a block by `open`.
   * `knife`: what the right one has round a knife, and how much of that (`share`); its motion has eased it already. The left one is then as that says.
   */
  loose(open: number, closed: number, weight: number, dt: number, knife: KnifeFingers | null = null): void {
    if (this.hands.Right.length !== GRIP_JOINTS || this.hands.Left.length !== GRIP_JOINTS) return;
    const hold = this.fresh ? 1 : 1 - Math.exp(-dt / HOLD_SECONDS);
    this.fresh = false;
    const { Right, Left } = this.hands;
    const { shaper } = this;
    const flat = shaper.get("Left", "open");
    const left = shaper.get("Left", EASY_HAND);
    const right = shaper.get("Right", EASY_HAND);
    const leftRun = shaper.get("Left", RUNNING_HAND);
    const rightRun = shaper.get("Right", RUNNING_HAND);
    const apart = shaper.get("Left", SPREAD_HAND);
    const cupped = shaper.get("Left", CUPPED_HAND);
    const beside = knife?.left ?? 0;
    const spread = knife?.spread ?? 0;
    for (let i = 0; i < GRIP_JOINTS; i += 1) {
      Left[i].pose.slerp(_finger.copy(left[i]).slerp(leftRun[i], closed * (1 - beside)).slerp(apart[i], spread * beside).slerp(flat[i], open), hold);
      Right[i].pose.slerp(_finger.copy(right[i]).slerp(rightRun[i], closed), hold);
      // (Of the open hand only the thumb is another one.)
      if (knife && knife.cups > 0) Left[i].pose.slerp(cupped[i], knife.cups * beside);
      if (knife?.leftFingers && knife.grips > 0) Left[i].pose.slerp(knife.leftFingers[i], knife.grips * beside);
      lay(Left[i], weight + (1 - weight) * beside);
      if (knife && knife.share > 0) {
        _finger.copy(Right[i].pose);
        Right[i].pose.slerp(knife.fingers[i], knife.share);
        lay(Right[i], weight + (1 - weight) * knife.share);
        // The hand under it opens and closes by itself, and is what is left when the knife goes.
        if (knife.share < 1) Right[i].pose.copy(_finger);
      } else lay(Right[i], weight);
    }
    this.close();
  }

  /** The left hand as that has it, over what it does now: on the ring of a knife in its sheath. */
  layLeft(fingers: readonly THREE.Quaternion[], share: number): void {
    if (share <= 0) return;
    for (let i = 0; i < this.hands.Left.length; i += 1) {
      const { bone, written } = this.hands.Left[i];
      bone.quaternion.slerp(fingers[i], share);
      written.copy(bone.quaternion);
    }
  }

  private close(): void {
    const { fists, hands, shaper } = this;
    for (let side = 0; side < 2; side += 1) {
      const share = fists[side];
      if (share <= 0) continue;
      const name = side === 0 ? "Left" : "Right";
      const shape = shaper.get(name, "fist");
      for (let i = 0; i < GRIP_JOINTS; i += 1) {
        const { bone, written } = hands[name][i];
        bone.quaternion.slerp(shape[i], share);
        written.copy(bone.quaternion);
      }
    }
  }

  /** Nothing in the hands: the clip or the motion has the fingers again. */
  release(): void {
    if (this.fresh) return;
    this.fresh = true;
    for (const hand of [this.hands.Right, this.hands.Left]) for (const finger of hand) lay(finger, 0);
  }
}

const _finger = new THREE.Quaternion();

const fingersAt = (station: HandStation, rig: GunReloadRig): FingerShape =>
  isPouch(station) ? POUCHES[station].fingers : rig.stations[station]?.fingers ?? "open";

/** What the hand does on its way: round the thing it carries, or open. */
function carriedFingers(side: GripHand, reload: ReloadFrame, rig: GunReloadRig): FingerShape {
  for (const { mode, key } of reload.things) {
    if (mode === "hand" && (key.hand === "right") === (side === "Right")) return fingersAt(key.station, rig);
  }
  return "open";
}

function lay(finger: Finger, weight: number): void {
  const { bone, base, written, pose } = finger;
  // A clip writes only what changes, so what is on the bone may still be our own.
  if (!bone.quaternion.equals(written)) base.copy(bone.quaternion);
  bone.quaternion.slerpQuaternions(base, pose, Math.min(1, weight));
  written.copy(bone.quaternion);
}
