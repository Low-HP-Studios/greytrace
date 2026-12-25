import * as THREE from "three";
import type { HumanPose } from "./human-pose";

/** What the upper body does over the legs: looks up and down, peeks, holds and aims the gun. */
export type UpperInput = {
  crouch: number;
  lean: number;
  sprint: number;
  aim: number;
  aimPitch: number;
  /** 0 a gun with a stock, 1 a pistol; between the two while they change. */
  pistol: number;
  /** 0 a gun, 1 nothing in the hands. */
  empty: number;
};

const DEG = Math.PI / 180;
const { lerp } = THREE.MathUtils;

/** The peek, fully out. The hips' own way over follows from the head and the bend. */
export const PEEK_TRAVEL = 0.4;
const PEEK = {
  hipTilt: 10 * DEG, chestTilt: 32 * DEG, headTilt: 13 * DEG,
  hipYaw: 3 * DEG, chestYaw: 4 * DEG, drop: 0.028, crouchDrop: -0.01, front: 2 * DEG,
  /**
   * Two hands out on a pistol: with the chest tipped this much less and the far
   * shoulder up, the left arm reaches the gun from below the player's own view.
   */
  pistolChest: 0.6, pistolShoulder: 6 * DEG,
};
/** Heel of the foot the weight leaves. */
export const PEEK_HEEL = 20 * DEG;
/**
 * A pistol points where the chest does, so the chest stays square to the aim, and
 * more upright, following the look: under a chest bent forward the left elbow has
 * no room but in front of the player's eyes.
 */
const PISTOL_CHEST_FOLD = 0.55;
const PISTOL_CHEST_LOOK = 0.42;
const PISTOL_SHOULDER_FORWARD = 4 * DEG;
/**
 * Carried, the barrel is on the aim but for a touch, so a shot at any moment leaves along
 * the gun. In a sprint the stock stays in the shoulder, drawn in and down this much (metres).
 */
const CARRY = 0.6 * DEG;
const SPRINT_CARRY = { down: 0.03, back: 0.004 };
/** The butt before the shoulder; carried it is back a little, so the left arm reaches every fore grip in a run (metres). */
const POCKET_FRONT = 0.055;
const CARRY_BACK = 0.014;
/**
 * Down the sights: the butt comes up in the shoulder, the cheek goes to the stock,
 * the shoulders close up behind the gun and the chest leans into it.
 */
const AIM = {
  pocketUp: 0.042, pocketIn: 0.026, headSide: -8 * DEG, headFront: 5 * DEG, headYaw: -3 * DEG,
  shoulderUp: 6 * DEG, shoulderForward: 6 * DEG, chestFront: 3 * DEG,
};

/** How far the trunk, the head and the gun follow the look up and down. */
const LOOK = { hips: 0.08, chest: 0.42, head: 0.85 };

/**
 * Takes the look up and down out of a finished pose, or puts it back: it comes
 * straight from the mouse, in jolts, so its speed is not the body's.
 */
export function moveLook(input: UpperInput, pose: HumanPose, way: 1 | -1): void {
  const { pistol } = input;
  const look = input.aimPitch * way;
  pose.hips.front -= look * LOOK.hips;
  pose.chest.front -= look * (LOOK.chest * lerp(1, PISTOL_CHEST_FOLD, pistol) + PISTOL_CHEST_LOOK * pistol);
  pose.headTurn.front -= look * LOOK.head;
  pose.gun.turn.front -= look;
}

/** The hips lead a peek, the chest and head follow. */
const late = (lean: number) => lean * (0.55 + 0.45 * Math.abs(lean));

/**
 * Takes the peek's way to the side out of a finished pose, or puts it back: it is
 * eased already, and a wall may cut it short. Eye and body have to keep to it while
 * the legs go over to another motion.
 */
export function moveLean(input: UpperInput, pose: HumanPose, way: 1 | -1): void {
  const { hips, chest, headTurn, gun } = pose;
  const lean = input.lean * way;
  const follow = late(input.lean) * way;
  // To the left is +X.
  pose.head.x -= lean * PEEK_TRAVEL;
  hips.side -= lean * PEEK.hipTilt;
  hips.yaw -= lean * PEEK.hipYaw;
  chest.side -= follow * PEEK.chestTilt * lerp(1, PEEK.pistolChest, input.pistol);
  chest.yaw -= follow * PEEK.chestYaw;
  headTurn.side -= follow * PEEK.headTilt;
  gun.roll += follow * PEEK.headTilt;
}

/** Lays the look pitch and the peek over the trunk, and puts the gun in the shoulder. */
export function upperBody(input: UpperInput, pose: HumanPose): void {
  const { aimPitch, lean, crouch, sprint, aim, pistol } = input;
  const { hips, chest, headTurn, gun } = pose;
  const out = Math.abs(lean);
  chest.front += out * PEEK.front;
  pose.hipHeight -= out * lerp(PEEK.drop, PEEK.crouchDrop, crouch);

  // Two hands out on a pistol: the head stays up behind the sights.
  const cheek = aim * (1 - pistol);
  hips.front -= aimPitch * LOOK.hips;
  chest.front += -aimPitch * LOOK.chest + AIM.chestFront * aim;
  headTurn.yaw = AIM.headYaw * cheek;
  headTurn.side = AIM.headSide * cheek;
  headTurn.front = -aimPitch * LOOK.head + 3 * DEG + AIM.headFront * cheek;

  // Out to the right that shoulder drops: the gun stays at the cheek.
  const under = Math.max(0, late(lean));
  gun.pocket[0] = -0.142 + 0.03 * under + AIM.pocketIn * aim;
  gun.pocket[1] = -0.03 + 0.05 * under + AIM.pocketUp * aim - SPRINT_CARRY.down * sprint;
  gun.pocket[2] = POCKET_FRONT - CARRY_BACK * (1 - aim) - SPRINT_CARRY.back * sprint;
  gun.turn.yaw = 0;
  gun.turn.side = 0;
  gun.turn.front = -aimPitch + CARRY * (1 - aim);
  gun.roll = 0;
  moveLean(input, pose, 1);
  gun.shoulderForward[0] = 21 * DEG + AIM.shoulderForward * aim;
  gun.shoulderForward[1] = 6 * DEG + AIM.shoulderForward * aim;
  gun.shoulderUp[0] = 4 * DEG + AIM.shoulderUp * aim;
  gun.shoulderUp[1] = 5 * DEG + AIM.shoulderUp * aim;
  if (pistol > 0) {
    gun.shoulderUp[0] += under * PEEK.pistolShoulder * pistol;
    gun.shoulderForward[0] = lerp(gun.shoulderForward[0], PISTOL_SHOULDER_FORWARD, pistol);
    chest.front = chest.front * lerp(1, PISTOL_CHEST_FOLD, pistol) - aimPitch * PISTOL_CHEST_LOOK * pistol;
    // Tipped to the side and forward at once, the chest's front swings round: turned back.
    chest.yaw += 0.5 * chest.front * chest.side * pistol;
  }
  if (input.empty > 0) {
    // Nothing to stand behind: the shoulders hang.
    for (let i = 0; i < 2; i += 1) {
      gun.shoulderForward[i] = lerp(gun.shoulderForward[i], 2 * DEG, input.empty);
      gun.shoulderUp[i] = lerp(gun.shoulderUp[i], 0, input.empty);
    }
  }
  gun.elbowLeft[0] = 0.35;
  gun.elbowLeft[1] = -0.93;
  gun.elbowLeft[2] = 0;
  gun.elbowRight[0] = -0.62;
  gun.elbowRight[1] = -0.75;
  gun.elbowRight[2] = -0.25;
}
