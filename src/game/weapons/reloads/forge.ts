import { magRifle } from "./families";
import { authored, type GunReload } from "./gun-reload";
import { LONG_GUN_LEFT, LONG_GUN_RIGHT, lookBothSides } from "./pieces";

const DROP_M = 0.1;

export const forge: GunReload = {
  stations: {
    // The knob on the receiver's left (x 21-35, u 204, v 12.5) is part of the body: only the hand goes back.
    charging: { at: authored(30, 204, 12.5, [18, -92]), palm: "side", followsBolt: true },
  },
  empty: (need) => magRifle("empty", need, DROP_M),
  tactical: (need) => magRifle("tactical", need, DROP_M),
  inspect: (need) => lookBothSides(need, LONG_GUN_LEFT, LONG_GUN_RIGHT),
  inspectMs: 3000,
  magDropM: DROP_M,
};
