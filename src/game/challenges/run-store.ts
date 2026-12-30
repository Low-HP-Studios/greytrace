import { useSyncExternalStore } from "react";
import type { Device } from "../input/hands";
import type { AssistStrength } from "../input/pad/pad-settings";
import type { WeaponId } from "../weapons/catalog";
import type { ChallengeId } from "./challenges";

/**
 * The state of a timed challenge, one value like the session's (session.ts):
 *
 *   idle -> countdown -> running -> settling -> result
 *
 * `stopped` is the card after the player walked away. A pause, the gun rack or
 * a restart begins a new count: nothing of the run before it is left. All
 * rules are in `reduceRun`; RunDirector.tsx brings the events of the range and
 * hears of every change, so targets and trigger can never disagree with it.
 *
 * It changes with the state and never per shot. What changes with a shot is in
 * `runTally`, which the HUD reads by itself.
 */

export type RunPhase = "idle" | "countdown" | "running" | "settling" | "result" | "stopped";

export type RunResult = {
  score: number;
  kills: number;
  shots: number;
  hits: number;
  heads: number;
  /** With this gun, before this run. */
  bestBefore: number | null;
  usualBefore: number | null;
  /** The last scores with this gun, this one at the end. */
  last: readonly number[];
  advice: string;
  /** Why it does not count; null: saved. */
  notSaved: string | null;
  /** Whose run it was, and with which aim assist; null for the mouse. */
  device: Device;
  help: AssistStrength | null;
  /** The phone was tilted to aim. Only on the card, never in the career. */
  tilt: boolean;
};

export type RunState = Readonly<{
  phase: RunPhase;
  challenge: ChallengeId | null;
  gun: WeaponId | null;
  seed: number;
  /** One more with every count: the range is prepared anew. */
  count: number;
  /** The count waits while the range is covered (pause, gun rack) or the gun is not up yet. */
  covered: boolean;
  /** Game time of 3, then of Go; null: not yet. */
  countAt: number | null;
  startedAt: number | null;
  /** Game time at which the card came up. */
  cardAt: number;
  result: RunResult | null;
}>;

export type RunEvent =
  /** A count from the start, whatever was there before. */
  | { type: "start"; challenge: ChallengeId; gun: WeaponId; seed: number; covered?: boolean }
  /** The pause menu, the lost mouse or the left window. */
  | { type: "covered" }
  /** The range is open again. */
  | { type: "uncovered"; gun: WeaponId; seed: number; byRack: boolean }
  | { type: "gunUp"; nowMs: number }
  | { type: "go"; nowMs: number }
  | { type: "timeUp" }
  | { type: "finish"; nowMs: number; result: RunResult }
  | { type: "leftLine"; nowMs: number }
  | { type: "end" };

export const NO_RUN: RunState = {
  phase: "idle",
  challenge: null,
  gun: null,
  seed: 0,
  count: 0,
  covered: false,
  countAt: null,
  startedAt: null,
  cardAt: 0,
  result: null,
};

export const isCardPhase = (phase: RunPhase) => phase === "result" || phase === "stopped";

export function reduceRun(state: RunState, event: RunEvent): RunState {
  const { phase } = state;
  const begin = (change: Partial<RunState>): RunState => ({
    ...state,
    phase: "countdown",
    count: state.count + 1,
    covered: false,
    countAt: null,
    startedAt: null,
    result: null,
    ...change,
  });
  switch (event.type) {
    case "start":
      return begin({
        challenge: event.challenge,
        gun: event.gun,
        seed: event.seed,
        covered: event.covered ?? false,
      });
    case "covered":
      // A card stays; everything else is over, and a new count waits behind the cover.
      if (phase === "idle" || state.covered) return state;
      return isCardPhase(phase) ? { ...state, covered: true } : begin({ covered: true });
    case "uncovered":
      if (phase === "idle" || !state.covered) return state;
      // From the rack the card, too, goes on with a new run: that is what "Other gun" is for.
      return isCardPhase(phase) && !event.byRack
        ? { ...state, covered: false }
        : begin({ gun: event.gun, seed: event.seed });
    case "gunUp":
      return phase === "countdown" && !state.covered && state.countAt === null
        ? { ...state, countAt: event.nowMs }
        : state;
    case "go":
      return phase === "countdown" && !state.covered && state.countAt !== null
        ? { ...state, phase: "running", startedAt: event.nowMs }
        : state;
    case "timeUp":
      return phase === "running" ? { ...state, phase: "settling" } : state;
    case "finish":
      return phase === "settling"
        ? { ...state, phase: "result", cardAt: event.nowMs, result: event.result }
        : state;
    case "leftLine":
      return phase === "countdown" || phase === "running"
        ? { ...state, phase: "stopped", cardAt: event.nowMs, countAt: null, startedAt: null }
        : state;
    case "end":
      return phase === "idle" ? state : { ...NO_RUN, count: state.count };
  }
}

let state = NO_RUN;
const listeners = new Set<() => void>();

export function dispatchRun(event: RunEvent) {
  const next = reduceRun(state, event);
  if (next === state) return;
  state = next;
  for (const listener of listeners) listener();
}

export const getRun = () => state;

export function subscribeRun(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useRun = () => useSyncExternalStore(subscribeRun, getRun);

export const isRunUp = () => state.phase !== "idle";
export const isRunCardUp = () => isCardPhase(state.phase);
/** Counting, playing or waiting for the last bullets: the run's own rules hold. */
export const isRunOn = () => isRunUp() && !isRunCardUp();

/** A click meant for the last target must not land on the card's range. */
const CARD_TRIGGER_WAIT_MS = 600;

/** The gun does not fire: before Go, once the time is up, and for a moment under the card. */
export function isTriggerClosed(nowMs: number): boolean {
  if (isCardPhase(state.phase)) return nowMs - state.cardAt < CARD_TRIGGER_WAIT_MS;
  return state.phase === "countdown" || state.phase === "settling";
}

/** What the player pressed, as far as a run has something to say about it: true, and the range leaves it alone. */
export type RunKeys = {
  /** "Reset targets", T. */
  again: () => boolean;
  /** 1, 2, 3, X. */
  otherGun: () => boolean;
  /** The challenge plate of an area was hit. */
  plate: (area: string) => boolean;
};
const NO_KEYS: RunKeys = { again: () => false, otherGun: () => false, plate: () => false };
/** Set by RunDirector.tsx. */
export const runKeys: { current: RunKeys } = { current: NO_KEYS };
export function setRunKeys(keys: RunKeys) {
  runKeys.current = keys;
  return () => {
    if (runKeys.current === keys) runKeys.current = NO_KEYS;
  };
}

// ── What the shots of this run came to ──────────────────────

export type RunTally = {
  shots: number;
  hits: number;
  heads: number;
  kills: number;
  /** Misses within a metre of a target, and where they went. */
  near: number;
  behind: number;
  inFront: number;
  over: number;
  under: number;
};

/** One object, written in place: a shot makes nothing new. */
export const runTally: RunTally = {
  shots: 0, hits: 0, heads: 0, kills: 0, near: 0, behind: 0, inFront: 0, over: 0, under: 0,
};

export function clearRunTally() {
  for (const key of Object.keys(runTally) as (keyof RunTally)[]) runTally[key] = 0;
}

/** Nearer than this along the target's way, or over and under its body, says nothing. */
const BESIDE_METRES = 0.15;
const OVER_METRES = 0.1;

export function addToTally(shot: {
  hit: boolean;
  head: boolean;
  kills: number;
  kind: unknown;
  ahead: number;
  up: number;
}) {
  runTally.shots += 1;
  runTally.kills += shot.kills;
  if (shot.hit) {
    runTally.hits += 1;
    if (shot.head) runTally.heads += 1;
    return;
  }
  if (!shot.kind) return;
  runTally.near += 1;
  if (shot.ahead < -BESIDE_METRES) runTally.behind += 1;
  else if (shot.ahead > BESIDE_METRES) runTally.inFront += 1;
  if (shot.up > OVER_METRES) runTally.over += 1;
  else if (shot.up < -OVER_METRES) runTally.under += 1;
}
