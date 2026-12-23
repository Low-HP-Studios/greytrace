import { revolver } from "./families";
import { type GunReload } from "./gun-reload";
import { PISTOL_LEFT, PISTOL_RIGHT, lookBothSides } from "./pieces";

export const anvil: GunReload = {
  stations: {
    // The cylinder (r 22 mm, the node on its axis): its left side, and behind its rear face for the loader.
    cylinder: { node: "part_cylinder", inNode: [0.03, 0, -0.004], palm: "side" },
    loader: { node: "part_cylinder", inNode: [0, 0, -0.06], palm: "rear" },
  },
  empty: (need) => revolver("empty", need),
  tactical: (need) => revolver("tactical", need),
  inspect: (need) => lookBothSides(need, PISTOL_LEFT, PISTOL_RIGHT, false),
  inspectMs: 2600,
};
