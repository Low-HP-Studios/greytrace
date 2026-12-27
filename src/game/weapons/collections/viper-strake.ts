import { held } from "../reloads/plan";
import { viper } from "../reloads/viper";
import type { GunLook } from "./index";

/** The hatch over the magazine drops as both magazines leave the gun, and claps up with the slap that seats the new one. */
export const look: GunLook = {
  finish: "strake",
  line: "New plates, sounds and reload. Shoots exactly like the normal gun.",
  model: "/assets/weapons/strake/gt_wpn_viper_strake.glb",
  sounds: "/assets/audio/weapons/viper-strake/",
  killSound: "squash",
  light: { from: -0.022, to: 0.216 },
  plates: [{ node: "skin_plate_3", turnDeg: 7, out: 0.002, up: -0.007, takes: 1 }],
  openMs: 110,
  style: {
    gain: { magSlap: 0.9 },
    seated: { pose: held(-3.5, 1.5, 0), afterMs: 55, attackMs: 25, decayMs: 130 },
    spin: [-300, 0, 60],
  },
  // The gun's own look, which slides the magazine out by half and knocks it home: the hatch goes with it.
  inspect: {
    ms: viper.inspectMs,
    plan: viper.inspect,
    open: [[610, 0], [760, 1], [1540, 1], [1650, 0]],
    light: [[610, 1], [840, 0], [1545, 0], [1900, 1]],
  },
};
