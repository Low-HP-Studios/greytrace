/**
 * The drone to shoot on the Play page, without the page: it hangs at rest until it is shot, then one after the
 * other comes up elsewhere, and how long each took is kept. Left alone it goes back to rest. Times in ms.
 */
import type { RandomSource } from "../../../sim/contracts";

export const DRONE_ROUND = {
  /** Between a hit and the next one: never the same, or one shoots by the beat. */
  waits: [450, 1050],
  /** So long it is up. */
  staysUp: 2500,
  /** The next one is at least so far from the last, as a share of the field. */
  apart: 0.35,
} as const;

/** Shares of the field, from its left and top. */
export type DroneSpot = { x: number; y: number };

/** `up`: since the page has drawn it, null until then. */
export type DroneRound = {
  phase: "rest" | "wait" | "up";
  spot: DroneSpot;
  /** Counts the drones: each is one of its own. */
  serial: number;
  up: number | null;
  times: readonly number[];
};

/** Here it hangs at rest, over the place for the words. */
export const REST_SPOT: DroneSpot = { x: 0.84, y: 0.06 };
/** The others stay under the words. */
const FIELD = { left: 0.06, right: 0.94, top: 0.36, bottom: 0.94 };

export const atRest = (times: readonly number[] = [], serial = 0): DroneRound => ({ phase: "rest", spot: REST_SPOT, serial, up: null, times });

export function pickSpot(last: DroneSpot, random: RandomSource): DroneSpot {
  const pick = () => ({
    x: FIELD.left + random() * (FIELD.right - FIELD.left),
    y: FIELD.top + random() * (FIELD.bottom - FIELD.top),
  });
  let spot = pick();
  for (let i = 0; i < 20 && Math.hypot(spot.x - last.x, spot.y - last.y) < DRONE_ROUND.apart; i += 1) spot = pick();
  return spot;
}

export const pickWait = (random: RandomSource) => DRONE_ROUND.waits[0] + random() * (DRONE_ROUND.waits[1] - DRONE_ROUND.waits[0]);

/** Shot at `now`. The first of a round starts it and has no time of its own. */
export function shoot(round: DroneRound, now: number): DroneRound {
  if (round.phase === "wait") return round;
  const times = round.phase === "rest" ? [] : round.up === null ? round.times : [...round.times, Math.max(0, now - round.up)];
  return { ...round, phase: "wait", up: null, times };
}

export const bringNext = (round: DroneRound, random: RandomSource): DroneRound =>
  ({ ...round, phase: "up", spot: pickSpot(round.spot, random), serial: round.serial + 1, up: null });

/** What is written there; null: nothing to tell yet. */
export function tellAverage({ times }: DroneRound): string | null {
  if (times.length === 0) return null;
  const average = Math.round(times.reduce((sum, ms) => sum + ms, 0) / times.length);
  return `${average} ms on average, ${times.length} ${times.length === 1 ? "drone" : "drones"}`;
}
