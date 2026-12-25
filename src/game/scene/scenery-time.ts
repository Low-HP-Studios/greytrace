import { useFrame } from "@react-three/fiber";

/**
 * The time of the scenery: clouds, sea, palms, buoys. It is real time, so they
 * keep moving behind the pause menu, but not the renderer's own clock: that one
 * goes back to 0 whenever the way frames are paced changes, as it does at every
 * pause with the frame cap on "Monitor rate", and the clouds would jump.
 *
 * It never goes back and never leaps: after a hidden tab or the main menu the
 * sky goes on from where it was.
 */

/** Seconds, as the uniform all scenery shaders share. */
export const sceneryTime = { value: 0 };

/** No frame moves the scenery on by more than this (seconds). */
const LONGEST_STEP_S = 0.1;

/** Exported for the tests. */
export function stepScenery(deltaS: number) {
  sceneryTime.value += Math.min(Math.max(deltaS, 0), LONGEST_STEP_S);
}

/** One per canvas, anywhere in it. */
export function SceneryClock() {
  useFrame((_, delta) => stepScenery(delta), -5000);
  return null;
}
