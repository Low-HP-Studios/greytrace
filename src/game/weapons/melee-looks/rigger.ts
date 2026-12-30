import type { MeleeLook, MeleeRest } from "./index";

/** Low on the right, the blade up beside the crosshair and its left flat to the eye. */
const FIST: MeleeRest = { at: [0.125, -0.13, -0.33], blade: [-0.35, 0.93, 0], spine: [0.7, 0.15, 0.69] };
/** The blade out to the left, under the crosshair. */
const REVERSE: MeleeRest = { at: [0.135, -0.07, -0.34], blade: [-0.93, -0.36, -0.05], spine: [0.32, -0.72, 0.6] };

/** Three lapped boards step down to a cut-off blade; a shackle is the finger ring. */
export const look: MeleeLook = {
  id: "rigger",
  name: "Rigger",
  collection: "strake",
  line: "A rigger's knife. Three bars count your hits, and a kill lights them all. Hits exactly like your fist.",
  model: "/assets/weapons/melee/gt_melee_rigger.glb",
  picture: "/assets/weapons/melee/rigger.webp",
  mark: "/assets/weapons/melee/rigger-mark.png",
  sockets: {
    ring: { node: "socket_ring", at: [0, -0.012, -0.058] },
    edgeHeel: { node: "socket_edge_heel", at: [0, -0.0155, 0.059] },
    edgeEnd: { node: "socket_edge_end", at: [0, -0.0155, 0.152] },
    tip: { node: "socket_tip", at: [0, -0.0148, 0.152] },
  },
  ring: { node: "part_ring", hole: 0.024, turns: 130 },
  light: {
    bars: ["skin_light_1", "skin_light_2", "skin_light_3"],
    slot: "skin_light_kill",
    rest: 0.2,
    lit: 1,
    flash: 1.6,
    apartMs: 40,
    holdMs: 120,
    outMs: 400,
  },
  rest: {
    "m-noedge": { fist: FIST, reverse: REVERSE },
    "f-swat": { fist: FIST, reverse: REVERSE },
  },
};
