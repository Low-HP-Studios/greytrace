import type { GunLook } from "./index";

/** No plates that open: its slide carries them, and the line fills as the slide runs home. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates and sounds, and a light that shows the rounds. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_wren_strake.glb",
  sounds: "/assets/audio/weapons/wren-strake/",
  killSound: "squash",
  // From the rear of the slide.
  light: { from: 0.046, to: 0.17 },
  fillsWithSlide: true,
  plates: [],
  style: { spin: [-420, 0, 0] },
};
