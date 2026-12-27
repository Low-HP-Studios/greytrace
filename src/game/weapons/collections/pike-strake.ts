import type { GunLook } from "./index";

/** One dash of the line for each round. The lid over the port goes with the bolt; the rest opens for the magazine. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_pike_strake.glb",
  sounds: "/assets/audio/weapons/pike-strake/",
  killSound: "squash",
  light: { from: -0.019, to: 0.451, steps: 5 },
  plates: [
    { node: "skin_plate_1", turnDeg: 0, swingDeg: 135, out: 0.0015, follows: { part: "part_bolt", over: 0.035 } },
    { node: "skin_plate_3", turnDeg: 0, swingDeg: 12, out: 0.0015, after: 0 },
    { node: "skin_plate_2", turnDeg: 0, swingDeg: 30, out: 0.002, after: 0.3 },
  ],
  style: { spin: [0, 0, 300] },
};
