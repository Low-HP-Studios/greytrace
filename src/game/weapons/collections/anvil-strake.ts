import type { GunLook } from "./index";

/**
 * The bow of a ship: heavy plates end in steps under the muzzle, and a ring of six lights lies behind the cylinder.
 * The lowest plate drops as the cylinder swings out, and shows a light behind it.
 */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, a deep ring in its shots, and six lights behind the cylinder, one for each round. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_anvil_strake.glb",
  sounds: "/assets/audio/weapons/anvil-strake/",
  light: { from: 0, to: 1, round: true, steps: 6 },
  plates: [{ node: "skin_plate_1", turnDeg: 6.5, out: 0.0012, follows: { part: "part_crane", over: 70 } }],
};
