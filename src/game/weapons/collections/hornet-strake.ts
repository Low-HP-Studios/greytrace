import type { GunLook } from "./index";

/** Everything beats with the slide: the line runs back with it, and the gills on the compensator lift with every stroke. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates and sounds, gills that beat with every shot, and a light that shows the rounds. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_hornet_strake.glb",
  sounds: "/assets/audio/weapons/hornet-strake/",
  killSound: "squash",
  // From the rear of the slide.
  light: { from: 0.045, to: 0.166 },
  fillsWithSlide: true,
  // The slide stays back on the last round, so they stand open until the new magazine is in and it runs home.
  plates: [{ node: "skin_plate_1", turnDeg: 0, swingDeg: 17, out: 0.0006, follows: { part: "part_bolt", over: 0.02 } }],
  style: { spin: [-300, 0, 160] },
};
