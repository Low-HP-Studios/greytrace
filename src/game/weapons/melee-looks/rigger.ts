import type { MeleeHold, MeleeLook, MeleeRest } from "./index";

const REST: Record<MeleeHold, MeleeRest> = {
  // Low on the right, the blade up beside the crosshair and its left flat to the eye.
  fist: { at: [0.125, -0.13, -0.33], blade: [-0.35, 0.93, 0], spine: [0.67, 0.25, 0.7] },
  // The blade out to the left, under the crosshair.
  reverse: { at: [0.135, -0.07, -0.34], blade: [-0.93, -0.36, -0.05], spine: [0.26, -0.75, 0.6] },
  // The palm to the left, higher than the fist, or most of the circle the knife draws is under the picture. More of its flat
  // to the eye bends the wrist so far that the blade goes through the forearm.
  axle: { at: [0.1, -0.035, -0.4], blade: [0.16, 0.99, -0.03], spine: [0.38, -0.04, 0.93] },
  axleReverse: { at: [0.1, -0.035, -0.4], blade: [0.57, 0.81, -0.16], spine: [-0.41, 0.11, -0.9] },
  // The back of the hand up, the knife level on the fingers.
  roll: { at: [0.1, -0.135, -0.36], blade: [-0.9, 0.23, 0.37], spine: [-0.4, -0.07, -0.92] },
};

/** Three lapped boards step down to a cut-off blade; a shackle is the finger ring. */
export const look: MeleeLook = {
  id: "rigger",
  name: "Rigger",
  collection: "strake",
  line: "A rigger's knife. Three bars count your hits, and a kill lights them all. Hits exactly like your fist.",
  model: "/assets/weapons/melee/gt_melee_rigger.glb",
  picture: "/assets/weapons/melee/rigger.webp",
  mark: "/assets/weapons/melee/rigger-mark.png",
  killSound: "squash",
  collar: { at: 0.0503, leans: 0.35 },
  carried: "fist",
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
  // The arms of both reach alike: tried on each (/review/knife/).
  rest: { "m-noedge": REST, "f-swat": REST },
};
