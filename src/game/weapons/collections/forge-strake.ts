import { held, NO_POSE, PlanBuilder } from "../reloads/plan";
import type { GunLook } from "./index";

const INSPECT_MS = 4200;

/** Held up across the view so that its left side is seen from end to end, then a little nearer to the light. */
const SIDE = held(-16, 11, 56, -0.05, 0.012, -0.03);
const SIDE_LOW = held(-22, 8, 58, -0.052, 0.004, -0.03);
const ALONG = held(-8, 20, 40, -0.03, 0.03, -0.035);

export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_forge_strake.glb",
  sounds: "/assets/audio/weapons/forge-strake/",
  killSound: "squash",
  light: { from: -0.012, to: 0.512 },
  plates: [
    { node: "skin_plate_3", turnDeg: 7, out: 0.003, after: 0 },
    { node: "skin_plate_2", turnDeg: 3.6, out: 0.0015, after: 0.3 },
  ],
  style: {
    // The plates are heard as it seats.
    gain: { magIn: 0.9 },
    // They shut, and the gun gives a little.
    seated: { pose: held(-5, 1.5, 0), afterMs: 60, attackMs: 30, decayMs: 160 },
    spin: [-560, 0, 0],
  },
  inspect: {
    ms: INSPECT_MS,
    // Both hands stay on the gun: it is only turned.
    plan({ ms }) {
      const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
      b.view(0, NO_POSE).view(b.at(560), SIDE).view(b.at(1500), SIDE_LOW).view(b.at(2350), SIDE)
        .view(b.at(2950), ALONG).view(b.at(3350), ALONG).view(b.at(4080), NO_POSE)
        .push(b.at(2440), held(-2, 1, 0), 30, 170);
      return b.done(b.at(4080));
    },
    open: [[700, 0], [1150, 1], [2100, 1], [2420, 0]],
    light: [[560, 1], [900, 0], [1500, 0.02], [1960, 1]],
  },
};
