import type { Plan } from "./plan";

/**
 * A pistol is held out at the arm's length the player is used to, also in a
 * reload. By itself a plan holds the gun, in every pose, where the left hand
 * could reach every station of it, which brings a pistol 4 to 7 cm nearer. Here
 * the poses say the distance (`back`), and each station is reached in the pose
 * it is used in: watch "hand short of its place" when a pose changes.
 */
export function atArmsLength(plan: Plan): Plan {
  plan.reach = [];
  return plan;
}
