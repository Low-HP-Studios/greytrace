import { heavy } from "./families";
import { authored, type GunReload } from "./gun-reload";
import { LONG_GUN_LEFT, LONG_GUN_RIGHT, lookBothSides } from "./pieces";

const DROP_M = 0.1;

export const grinder: GunReload = {
  stations: {
    // The latch at the cover's rear (u 13-22, top v 47), the lip of the feed tray on the left
    // (u 92-172, v 22), the handle on the right of the bolt (x -35..-23, u 196-207, v -3..9).
    cover: { node: "part_cover", at: authored(0, 17.5, 49, [28, -94]), palm: "top" },
    feed: { at: authored(28, 132, 30, [28, -94]), palm: "top" },
    charging: { node: "part_bolt", at: authored(-36, 201, 3, [28, -94]), palm: "rightSide" },
  },
  empty: (need) => heavy("empty", need, DROP_M),
  tactical: (need) => heavy("tactical", need, DROP_M),
  inspect: (need) => lookBothSides(need, LONG_GUN_LEFT, LONG_GUN_RIGHT),
  inspectMs: 3000,
  magDropM: DROP_M,
  magGrabDepth: 0.105,
};
