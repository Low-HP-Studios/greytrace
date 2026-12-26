import { held, NO_POSE, PlanBuilder } from "../reloads/plan";
import type { GunLook } from "./index";

const INSPECT_MS = 4400;

/** Held out across the view, far enough to the left that the plates over the magazine are in the picture. */
const ACROSS = held(24, 8, 60, -0.13, 0.095, -0.1);
const TURNED = held(30, 6, 65, -0.165, 0.1, -0.12);
/** Along the lit line to the nose. */
const ALONG = held(-4, 14, 34, -0.04, 0.03, -0.035);

export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_arc_strake.glb",
  sounds: "/assets/audio/weapons/arc-strake/",
  killSound: "squash",
  light: { from: -0.13, to: 0.176 },
  // From the magazine forward: two scales over it lift like gills, then the long plate drops from the lit line.
  plates: [
    { node: "skin_plate_5", turnDeg: 0, swingDeg: 26, out: 0.0015, up: -0.005, after: 0, takes: 0.6 },
    { node: "skin_plate_4", turnDeg: 0, swingDeg: 14, out: 0.001, after: 0.15, takes: 0.6 },
    { node: "skin_plate_2", turnDeg: 3.1, out: 0.0025, after: 0.25 },
  ],
  style: {
    gain: { magIn: 0.9 },
    seated: { pose: held(-4, 1.5, 0), afterMs: 60, attackMs: 30, decayMs: 160 },
    spin: [-420, 0, 0],
  },
  inspect: {
    ms: INSPECT_MS,
    // Both hands stay on the gun: it is only turned.
    plan({ ms }) {
      const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.5);
      b.view(0, NO_POSE).view(b.at(620), ACROSS).view(b.at(1650), TURNED).view(b.at(2350), ACROSS)
        .view(b.at(3050), ALONG).view(b.at(3450), ALONG).view(b.at(4280), NO_POSE)
        .push(b.at(2500), held(-2, 1, 0), 30, 170);
      return b.done(b.at(4280));
    },
    open: [[760, 0], [1300, 1], [2150, 1], [2490, 0]],
    light: [[620, 1], [980, 0], [2250, 0.02], [3150, 1]],
  },
};
