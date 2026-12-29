import { TOUCH } from "../input/touch/touch-numbers";
import { DEGREES, MILLISECONDS, PERCENT, valuesOf } from "./hand-value";
import type { TunedGroup } from "./values";

/** The numbers of play by touch on the Hands tab (hands-values.ts puts them in). Lengths are millimetres on the glass. */

const touch = valuesOf<keyof typeof TOUCH>(TOUCH, "touch", "src/game/input/touch/touch-numbers.ts: TOUCH");

const MM = { unit: "mm", step: 0.1 } as const;
const SPEED = { unit: "°/s", step: 0.1 } as const;

export const TOUCH_GROUPS: readonly TunedGroup[] = [
  {
    id: "touch-stick",
    name: "Touch: stick",
    values: [
      touch("dead", 1, { ...MM, name: "Counts from", hint: "How far the left thumb goes before he walks.", min: 0.2, max: 5 }),
      touch("full", 1, { ...MM, name: "Full jog from", hint: "About where the ring is.", min: 5.5, max: 11 }),
      touch("pushFrom", 100, { ...PERCENT, name: "Slowest walk", hint: "Share of the jog just outside the middle.", min: 5, max: 60 }),
      touch("sprintFrom", 1, { ...MM, name: "Sprint from", hint: "So far up, past the ring.", min: 11.5, max: 15 }),
      touch("sprintIn", 1, { ...DEGREES, name: "Sprint: starts within", hint: "How far from straight up the thumb may be.", min: 10, max: 55 }),
      touch("sprintOut", 1, { ...DEGREES, name: "Sprint: ends past", hint: "Past this the sprint is over.", min: 56, max: 90 }),
      touch("sprintLostMs", 1, { ...MILLISECONDS, name: "Sprint: grace", hint: "So long the thumb may be off its way.", min: 0, max: 500 }),
      touch("lockFrom", 1, { ...MM, name: "Lock from", hint: "Lifted this far up he runs on by himself.", min: 15.1, max: 16.9 }),
      touch("follow", 1, { ...MM, name: "Comes along from", hint: "Further out than this the stick follows the thumb.", min: 17, max: 30 }),
    ],
  },
  {
    id: "touch-look",
    name: "Touch: looking",
    values: [
      touch("freeFrom", 1, { name: "Thumb turns from", hint: "The first bit of a swipe that does nothing.", unit: "pt", step: 0.5, min: 0, max: 12 }),
      touch("buttonFrom", 1, { name: "On a button from", hint: "The same for a finger that also fires or jumps.", unit: "pt", step: 0.5, min: 0, max: 30 }),
      touch("takeOverMs", 1, { ...MILLISECONDS, name: "Other finger takes over", hint: "So long after the first one stopped turning.", min: 0, max: 1000 }),
      touch("boostFrom", 1, { name: "Quick swipes: from", hint: "Only with the switch in the settings.", unit: "mm/s", step: 5, min: 10, max: 195 }),
      touch("boostFull", 1, { name: "Quick swipes: full", hint: "From this speed on they turn the most.", unit: "mm/s", step: 5, min: 200, max: 900 }),
      touch("boostMost", 1, { name: "Quick swipes: most", hint: "So many times as far.", unit: "x", step: 0.05, min: 1, max: 4 }),
      touch("aroundTimes", 1, { name: "Eye button: sideways", hint: "So many times as far as the thumb turns the aim.", unit: "x", step: 0.05, min: 0.5, max: 5 }),
      touch("aroundUpTimes", 1, { name: "Eye button: up and down", hint: "The same for up and down.", unit: "x", step: 0.05, min: 0.5, max: 5 }),
    ],
  },
  {
    id: "touch-buttons",
    name: "Touch: buttons",
    values: [
      touch("tapMs", 1, { ...MILLISECONDS, name: "Shorter is a tap", hint: "Then sight, crouch and peek stay by themselves.", min: 80, max: 600 }),
      touch("leastButton", 1, { ...MM, name: "Smallest field", hint: "A smaller button can still be hit this far around.", min: 5, max: 16 }),
    ],
  },
  {
    id: "touch-tilt",
    name: "Touch: tilt",
    values: [
      touch("tiltRoll", 100, { ...PERCENT, name: "Like a steering wheel", hint: "How much of that turn counts to the side. 0 only turns, 100 is much for a phone held flat.", min: 0, max: 100 }),
      touch("tiltBand", 1, { ...SPEED, name: "Calm below", hint: "Slower than this counts less and less. Higher is steadier, and eats fine aiming.", min: 0, max: 3 }),
      touch("tiltTurnFrom", 1, { ...DEGREES, name: "Turned round from", hint: "Rolled so far at once he only turns the phone to its other side: no aiming.", min: 40, max: 170 }),
      touch("tiltTurnCalm", 1, { name: "Turned round: calm", hint: "Slower than this it is over.", unit: "°/s", step: 5, min: 5, max: 200 }),
      touch("tiltTurnMs", 1, { ...MILLISECONDS, name: "Turned round: wait", hint: "So long after it the tilt aims again.", min: 0, max: 1000 }),
      touch("tiltOldMs", 1, { ...MILLISECONDS, name: "Old after", hint: "Without news for so long, the view stops.", min: 25, max: 250 }),
    ],
  },
];

/** The objects those numbers stand in. */
export const TOUCH_SOURCES: readonly object[] = [TOUCH];
