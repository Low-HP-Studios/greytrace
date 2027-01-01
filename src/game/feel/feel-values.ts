import type { TunedGroup, TunedValue } from "../tuning/values";
import { FEEL } from "./feel-data";

/**
 * The numbers of `FEEL` worth a slider, as data: for the trial page
 * (review/pad/) and the tuning menu. For the dev server only: nothing that is
 * part of the build may import it.
 */

/** Every object the values write into: a reset puts them back entry by entry. */
export const FEEL_SOURCES: readonly object[] = [
  FEEL, FEEL.shot, FEEL.dryFire, FEEL.hit, FEEL.punch, FEEL.heavyPunch, FEEL.kill, FEEL.headKill, FEEL.kills,
  FEEL.reload.light, FEEL.reload.seated, FEEL.reload.shut,
  FEEL.landing, FEEL.slide, FEEL.slideWithoutPush, FEEL.wallKick, FEEL.ledgeThrow, FEEL.ledgeMoment, FEEL.jumpPad, FEEL.count, FEEL.go,
  FEEL.trigger,
];

type About = Pick<TunedValue, "name" | "hint" | "min" | "max"> & Partial<Pick<TunedValue, "step" | "unit" | "options">>;

/** One number of `FEEL.<place>`, shown `scale` times as large. */
function one<T extends object>(place: string, source: T, field: Extract<keyof T, string>, scale: number, about: About): TunedValue {
  const numbers = source as Record<string, number>;
  return {
    step: 1,
    unit: "",
    ...about,
    key: `feel.${place}.${field}`,
    code: { at: `src/game/feel/feel-data.ts: FEEL.${place}.${field}`, text: () => `${field}: ${Number(numbers[field].toFixed(4))}` },
    get: () => numbers[field] * scale,
    set: (value) => {
      numbers[field] = value / scale;
    },
  };
}

const { shot, trigger, punch, heavyPunch, kill, headKill, landing } = FEEL;
const strength = { unit: "%", min: 0, max: 100, step: 5 } as const;
const time = { unit: "ms", min: 15, max: 250, step: 5 } as const;

export const FEEL_GROUPS: readonly TunedGroup[] = [
  {
    id: "feel.trigger", name: "Trigger of a PS5 controller", values: [
      one("trigger", trigger, "wallFrom", 1, {
        name: "Pressure point: from", hint: "Where it starts to push back. 0 is not pressed, 9 is all the way in.", min: 2, max: 7,
      }),
      one("trigger", trigger, "wallTo", 1, {
        name: "Pressure point: gives way", hint: "Where the finger breaks through. The gun should fire right there.", min: 3, max: 8,
      }),
      one("trigger", trigger, "wallStrengthFrom", 1, {
        name: "Pressure point, light guns", hint: "Guns that fire once for each pull. 1 is thin, 8 is hard.", min: 1, max: 8,
      }),
      one("trigger", trigger, "wallStrengthMore", 1, {
        name: "Heavy guns have on top", hint: "How much harder the heaviest gun is to pull than the lightest.", min: 0, max: 7,
      }),
      one("trigger", trigger, "autoWallFrom", 1, {
        name: "Pressure point, automatic guns", hint: "Kept thin: a hard one costs time.", min: 1, max: 8,
      }),
      one("trigger", trigger, "kickStrengthFrom", 1, {
        name: "Kick, light guns", hint: "How hard the trigger pushes the finger back with a shot.", min: 1, max: 8,
      }),
      one("trigger", trigger, "kickStrengthMore", 1, {
        name: "Heavy guns kick more", hint: "What the heaviest gun has on top.", min: 0, max: 7,
      }),
      one("trigger", trigger, "kickIsPush", 1, {
        name: "Kick of single shots", hint: "Two ways to feel one shot. Only your finger can choose.", min: 0, max: 1, options: ["Beat", "Push"],
      }),
      one("trigger", trigger, "pushMs", 1, { name: "Length of a push", hint: "Only with Push.", ...time }),
      one("trigger", trigger, "kickHz", 1, {
        name: "Speed of a beat", hint: "Only for single shots. Higher: shorter and sharper.", unit: "Hz", min: 4, max: 40,
      }),
    ],
  },
  {
    id: "feel.shot", name: "Shots in the motors", values: [
      one("shot", shot, "strongFrom", 100, { name: "Heavy motor, light guns", hint: "The deep shake of the lightest gun.", ...strength }),
      one("shot", shot, "strongMore", 100, { name: "Heavy motor, heavy guns on top", hint: "How far the Breach stands out.", ...strength }),
      one("shot", shot, "weakFrom", 100, { name: "Light motor, light guns", hint: "The fine buzz of the lightest gun.", ...strength }),
      one("shot", shot, "weakLess", 100, { name: "Light motor, heavy guns less", hint: "Heavy guns buzz less and shake more.", ...strength }),
      one("shot", shot, "msFrom", 1, { name: "Length, light guns", hint: "How long one shot shakes.", ...time }),
      one("shot", shot, "msMore", 1, { name: "Length, heavy guns on top", hint: "Longer: the shot feels heavier.", ...time, min: 0 }),
      one("shot", shot, "runUnderMs", 1, {
        name: "Steady run below", hint: "Guns with less time between shots shake without a gap. Higher: more guns do.", unit: "ms", min: 0, max: 200, step: 5,
      }),
      one("shot", shot, "runShare", 100, {
        name: "Steady run, strength", hint: "After the hard first beat it goes on with this much.", unit: "%", min: 10, max: 100, step: 5,
      }),
      one("shot", shot, "triggerShare", 100, {
        name: "Buzz in an Xbox trigger", hint: "The small motor under the finger, against the heavy one.", ...strength,
      }),
    ],
  },
  {
    id: "feel.rest", name: "Kills and landings", values: [
      one("kill", kill, "strong", 100, { name: "Kill, heavy motor", hint: "The deep part of a kill.", ...strength }),
      one("kill", kill, "weak", 100, { name: "Kill, light motor", hint: "Has to be above every gun, or a spray hides it.", ...strength }),
      one("kill", kill, "ms", 1, { name: "Kill, length", hint: "How long a kill shakes.", ...time }),
      one("headKill", headKill, "strong", 100, { name: "Head kill, heavy motor", hint: "What sets it apart from a kill.", ...strength }),
      one("headKill", headKill, "ms", 1, { name: "Head kill, length", hint: "Longer than a kill.", ...time }),
      one("punch", punch, "strong", 100, { name: "Punch, heavy motor", hint: "As your fist lands. Goes with Movement in the settings.", ...strength }),
      one("punch", punch, "ms", 1, { name: "Punch, length", hint: "How long it shakes.", ...time }),
      one("heavyPunch", heavyPunch, "strong", 100, { name: "Heavy punch, heavy motor", hint: "The hard one of the aim button.", ...strength }),
      one("heavyPunch", heavyPunch, "ms", 1, { name: "Heavy punch, length", hint: "Longer than a quick one.", ...time }),
      one("landing", landing, "from", 1, {
        name: "Landing: felt from", hint: "A jump on flat ground comes down with 7.4.", unit: "m/s", min: 0, max: 15, step: 0.5,
      }),
      one("landing", landing, "most", 100, { name: "Landing: at most", hint: "The hardest fall.", ...strength }),
    ],
  },
];
