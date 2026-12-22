/**
 * The parts of a gun a finish can treat differently. The order is the zone
 * number stored in public/assets/weapons/finishes/zones.json, written by
 * scripts/blender/make_finish_data.py (keep both lists in step).
 *
 * `factory` never changes: sights, the inside of ports and barrels, rubber
 * pads and the frame round a lens.
 */
export const FINISH_ZONES = [
  "factory",
  "shell",
  "guard",
  "rail",
  "barrel",
  "furniture",
  "grip",
  "mag",
  "action",
  "accent",
] as const;

export type FinishZone = (typeof FINISH_ZONES)[number];
