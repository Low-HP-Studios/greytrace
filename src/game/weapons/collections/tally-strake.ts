import { held, NO_POSE, PlanBuilder } from "../reloads/plan";
import type { GunLook } from "./index";

const INSPECT_MS = 4800;

/** Held out across the view with its left side up: the three plates open one after the other there. */
const ACROSS = held(24, 8, 58, -0.095, 0.095, -0.1);
const TURNED = held(32, 6, 62, -0.11, 0.1, -0.11);
/** Along the eight marks to the muzzle. */
const ALONG = held(-4, 12, 32, -0.04, 0.03, -0.035);

export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_tally_strake.glb",
  sounds: "/assets/audio/weapons/tally-strake/",
  killSound: "squash",
  // Eight rounds, eight marks: one goes out with every shot.
  light: { from: -0.036, to: 0.406, steps: 8 },
  // Like a hand of cards, from the lowest up. A little longer than on the Forge, so that each is seen by itself.
  plates: [
    { node: "skin_plate_4", turnDeg: 7.2, out: 0.002, after: 0, takes: 0.4 },
    { node: "skin_plate_3", turnDeg: 4.6, out: 0.0015, after: 0.3, takes: 0.4 },
    { node: "skin_plate_2", turnDeg: 1.7, out: 0.001, after: 0.6, takes: 0.4 },
  ],
  openMs: 240,
  style: {
    // The plates are heard as it seats.
    gain: { magIn: 0.9 },
    seated: { pose: held(-3, 1.2, 0), afterMs: 60, attackMs: 30, decayMs: 150 },
  },
  inspect: {
    ms: INSPECT_MS,
    // Both hands stay on the gun: it is only turned.
    plan({ ms }) {
      const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.5);
      b.view(0, NO_POSE).view(b.at(640), ACROSS).view(b.at(1850), TURNED).view(b.at(2650), ACROSS)
        .view(b.at(3350), ALONG).view(b.at(3800), ALONG).view(b.at(4680), NO_POSE)
        .push(b.at(2760), held(-2, 1, 0), 30, 170);
      return b.done(b.at(4680));
    },
    open: [[760, 0], [1700, 1], [2420, 1], [2750, 0]],
    light: [[640, 1], [1000, 0], [2500, 0.02], [3700, 1]],
  },
};
