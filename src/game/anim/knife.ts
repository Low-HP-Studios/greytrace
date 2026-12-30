/* eslint-disable @typescript-eslint/no-unused-vars -- stand-ins do not use all they are given: goes with them */
import type { MeleeBlow } from "../melee/melee-data";
import type { MeleeView } from "../melee/melee";
import type { PunchBeat, PunchCue, PunchLook } from "./punch";

/**
 * What the trunk, the shoulders and the legs do in a strike with the knife. The beats, the fades from one strike into the
 * next and the way it is laid over the pose are those of the punch (`punch.ts`); here is only how much of what. The
 * hand and the knife are `scene/runtime/knife-strikes.ts`, which goes by the same `PunchBeat`.
 *
 * Stand-ins: the punch's own numbers.
 */
const DEG = Math.PI / 180;

export type KnifeLook = PunchLook & {
  /** 1: he turns to the left into it, as in a punch with the right hand. -1: to the right, back out of it. */
  side: 1 | -1;
};

export const KNIFE_LOOK: Record<MeleeBlow, KnifeLook> = {
  slash: { side: 1, drawnBy: 0.32, wind: 0.4, bodyLeads: 0.85, stopMs: 25, home: 0.86, hips: 10 * DEG, chest: 26 * DEG, front: 5 * DEG, arch: 1 * DEG, shoulder: 10 * DEG },
  back: { side: -1, drawnBy: 0.32, wind: 0.5, bodyLeads: 0.85, stopMs: 25, home: 0.86, hips: 8 * DEG, chest: 22 * DEG, front: 3 * DEG, arch: 1 * DEG, shoulder: 8 * DEG },
  stab: { side: 1, drawnBy: 0.34, wind: 0.35, bodyLeads: 0.85, stopMs: 45, home: 0.86, hips: 11 * DEG, chest: 30 * DEG, front: 8 * DEG, arch: 2 * DEG, shoulder: 15 * DEG },
  flying: { side: 1, drawnBy: 0.5, wind: 0.95, bodyLeads: 0.9, stopMs: 75, home: 0.9, hips: 20 * DEG, chest: 42 * DEG, front: 25 * DEG, arch: 9 * DEG, shoulder: 18 * DEG },
};

/**
 * Once per frame of a strike, after the punch has written `cue` from the numbers above for the right hand: whatever this
 * strike wants to be otherwise. Writes numbers and keeps nothing; `beat` has where in the strike this is.
 */
export function writeKnife(cue: PunchCue, view: MeleeView, _beat: PunchBeat): void {
  if (KNIFE_LOOK[view.blow].side > 0) return;
  cue.hipYaw = -cue.hipYaw;
  cue.chestYaw = -cue.chestYaw;
}
