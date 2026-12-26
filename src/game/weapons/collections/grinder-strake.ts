import type { GunLook } from "./index";

/** Forty rounds in ten dashes. The plates on the shoulders of the shroud go up with the top cover, also in the inspect. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_grinder_strake.glb",
  sounds: "/assets/audio/weapons/grinder-strake/",
  killSound: "squash",
  light: { from: -0.034, to: 0.538, steps: 10 },
  plates: [
    { node: "skin_plate_2", turnDeg: 0, swingDeg: 38, out: 0.001, follows: { part: "part_cover", over: 60 } },
    { node: "skin_plate_3", turnDeg: 0, swingDeg: 16, out: 0.002, after: 0 },
  ],
  style: {},
};
