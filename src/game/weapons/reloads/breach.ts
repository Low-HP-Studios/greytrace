import { shotgun } from "./families";
import { type GunReload } from "./gun-reload";
import { LONG_GUN_LEFT, LONG_GUN_RIGHT, lookBothSides } from "./pieces";

const DROP_M = 0.1;

export const breach: GunReload = {
  stations: {},
  empty: (need) => shotgun("empty", need, DROP_M),
  tactical: (need) => shotgun("tactical", need, DROP_M),
  inspect: (need) => lookBothSides(need, LONG_GUN_LEFT, LONG_GUN_RIGHT),
  inspectMs: 3000,
  magDropM: DROP_M,
  magGrabDepth: 0.012,
};
