import type { GunLook } from "./index";

/** Three plates a side for its three shots: each has a light of its own, and in a reload they drop open one after the other. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload, and three lights that flash with the burst. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_lancer_strake.glb",
  sounds: "/assets/audio/weapons/lancer-strake/",
  killSound: "squash",
  light: { from: -0.032, to: 0.178, steps: 3, stepPerShot: true },
  plates: [0, 1, 2].map((i) => ({ node: `skin_plate_${i + 1}`, turnDeg: 5.4, out: 0.0016, after: i * 0.33, takes: 0.33 })),
  openMs: 270,
  style: { gain: { magIn: 0.9 } },
};
