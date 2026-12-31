import { type CrosshairSettings, DEFAULT_CROSSHAIR_SETTINGS } from "../types";

/** What everybody started with until 31 December 2026. */
export const GREEN_LINES: CrosshairSettings = {
  color: "green",
  centerDot: { enabled: true, shape: "bars", size: 3.5, thickness: 3 },
  innerLines: { enabled: true, length: 6.5, thickness: 1.5, gap: 3.5 },
  outerLines: { enabled: false, length: 7, thickness: 2, gap: 13 },
  outline: { enabled: true, thickness: 1, opacity: 0.85 },
  dynamic: { enabled: true },
  special: true,
};

export const READY_CROSSHAIRS = [
  { id: "dot", label: "Dot", crosshair: DEFAULT_CROSSHAIR_SETTINGS },
  { id: "green", label: "Green lines", crosshair: GREEN_LINES },
] as const;

export type ReadyCrosshairId = (typeof READY_CROSSHAIRS)[number]["id"];

const isSame = (a: unknown, b: unknown): boolean =>
  typeof a === "object" && typeof b === "object" && a !== null && b !== null
    ? Object.keys(a).every((key) => isSame(a[key as keyof typeof a], b[key as keyof typeof b]))
    : a === b;

/** The ready crosshair this one is, to the value; the switch for the guns' own ones is no part of it. */
export function findReadyCrosshair(crosshair: CrosshairSettings): ReadyCrosshairId | null {
  return READY_CROSSHAIRS.find((ready) => isSame({ ...ready.crosshair, special: crosshair.special }, crosshair))?.id ?? null;
}
