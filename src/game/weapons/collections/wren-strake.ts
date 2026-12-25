import type { GunLook } from "./index";

/** No plates that open: its slide carries them, and the line fills as the slide runs home. */
export const wrenStrake: GunLook = {
  finish: "strake",
  model: "/assets/weapons/strake/gt_wpn_wren_strake.glb",
  sounds: "/assets/audio/weapons/wren-strake/",
  // From the rear of the slide.
  light: { from: 0.046, to: 0.17 },
  fillsWithSlide: true,
  plates: [],
  style: { spin: [-420, 0, 0] },
};
