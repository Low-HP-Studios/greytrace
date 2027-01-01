import cleanRuns from "../../sim/maps/moves/clean-runs.json";
import { MOVES_RULES } from "../../sim/maps/moves/moves-run";
import type { MovementMap } from "../../sim/maps/moves/movement-map";
import { RunPath } from "../../sim/maps/moves/run-path";
import { getMapRecord, type MovesData } from "./moves-data";

/** Whom he races: nobody, his own best run, or the clean run of the map. */
export type GhostChoice = "off" | "best" | "maker";
export const GHOST_CHOICES: readonly GhostChoice[] = ["off", "best", "maker"];

export type CleanRun = { splitsS: readonly number[]; path: string };

/** A run without a fault, played by the computer with the keys and speeds everybody has (scripts/moves/make-clean-runs.mjs); null for a map that has changed since. */
export function getCleanRun(map: MovementMap): CleanRun | null {
  const run = (cleanRuns as Partial<Record<string, CleanRun & { map: number; rules: number }>>)[map.id];
  return run && run.map === map.version && run.rules === MOVES_RULES ? run : null;
}

export function getGhostPath(choice: GhostChoice, map: MovementMap, data: MovesData): RunPath | null {
  if (choice === "off") return null;
  return RunPath.decode(choice === "maker" ? getCleanRun(map)?.path : getMapRecord(data, map)?.best.path);
}
