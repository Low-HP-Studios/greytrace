import type { GunLook } from "./index";

/** Two rounds, so the line has two halves. The lid over the port goes with the bolt, as on the Pike. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_kestrel_strake.glb",
  sounds: "/assets/audio/weapons/kestrel-strake/",
  light: { from: -0.014, to: 0.436, steps: 2 },
  plates: [
    { node: "skin_plate_1", turnDeg: 0, swingDeg: 120, out: 0.0015, follows: { part: "part_bolt", over: 0.035 } },
    { node: "skin_plate_3", turnDeg: 0, swingDeg: 12, out: 0.0015, after: 0 },
    { node: "skin_plate_2", turnDeg: 0, swingDeg: 34, out: 0.002, after: 0.3 },
  ],
  style: { spin: [0, 0, 300] },
};
