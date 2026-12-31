import type { MeleeHold, MeleeLook, MeleeRest } from "./index";

const REST: Record<MeleeHold, MeleeRest> = {
  fist: { at: [0.125, -0.13, -0.33], blade: [-0.35, 0.93, 0], spine: [0.67, 0.25, 0.7] },
  // How it is carried: the claw out at the bottom of the fist, its edge up and ahead, the fan of boards under it.
  reverse: { at: [0.12, -0.06, -0.32], blade: [-0.953, -0.287, -0.102], spine: [0.144, -0.72, 0.679] },
  axle: { at: [0.1, -0.035, -0.4], blade: [0.16, 0.99, -0.03], spine: [0.38, -0.04, 0.93] },
  axleReverse: { at: [0.1, -0.035, -0.4], blade: [0.57, 0.81, -0.16], spine: [-0.41, 0.11, -0.9] },
  roll: { at: [0.1, -0.135, -0.36], blade: [-0.9, 0.23, 0.37], spine: [-0.4, -0.07, -0.92] },
};

/** A claw under four lapped boards, each on a pin: they stand open like the tail of a bird, with light between them. */
export const look: MeleeLook = {
  id: "fantail",
  name: "Fantail",
  collection: "strake",
  line: "A claw with a tail of four boards. Three bars count your hits, and a kill lights the whole tail. Hits exactly like your fist.",
  model: "/assets/weapons/melee/gt_melee_fantail.glb",
  picture: "/assets/weapons/melee/fantail.webp",
  mark: "/assets/weapons/melee/fantail-mark.png",
  killSound: "squash",
  collar: { at: 0.0297, leans: 0.186 },
  carried: "reverse",
  sockets: {
    ring: { node: "socket_ring", at: [0, -0.012, -0.058] },
    edgeHeel: { node: "socket_edge_heel", at: [0, -0.0173, 0.0368] },
    edgeEnd: { node: "socket_edge_end", at: [0, -0.0688, 0.1115] },
    tip: { node: "socket_tip", at: [0, -0.0717, 0.1124] },
  },
  // One piece with the grip.
  ring: { node: "part_ring", hole: 0.024, turns: 0 },
  // The same numbers as `FAN` in scripts/blender/knives/fantail.py, where they are tried.
  fan: {
    boards: [
      { node: "part_leaf_1", rest: 17, wide: 32 },
      { node: "part_leaf_2", rest: 25, wide: 43 },
      { node: "part_leaf_3", rest: 33, wide: 54 },
      { node: "part_leaf_4", rest: 41, wide: 65 },
    ],
    light: { shut: 0.25, rest: 1, wide: 1.5 },
  },
  light: {
    bars: ["skin_light_1", "skin_light_2", "skin_light_3"],
    slot: "skin_light_kill",
    rest: 0.2,
    lit: 1,
    flash: 1.8,
    apartMs: 40,
    holdMs: 120,
    outMs: 400,
  },
  rest: { "m-noedge": REST, "f-swat": REST },
};
