import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { type HumanBody, turnQuaternion } from "../../anim/human-body";
import type { HumanPose, Turn } from "../../anim/human-pose";
import { type Blow, Flinch } from "../../melee/flinch";
import { FLINCH, FLINCH_PLACES, type FlinchRow } from "../../melee/flinch-data";
import type { MeleeHand } from "../../melee/melee";
import type { TargetHitZone, TargetVisualHandle } from "../../target-logic";

/**
 * Puts a flinch (melee/flinch.ts) on the body of a dummy or a bot. With our own motion it goes
 * into the pose before that is put on the bones (`FlinchPose`), with the clips onto the bones of
 * the back after them (`FlinchBones`). Either way it is on the bones as they are drawn, so the
 * hitboxes go along, and nothing here brings a bone's matrix up to date.
 */

const DEG = Math.PI / 180;
/** Height of a hit as a share of the head's: from here up it goes to the chest, all of it this much higher. */
const CHEST_FROM = 0.7;
const CHEST_OVER = 0.14;
/** Where the head of a standing body is while nobody knows it better (metres). */
const HEAD_HEIGHT = 1.45;
/** How much of the chest's turn the hips go along with, and the gun of the chest's turn and tilt. */
const HIPS_TURN = 0.35;
const GUN_TURN = 0.6;
const ROLL_HEAD = 1.5;
/** A flinch makes no leg straighter than this share of its length, or than it is: it would lift the foot. */
const STRAIGHTEST = 0.986;

const _blow: Blow = { zone: "body", left: 0, ahead: 0, chest: 0, side: 1, hand: "left", power: 1 };

/**
 * Somebody hit this target with the hand (`way`: where the blow goes, `power`: 1 for a punch).
 * Not for bullets. A target without a body, as a drone, has no `flinch` and does nothing.
 */
export function flinchTarget(
  handle: TargetVisualHandle | null | undefined,
  { zone, point }: Readonly<{ zone: TargetHitZone; point: Readonly<THREE.Vector3> }>,
  way: Readonly<THREE.Vector3>,
  hand: MeleeHand,
  power: number,
  nowMs: number,
): void {
  if (!handle?.flinch) return;
  const { position, rotation, scale } = handle.root;
  const along = Math.hypot(way.x, way.z);
  const sin = Math.sin(rotation.y);
  const cos = Math.cos(rotation.y);
  // Straight down or up: back, as from in front.
  const x = along > 1e-3 ? way.x / along : sin;
  const z = along > 1e-3 ? way.z / along : cos;
  _blow.zone = zone;
  _blow.left = -x * cos + z * sin;
  _blow.ahead = -x * sin - z * cos;
  _blow.side = -(point.x - position.x) * cos + (point.z - position.z) * sin >= 0 ? 1 : -1;
  const height = (point.y - position.y) / Math.max(1e-3, scale.y * (handle.flinch.body?.head.y ?? HEAD_HEIGHT));
  _blow.chest = smoothstep((height - CHEST_FROM) / CHEST_OVER);
  _blow.hand = hand;
  _blow.power = power;
  handle.flinch.strike(_blow, nowMs);
}

/** The flinch of one target, for as long as its body is mounted. */
export class TargetFlinch extends Flinch {
  /** With our own motion: where its head is, for the height of a hit on one that crouches. */
  body: HumanBody | null = null;
}

/** All places together, for the pose of this frame (degrees and metres). */
const sum = {
  left: 0, ahead: 0, tiltLeft: 0, tiltAhead: 0, headLeft: 0, headAhead: 0, turn: 0, headTurn: 0, sink: 0,
};

function addUp({ now }: Flinch): void {
  sum.left = sum.ahead = sum.tiltLeft = sum.tiltAhead = sum.headLeft = sum.headAhead = sum.turn = sum.headTurn = sum.sink = 0;
  for (let place = 0; place < FLINCH_PLACES.length; place += 1) {
    const row: FlinchRow = FLINCH[FLINCH_PLACES[place]];
    const at = Flinch.placeOf(place);
    const left = now[at];
    const ahead = now[at + 1];
    const turn = now[at + 2] * DEG;
    sum.left += row.hips * left;
    sum.ahead += row.hips * ahead;
    sum.tiltLeft += row.tilt * DEG * left;
    sum.tiltAhead += row.tilt * DEG * ahead;
    sum.headLeft += row.head * DEG * left;
    sum.headAhead += row.head * DEG * ahead;
    const power = Math.hypot(left, ahead);
    if (power > 0) {
      // Across the blow, to the side the fist does not come from.
      const roll = (row.roll * turn) / power;
      sum.tiltLeft += roll * ahead;
      sum.tiltAhead -= roll * left;
      sum.headLeft += ROLL_HEAD * roll * ahead;
      sum.headAhead -= ROLL_HEAD * roll * left;
    }
    sum.turn += row.turn * turn;
    sum.headTurn += row.headTurn * turn;
    sum.sink += row.sink * power;
  }
}

const _hip = new THREE.Vector3();

/** With our own motion: bends the pose just before the body takes it, and then gives it back as it was. */
export class FlinchPose {
  private readonly kept = new Float64Array(17);
  private readonly reach = [0, 0];
  private bent = false;

  constructor(private readonly body: HumanBody, private readonly flinch: TargetFlinch) {
    flinch.body = body;
  }

  readonly bend = (pose: HumanPose): void => {
    const { flinch, body } = this;
    this.bent = flinch.moves;
    if (!flinch.moves) return;
    this.keep(pose);
    addUp(flinch);
    body.placeTrunk(pose);
    const { x, z } = body.hips;
    for (let i = 0; i < 2; i += 1) this.reach[i] = this.reachOf(pose, i);

    tip(pose.chest, sum.tiltLeft, sum.tiltAhead, sum.turn);
    tip(pose.headTurn, sum.headLeft, sum.headAhead, sum.headTurn);
    tip(pose.gun.turn, 0, sum.tiltAhead * GUN_TURN, sum.turn * GUN_TURN);
    pose.hips.yaw += sum.turn * HIPS_TURN;
    pose.hips.side += FLINCH.knee.drop * DEG * flinch.side;
    const knee = flinch.side >= 0 ? 0 : 1;
    pose.feet[knee].kneeYaw -= FLINCH.knee.turn * DEG * flinch.side;
    pose.hipHeight -= sum.sink;
    // The pose hangs from the head: that goes where the bent back leads from the hips.
    body.placeTrunk(pose);
    pose.head.x += x + sum.left - body.hips.x;
    pose.head.z += z + sum.ahead - body.hips.z;
    body.placeTrunk(pose);
    let lower = 0;
    for (let i = 0; i < 2; i += 1) {
      const longest = Math.max(this.reach[i], body.legs[i].length * STRAIGHTEST);
      if (this.reachOf(pose, i) <= longest) continue;
      const foot = pose.feet[i];
      const beside = Math.hypot(foot.x - _hip.x, foot.z - _hip.z);
      lower = Math.max(lower, _hip.y - foot.y - Math.sqrt(Math.max(0, longest ** 2 - beside ** 2)));
    }
    pose.hipHeight -= lower;
  };

  readonly unbend = (pose: HumanPose): void => {
    if (!this.bent) return;
    const { kept } = this;
    let n = 0;
    pose.head.x = kept[n++];
    pose.head.z = kept[n++];
    pose.hipHeight = kept[n++];
    for (let i = 0; i < 4; i += 1) {
      const turn = turnOf(pose, i);
      turn.yaw = kept[n++];
      turn.side = kept[n++];
      turn.front = kept[n++];
    }
    for (let i = 0; i < 2; i += 1) pose.feet[i].kneeYaw = kept[n++];
  };

  private keep(pose: HumanPose): void {
    const { kept } = this;
    let n = 0;
    kept[n++] = pose.head.x;
    kept[n++] = pose.head.z;
    kept[n++] = pose.hipHeight;
    for (let i = 0; i < 4; i += 1) {
      const { yaw, side, front } = turnOf(pose, i);
      kept[n++] = yaw;
      kept[n++] = side;
      kept[n++] = front;
    }
    for (let i = 0; i < 2; i += 1) kept[n++] = pose.feet[i].kneeYaw;
  }

  /** From the hip joint, left in `_hip`, to the ankle, after `placeTrunk`. */
  private reachOf(pose: HumanPose, i: number): number {
    const foot = pose.feet[i];
    this.body.hipJoint(this.body.legs[i], _hip);
    return Math.hypot(foot.x - _hip.x, foot.y - _hip.y, foot.z - _hip.z);
  }
}

function turnOf(pose: HumanPose, i: number): Turn {
  if (i === 0) return pose.hips;
  if (i === 1) return pose.chest;
  return i === 2 ? pose.headTurn : pose.gun.turn;
}

function tip(turn: Turn, left: number, ahead: number, yaw: number): void {
  turn.side += left;
  turn.front += ahead;
  turn.yaw += yaw;
}

/** The back from the hips up, and how much of the chest's bend and of the head's each bone has. */
const BACK: readonly (readonly [bone: string, chest: number, head: number])[] = [
  ["Spine", 0.36, 0], ["Spine1", 0.7, 0], ["Spine2", 1, 0], ["Neck", 0.5, 0.5], ["Head", 0, 1],
];
const _above = new THREE.Quaternion();
const _was = new THREE.Quaternion();
const _bent = new THREE.Quaternion();
const _turnQuat = new THREE.Quaternion();
const _turn: Turn = { yaw: 0, side: 0, front: 0 };

/**
 * With the clips: the same bend of the back and the head, laid over what the clip wrote and taken
 * off again before it goes on, because a clip writes only what changes. The hips and the legs
 * stay the clip's, so a struck leg shows in the back only.
 */
export class FlinchBones {
  private readonly bones: THREE.Object3D[] = [];
  private readonly kept: THREE.Quaternion[] = [];
  /** From the model down to the first of them. */
  private readonly above: THREE.Object3D[] = [];
  private laid = false;

  constructor(model: THREE.Object3D, private readonly flinch: TargetFlinch) {
    for (const [name] of BACK) {
      const bone = model.getObjectByName(name);
      if (bone) this.bones.push(bone);
    }
    if (this.bones.length < BACK.length) this.bones.length = 0;
    for (let node = this.bones[0]?.parent; node && node !== model; node = node.parent) this.above.unshift(node);
    for (let i = 0; i < this.bones.length; i += 1) this.kept.push(new THREE.Quaternion());
  }

  /** In place of `mixer.update`. */
  step(mixer: THREE.AnimationMixer, dt: number, nowMs: number): void {
    const { bones, kept, flinch } = this;
    if (this.laid) for (let i = 0; i < bones.length; i += 1) bones[i].quaternion.copy(kept[i]);
    this.laid = false;
    mixer.update(dt);
    if (!flinch.on) return;
    flinch.take(nowMs);
    if (!flinch.moves) return;
    addUp(flinch);
    _above.identity();
    for (let i = 0; i < this.above.length; i += 1) _above.multiply(this.above[i].quaternion);
    _was.copy(_above);
    for (let i = 0; i < bones.length; i += 1) {
      const { quaternion } = bones[i];
      const [, chest, head] = BACK[i];
      kept[i].copy(quaternion);
      _turn.yaw = sum.turn * chest + sum.headTurn * head;
      _turn.side = sum.tiltLeft * chest + sum.headLeft * head;
      _turn.front = sum.tiltAhead * chest + sum.headAhead * head;
      // Both from the model: as the clip has this bone, and that turned.
      _was.multiply(quaternion);
      _bent.copy(turnQuaternion(_turn, _turnQuat)).multiply(_was);
      quaternion.copy(_above.invert()).multiply(_bent);
      _above.copy(_bent);
    }
    this.laid = true;
  }
}
