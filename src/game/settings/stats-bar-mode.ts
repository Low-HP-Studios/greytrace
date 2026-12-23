import type { StatsBarMode } from "../types";

export const STATS_BAR_OPTIONS: ReadonlyArray<{ value: StatsBarMode; label: string }> = [
  { value: "off", label: "Off" },
  { value: "fps", label: "FPS only" },
  { value: "full", label: "Full" },
];

export function isStatsBarMode(value: unknown): value is StatsBarMode {
  return STATS_BAR_OPTIONS.some((option) => option.value === value);
}

/** The next step of the P key: Off, FPS only, Full, and round again. */
export function nextStatsBarMode(mode: StatsBarMode): StatsBarMode {
  const index = STATS_BAR_OPTIONS.findIndex((option) => option.value === mode);
  return STATS_BAR_OPTIONS[(index + 1) % STATS_BAR_OPTIONS.length].value;
}
