import { pistol } from "./families";
import { authored, type GunReload } from "./gun-reload";
import { PISTOL_LEFT, PISTOL_RIGHT, lookBothSides } from "./pieces";

/** The fresh magazine is brought in this far below its seat: under the strong hand the other arm gets no further. */
const DROP_M = 0.06;

export const hornet: GunReload = {
  stations: {
    slide: { node: "part_bolt", at: authored(0, -38, 22, [-28, -62]), palm: "top" },
  },
  empty: (need) => pistol("empty", need, DROP_M),
  tactical: (need) => pistol("tactical", need, DROP_M),
  inspect: (need) => lookBothSides(need, PISTOL_LEFT, PISTOL_RIGHT, false),
  inspectMs: 2600,
  magDropM: DROP_M,
  magGrabDepth: 0.02,
};
