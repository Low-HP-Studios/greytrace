import type { CSSProperties } from "react";
import type { WeaponFinish } from "../weapons/finishes/catalog";

/** The finish's main colours as slanted bands: a swatch that needs no drawing. */
export function getPlainSwatchStyle({ zones, swatch }: WeaponFinish): CSSProperties {
  const base = zones.shell?.base ?? "#3b4048";
  const colors = swatch ??
    [base, zones.shell?.second ?? zones.shell?.line ?? base, zones.furniture?.base ?? base];
  return {
    backgroundImage:
      `linear-gradient(115deg, ${colors[0]} 0 46%, ${colors[1]} 46% 64%, ${colors[2]} 64% 100%)`,
  };
}
