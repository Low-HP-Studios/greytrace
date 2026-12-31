import type { MeleeBlow } from "../melee/melee-data";
import type { MeleeView } from "../melee/melee";
import { smoothstep } from "./ease";
import type { KickFoot, PunchBeat, PunchCue, PunchLook } from "./punch";

/**
 * What the trunk, the shoulders and the legs do in a strike with the knife. The beats, the fades from one strike into the
 * next and the way it is laid over the pose are those of the punch (`punch.ts`); here is only how much of what. The
 * hand and the knife are `scene/runtime/claw-strikes.ts`.
 */
const DEG = Math.PI / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export type KnifeLook = PunchLook & {
  /** 1: he turns to the left into it, as in a punch with the right hand. -1: to the right, back out of it. */
  side: 1 | -1;
  /** His picture tips by this much at the hit, more than 0 to his left, and a share of it the other way before (radians). */
  tips: number;
};

export const KNIFE_LOOK: Record<MeleeBlow, KnifeLook> = {
  slash: { tips: 2.4 * DEG, side: 1, wind: 0.5, bodyLeads: 0.85, stopMs: 25, home: 0.86, hips: 10 * DEG, chest: 26 * DEG, front: 5 * DEG, arch: 1 * DEG, shoulder: 10 * DEG },
  back: { tips: -2.2 * DEG, side: -1, wind: 0.9, bodyLeads: 0.85, stopMs: 25, home: 0.86, hips: 5 * DEG, chest: 13 * DEG, front: 3 * DEG, arch: 1 * DEG, shoulder: 8 * DEG },
  stab: { tips: 1.6 * DEG, side: 1, wind: 0.35, bodyLeads: 0.85, stopMs: 45, home: 0.86, hips: 11 * DEG, chest: 30 * DEG, front: 8 * DEG, arch: 2 * DEG, shoulder: 15 * DEG },
  flying: { tips: -1.4 * DEG, side: 1, wind: 0.95, bodyLeads: 0.9, stopMs: 75, home: 0.9, hips: 20 * DEG, chest: 42 * DEG, front: 25 * DEG, arch: 9 * DEG, shoulder: 18 * DEG },
  kick: { tips: 4.6 * DEG, side: 1, wind: 0.3, bodyLeads: 0.9, stopMs: 90, home: 0.9, hips: 24 * DEG, chest: 8 * DEG, front: -36 * DEG, arch: -6 * DEG, shoulder: 4 * DEG },
  // Out of the hips, a stop in him, and torn out.
  hook: { tips: 3 * DEG, side: 1, wind: 0.75, bodyLeads: 0.82, stopMs: 70, home: 0.88, hips: 25 * DEG, chest: 44 * DEG, front: 13 * DEG, arch: 5 * DEG, shoulder: 20 * DEG },
  talon: { tips: 2 * DEG, side: 1, wind: 0.8, bodyLeads: 0.86, stopMs: 85, home: 0.88, hips: 14 * DEG, chest: 30 * DEG, front: 36 * DEG, arch: 15 * DEG, shoulder: 22 * DEG },
};

/** So much further, in about this time (ms). */
const GOES_ON = 0.35;
const GOES_ON_MS = 70;
/** How much of the punch's left arm, drawn back beside the chest, there is. */
const LEFT_BACK: Record<MeleeBlow, number> = { slash: 0.5, back: 0.2, stab: 0.7, kick: 0, hook: 0.9, flying: 1, talon: 1 };

/** The foot of the kick: off the ground, the knee drawn up, and the sole on him; there how far ahead goes by how far away he is. */
type Foot = Omit<KickFoot, "knee" | "far" | "sole">;
const KICK: Record<"lifts" | "knee" | "sole", Foot> = {
  lifts: { right: 0.08, up: -0.62, ahead: -0.05, pitch: 40 * DEG, toes: 10 * DEG, out: 6 * DEG },
  knee: { right: 0.06, up: 0.08, ahead: 0.42, pitch: -25 * DEG, toes: -30 * DEG, out: 0 },
  sole: { right: 0.02, up: 0.33, ahead: 0.7, pitch: -80 * DEG, toes: -88 * DEG, out: 2 * DEG },
};
const KICKS = ["right", "up", "ahead", "pitch", "toes", "out"] as const;
/** Of the step a fist takes in to somebody far away. */
const KICK_GOES_IN = 0.25;

function writeKick(cue: PunchCue, view: MeleeView, beat: PunchBeat, far: number): void {
  const { foot } = cue;
  // The knee comes up all the while the arms go out of its way, and the leg is thrown out from there; back the same way, slowly.
  const back = beat.since < 0 ? 0 : beat.home;
  const knee = beat.since < 0 ? smoothstep((beat.drawn + beat.out - 0.3) / 1.15) : 1 - smoothstep((back - 0.5) / 0.4);
  const sole = beat.since < 0 ? smoothstep((beat.out - 0.12) / 0.88) : 1 - smoothstep(back / 0.75);
  for (const key of KICKS) {
    foot[key] = lerp(lerp(KICK.lifts[key], KICK.knee[key], knee), KICK.sole[key], sole);
  }
  foot.far = far;
  foot.sole = sole;
  // The knee points in a little: before his own eyes the shin comes from the lower left, and nothing hides what he kicks.
  foot.knee = -0.4 * sole;
  cue.kick = smoothstep((beat.drawn - 0.12) / 0.75) * (1 - smoothstep((back - 0.7) / 0.3)) * view.share;
  // He leans away from him, not in to him.
  cue.ahead *= KICK_GOES_IN;
  cue.down = 0;
}

/**
 * Once per frame of a strike, after the punch has written `cue` from the numbers above for the right hand: whatever this
 * strike wants to be otherwise. Writes numbers and keeps nothing; `beat` has where in the strike this is.
 */
export function writeKnife(cue: PunchCue, view: MeleeView, beat: PunchBeat, far: number): void {
  if (view.blow === "kick") writeKick(cue, view, beat, far);
  // The chest goes on with the blade when it is past.
  if (beat.since > 0) cue.chestYaw *= 1 + GOES_ON * (1 - Math.exp(-beat.since / GOES_ON_MS)) * (1 - beat.home);
  cue.view = KNIFE_LOOK[view.blow].tips * beat.turn * view.share;
  // Seen by himself the left hand would come up into the picture.
  cue.pulled *= LEFT_BACK[view.blow];
  if (KNIFE_LOOK[view.blow].side > 0) return;
  cue.hipYaw = -cue.hipYaw;
  cue.chestYaw = -cue.chestYaw;
  // The arm crosses over before him and goes out again: its shoulder comes ahead first.
  for (let i = 0; i < 2; i += 1) cue.forward[i] = -cue.forward[i];
}
