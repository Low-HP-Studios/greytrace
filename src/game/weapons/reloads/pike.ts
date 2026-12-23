import { type BoltStroke, KNOB, workBolt } from "./bolt-stroke";
import { boltAction } from "./families";
import { type GunReload } from "./gun-reload";
import { LONG_GUN_LEFT, LONG_GUN_RIGHT, lookBothSides } from "./pieces";

const DROP_M = 0.1;

/** A straight pull, laid over bolt.wav (430 ms, from 120 ms after the shot): back at 60-180, forward 200-240. */
const STROKE: BoltStroke = { back: [180, 300], forward: [320, 360] };

export const pike: GunReload = {
  stations: {
    bolt: { node: "part_bolt", tip: -1, palm: "top" },
    knob: KNOB,
  },
  empty: (need) => boltAction("empty", need, DROP_M),
  tactical: (need) => boltAction("tactical", need, DROP_M),
  stroke: ({ ms }) => workBolt(ms, STROKE),
  inspect: (need) => lookBothSides(need, { ...LONG_GUN_LEFT, up: -0.05 }, { ...LONG_GUN_RIGHT, up: 0 }),
  inspectMs: 3000,
  magDropM: DROP_M,
};
