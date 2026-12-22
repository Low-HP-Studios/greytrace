import type * as THREE from "three";
import type { LabCommand } from "./states";

/**
 * One frame's request to a motion. The names follow the Phase 2 AnimationInput
 * contract (src/sim/contracts.ts), so a driver that works here can later be fed
 * from the game: only plain numbers, no controller, camera or key state.
 */
export type MotionInput = {
  command: LabCommand;
  /** Ground speed, m/s, and its two parts in the aim frame: after a key it lags the command. */
  speed: number;
  velocityRight: number;
  velocityForward: number;
  /** Seconds since the crouch key last changed. */
  crouchChangedS: number;
  /** Eased 0..1, as the game's camera eases it. */
  crouch: number;
  /** Eased -1..1, + right. */
  lean: number;
  /** Aiming down the sights, eased 0..1 as the game's camera eases it. */
  aim: number;
  /** Radians, + up; and in the world, + left. */
  aimPitch: number;
  aimYaw: number;
  /** Standing on something; vertical speed in m/s, + up. */
  grounded: boolean;
  verticalSpeed: number;
  /** In the game's slide. */
  sliding: boolean;
  /** The body as the first-person player wears it. */
  firstPerson: boolean;
  /** A gun held in the pistol stance. */
  pistol: boolean;
};

/** Where the first-person eye goes, to the right of the aim and above the player's feet (metres); + roll tips it left. */
export type EyePose = { right: number; height: number; roll: number };

/**
 * Turns a MotionInput into a pose. The lab owns everything around it: the
 * ground, the cameras, the gun and the hands on it. All bones a driver or the
 * hand solver touches are put back to the driver's own last pose before the
 * next step, so `step` never sees corrections from the frame before.
 */
export interface MotionDriver {
  /** Shown over the view: what is playing. */
  describe(): string;
  /** Jump straight to the settled pose for `input`, at the start of its cycle. */
  settle(input: MotionInput): void;
  /** Advance the motion by `dt` seconds and write the bones. */
  step(input: MotionInput, dt: number): void;
  /** Bone changes on top of the motion (aim, lean), written after `step`. */
  adjust?(input: MotionInput): void;
  /** Yaw of the whole body from the aim, radians, + left. */
  bodyYaw(input: MotionInput): number;
  eye(input: MotionInput, out: EyePose): void;
  /** Seconds of one full cycle of the settled motion. */
  cycleSeconds(): number;
}

export type MotionBody = {
  /** The character, feet at y 0, facing +Z, scaled to the game's height. */
  model: THREE.Object3D;
};
