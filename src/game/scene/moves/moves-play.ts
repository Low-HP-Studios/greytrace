import { useSyncExternalStore } from "react";
import type { MovesPhase, MovesRun } from "../../../sim/maps/moves/moves-run";
import type { Medal, MovementMapId } from "../../../sim/maps/moves/movement-map";

/**
 * The run on a movement map as the rest of the game sees it: who shows it (the HUD)
 * and who asks for something (keys, a controller, a finger). The rules are in
 * sim/maps/moves/moves-run.ts, MovesController.tsx joins them to the player.
 */
export type MovesHud = Readonly<{
  /** The map that is played, or null on every other map. */
  map: MovementMapId | null;
  phase: MovesPhase;
  /** The last checkpoint he passed, 0 is the start. */
  gate: number;
  falls: number;
  /** The time at every checkpoint after the start. */
  splitsS: readonly number[];
  /** Of a run that is finished. */
  timeS: number | null;
  medal: Medal | null;
}>;

export const NO_MOVES: MovesHud = { map: null, phase: "ready", gate: 0, falls: 0, splitsS: [], timeS: null, medal: null };

let hud = NO_MOVES;
const listeners = new Set<() => void>();

export const getMovesHud = () => hud;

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
