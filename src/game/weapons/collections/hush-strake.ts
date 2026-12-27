import type { GunLook } from "./index";

/**
 * Quiet: no plates that open and a dimmer light. That light is cut into ten steps, dashes along the
 * receiver and then a ring in each gap of the silencer. After an empty magazine the blow on the
 * handle lets the bolt go, and the rings light up one after the other.
 */
export const look: GunLook = {
  finish: "strake",
  line: "New plates and sounds, and rings of light that show the rounds. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_hush_strake.glb",
  sounds: "/assets/audio/weapons/hush-strake/",
  killSound: "squash",
  light: { from: -0.0422, to: 0.3618, steps: 10, level: 0.6 },
  fillsWithSlide: true,
  plates: [],
};
