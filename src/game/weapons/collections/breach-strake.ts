import type { GunLook } from "./index";

/**
 * Five shells, five dashes: they lie on the barrel, where one sees them from the hip, and once more
 * on the receiver beside the hand that loads. Nothing leaves this gun in a reload, so no plate opens;
 * each shell that is pushed in lights its dash.
 */
export const look: GunLook = {
  finish: "strake",
  line: "New plates and sounds, and a dash of light for every shell. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_breach_strake.glb",
  sounds: "/assets/audio/weapons/breach-strake/",
  killSound: "squash",
  light: { from: 0, to: 0.2, steps: 5 },
  plates: [],
};
