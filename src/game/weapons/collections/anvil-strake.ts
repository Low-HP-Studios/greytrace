import type { GunLook } from "./index";

/**
 * The bow of a ship: heavy plates end in steps under the muzzle, and six lights lie in a ring behind the cylinder,
 * three on each side of the frame: what lies behind the frame, the player would not see from the hip.
 * The lowest plate drops as the cylinder swings out, and shows a light behind it.
 */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, a deep ring in its shots, and six lights behind the cylinder, one for each round. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_anvil_strake.glb",
  sounds: "/assets/audio/weapons/anvil-strake/",
  killSound: "squash",
  light: { from: 0.12, to: 0.88, round: true, gap: 0.328, steps: 6 },
  plates: [{ node: "skin_plate_1", turnDeg: 6.5, out: 0.0012, follows: { part: "part_crane", over: 70 } }],
};
