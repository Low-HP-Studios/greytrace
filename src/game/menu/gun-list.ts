import type { RackBay } from "../hud/rack/rack-places";
import type { WeaponId } from "../weapons/catalog";

/** The guns of one bay of the gun rack from top to bottom, in the rack's order: one kind after the other. */
export function listGuns({ places, columns, heads }: RackBay): WeaponId[] {
  // Each column of the primaries is a kind; the sidearms are one kind, row by row.
  if (heads.length !== columns) return places.map(({ gun }) => gun);
  return Array.from({ length: columns }, (_, column) => places.filter((_, i) => i % columns === column))
    .flat()
    .map(({ gun }) => gun);
}
