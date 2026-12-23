import * as THREE from "three";
import { smoothstep } from "./ease";
import { type HumanBody, rollAnkle } from "./human-body";
import { createHumanPose, type HumanPose } from "./human-pose";

/**
 * Standing at ease with nothing in the hands: the weight goes from one leg to the
 * other now and then, and the chest breathes. The arms hang as the body's `holds`
 * say. The head keeps its place within a centimetre or so: this is a target.
 */
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

/** Metres on the 1.65 m body and radians; `hipHeight` as a share of the leg. */
const STAND = { hipHeight: 0.986, footX: 0.095, footZ: -0.045, footApart: 0.012, footYaw: 9 * DEG, chestFront: 0.5 * DEG, headFront: 2 * DEG };
/** On one leg: the hips go out over it and tip down to the free side, the chest comes back over them. */
const EASE = { hipSide: 2.6 * DEG, hipYaw: 2.5 * DEG, chestSide: 3.4 * DEG, chestYaw: 2 * DEG, head: 0.008, drop: 0.004, freeKnee: 7 * DEG };
/** Both legs once, and the part of it that is spent going over. */
const WEIGHT_SECONDS = 15;
const CHANGE_SHARE = 0.12;
const BREATH_SECONDS = 3.75;
/** The head joint sits this far behind the middle of the feet (metres). */
const HEAD_Z = -0.012;

const _ankle = new THREE.Vector3();

/** -1 on the right leg, 1 on the left: it rests on one, then goes over. */
function weightAt(share: number): number {
  const half = (share * 2) % 1;
  const over = 1 - 2 * smoothstep((half - (1 - CHANGE_SHARE * 2)) / (CHANGE_SHARE * 2));
  return share % 1 < 0.5 ? over : -over;
}

export class RelaxedStand {
  readonly pose: HumanPose = createHumanPose();
  private seconds: number;

  /** `offset`: 0 to 1, so that a row of bodies does not breathe as one. */
  constructor(private readonly body: HumanBody, offset = 0) {
    this.seconds = offset * WEIGHT_SECONDS;
  }

  update(dt: number): void {
    const { pose, body } = this;
    this.seconds = (this.seconds + dt) % (WEIGHT_SECONDS * BREATH_SECONDS);
    const weight = weightAt(this.seconds / WEIGHT_SECONDS);
    const breath = Math.sin((TAU * this.seconds) / BREATH_SECONDS);
    const [leg] = body.legs;
    pose.hipHeight = leg.ankleHeight + leg.length * STAND.hipHeight - EASE.drop * Math.abs(weight);
    pose.hips.side = -EASE.hipSide * weight;
    pose.hips.yaw = EASE.hipYaw * weight;
    pose.hips.front = 0;
    pose.chest.side = EASE.chestSide * weight;
    pose.chest.yaw = -EASE.chestYaw * weight;
    pose.chest.front = STAND.chestFront - 0.9 * DEG * breath;
    pose.headTurn.side = 0;
    pose.headTurn.front = STAND.headFront;
    pose.head.x = EASE.head * weight;
    pose.head.z = HEAD_Z;
    for (let i = 0; i < 2; i += 1) {
      const side = i === 0 ? 1 : -1;
      const foot = pose.feet[i];
      foot.yaw = side * STAND.footYaw;
      // The free knee falls in and forward a little.
      foot.kneeYaw = side * (STAND.footYaw - EASE.freeKnee * Math.max(0, -side * weight));
      rollAnkle(body.legs[i], side * STAND.footX, STAND.footZ + side * STAND.footApart, foot.yaw, 0, _ankle);
      foot.x = _ankle.x;
      foot.y = _ankle.y;
      foot.z = _ankle.z;
    }
    body.apply(pose);
  }
}
