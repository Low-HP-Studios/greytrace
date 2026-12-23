import { type BoltStroke, KNOB, workBolt } from "./bolt-stroke";
import { boltAction } from "./families";
import { type GunReload } from "./gun-reload";
import { LONG_GUN_LEFT, LONG_GUN_RIGHT, lookBothSides } from "./pieces";

const DROP_M = 0.1;

/** Laid over bolt.wav (890 ms, from 120 ms after the shot): it opens at 150-210, slides back 320-440, forward 590-680, locks 770-820. */
const STROKE: BoltStroke = { lift: [270, 330], back: [440, 560], forward: [710, 800], down: [890, 940] };

export const kestrel: GunReload = {
  stations: {
    // The left hand reaches over the gun for the knob, in a reload.
    bolt: { node: "part_bolt", tip: -1, palm: "top" },
    knob: KNOB,
  },
  empty: (need) => boltAction("empty", need, DROP_M),
  tactical: (need) => boltAction("tactical", need, DROP_M),
  stroke: ({ ms }) => workBolt(ms, STROKE),
  inspect: (need) => lookBothSides(need, { ...LONG_GUN_LEFT, up: -0.05 }, { ...LONG_GUN_RIGHT, up: 0 }),
  inspectMs: 3000,
  magDropM: DROP_M,
  boltLiftDeg: 60,
};
