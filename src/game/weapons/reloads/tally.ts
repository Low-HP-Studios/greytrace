import { magRifle } from "./families";
import { authored, type GunReload } from "./gun-reload";
import { LONG_GUN_LEFT, LONG_GUN_RIGHT, lookBothSides } from "./pieces";

const DROP_M = 0.1;

export const tally: GunReload = {
  stations: {
    charging: { node: "part_bolt", at: authored(25, 182, 11.5, [34, -90]), palm: "side" },
  },
  empty: (need) => magRifle("empty", need, DROP_M),
  tactical: (need) => magRifle("tactical", need, DROP_M),
  inspect: (need) => lookBothSides(need, LONG_GUN_LEFT, LONG_GUN_RIGHT),
  inspectMs: 3000,
  magDropM: DROP_M,
};
