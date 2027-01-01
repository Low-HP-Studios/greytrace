import { useSyncExternalStore } from "react";
import type { MovesPhase, MovesRun } from "../../../sim/maps/moves/moves-run";
import type { Medal, MovementMapId } from "../../../sim/maps/moves/movement-map";
import type { Device } from "../../input/hands";

/**
 * The run on a movement map as the rest of the game sees it: who shows it (the HUD)
 * and who asks for something (keys, a controller, a finger). The rules are in
 * sim/maps/moves/moves-run.ts, MovesController.tsx joins them to the player.
 */

/** What the bar says for a moment after a checkpoint. */
export type GateNote = Readonly<{
  gate: number;
  /** Against his best run at this checkpoint (seconds, less is quicker); null without one. */
  deltaS: number | null;
  /** On the clock of the game. */
  atMs: number;
}>;

/** A run that came to the end, for the card. */
export type MovesResult = Readonly<{
  device: Device;
  timeS: number;
  splitsS: readonly number[];
  falls: number;
  medal: Medal | null;
  /** His best run before this one. */
  bestBefore: Readonly<{ timeS: number; splitsS: readonly number[] }> | null;
  /** Why it is not kept, or null. */
  notSaved: string | null;
}>;

export type MovesHud = Readonly<{
  /** The map that is played, or null on every other map. */
  map: MovementMapId | null;
  phase: MovesPhase;
  /** The last checkpoint he passed, 0 is the start. */
  gate: number;
  falls: number;
  /** How often he has fallen on the leg he is on, since he last passed a checkpoint. */
  fallsHere: number;
  note: GateNote | null;
  result: MovesResult | null;
  /** The card of the result is up; it waits a moment after the finish. */
  card: boolean;
}>;

export const NO_MOVES: MovesHud = {
  map: null, phase: "ready", gate: 0, falls: 0, fallsHere: 0, note: null, result: null, card: false,
};

let hud = NO_MOVES;
const listeners = new Set<() => void>();

export const getMovesHud = () => hud;
export const isMovesCardUp = () => hud.card;

/** Changes at events only. The running time is read from the run itself, once per frame (`movesPlay.timeS`). */
export function setMovesHud(next: MovesHud) {
  hud = next;
  for (const listener of [...listeners]) listener();
}

export function subscribeMovesHud(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useMovesHud = () => useSyncExternalStore(subscribeMovesHud, getMovesHud);

/** What is played just now. `timeS` is the clock for the picture of this frame. */
export const movesPlay: { run: MovesRun | null; timeS: number } = { run: null, timeS: 0 };

/** What the card of the result does on a key: the next map, while it is up with the mouse. */
export const movesCard: { next: (() => void) | null } = { next: null };

export const restartMoves = () => movesPlay.run?.askRestart();

/** The actions that mean something else here, whoever presses them. */
const GUN_ACTIONS: ReadonlySet<string> = new Set(["equipRifle", "equipSniper", "otherGun", "unarm"]);

/** On a movement map: Reload is back to the checkpoint, Reset is from the start, and there are no guns. Says whether the action was used up. */
export function takeMovesAction(action: string): boolean {
  const { run } = movesPlay;
  if (!run) return false;
  if (action === "reload") run.askBack();
  else if (action === "reset") run.askRestart();
  else return GUN_ACTIONS.has(action);
  return true;
}
