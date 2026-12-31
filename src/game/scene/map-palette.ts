/**
 * One colour per kind of object, so the map can be read at a glance. Red,
 * purple, blue and orange belong to things you shoot (settings/target-colors.ts
 * and the drones in PlaygroundDrones.tsx): nothing here may come near them, and
 * everything a target stands in front of is pale.
 */
export const MAP_COLORS = {
  /** Walls, ramps and pylons: cast concrete. They only bound an area. */
  wall: "#dcdddb",
  /** Blocks to hide behind, go over or climb: cool painted panels. */
  cover: "#a3b8be",
  /** Fixtures: wall caps, pedestals, sign frames and posts, in dark painted metal. */
  frame: "#50565a",
  /** Boards of the salt works: weathered on the west side, limewashed on the east side. */
  timberWest: "#b3a793",
  timberEast: "#e2ded0",
  /** Stacked and heaped salt, and the crust round the pans. */
  salt: "#f1f2ef",
  /** Roofs, always above everything one shoots at. */
  roof: "#7b888b",
  /** The floor everywhere, and what gathers at the foot of things. */
  sand: "#d3c9b8",
  /** Lines and zones painted on the sand. */
  floorPaint: "#2a3a48",
  /** What the player can switch, and the floor lights of a section that is on. */
  control: "#0fae7c",
  /** The same in the halls of the range, where it also is the line of light along the walls. */
  hallControl: "#17c2a5",
  /** Cover in the halls: a shade darker than under the sky, against the pale wall behind it. */
  hallCover: "#8fa3a8",
  /** Marks out in the scenery: buoys, the lifeguard tower's roof. */
  marker: "#e0a526",
  /** Sign boards: white words on near black, with a pale strip on top. */
  signFace: "#15191f",
  signText: "#ffffff",
  signStrip: "#f4f1ea",
} as const;
