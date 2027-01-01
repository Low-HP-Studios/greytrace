import type { RackBay } from "../hud/rack/rack-places";
import type { WeaponId } from "../weapons/catalog";

/** The guns of one bay of the gun rack from top to bottom, in the rack's order: one kind after the other. */
export function listGuns({ guns, columns, heads }: RackBay): WeaponId[] {
  // Each column of the primaries is a kind; the sidearms are one kind, row by row.
  if (heads.length !== columns) return [...guns];
  return Array.from({ length: columns }, (_, column) => guns.filter((_, i) => i % columns === column)).flat();
}
