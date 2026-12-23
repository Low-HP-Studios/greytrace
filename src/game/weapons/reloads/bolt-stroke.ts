import type { StationSpec } from "./gun-reload";
import { type Plan, PlanBuilder } from "./plan";

/**
 * The stroke of a bolt after a normal shot: the right hand goes to the knob,
 * works it and is back on the grip before the next shot. The gun itself is not
 * moved, or the sight picture would move with it.
 */

/** From and to, ms after the shot. A straight pull has no `lift` and `down`. */
export type BoltStroke = {
  lift?: readonly [number, number];
  back: readonly [number, number];
  forward: readonly [number, number];
  down?: readonly [number, number];
};

/** The knob between the right thumb and index finger, from behind and below. */
export const KNOB: StationSpec = {
  node: "part_bolt",
  tip: -1,
  palm: { fingers: [0.3, 0.8, 0.5], palm: [0.95, -0.3, -0.1] },
  fingers: "knob",
  // The knob is beside the scope and as near to the eye: the hand works below it, in the corner of the picture.
  aimed: [-0.01, -0.025, 0],
};

/** The hand stays on the grip this long: the gun is still coming down from the shot. */
const AWAY_FROM_MS = 60;
/** It has the knob this long before the bolt moves. */
const ON_KNOB_MS = 15;
const WAY_BACK_MS = 170;

export function workBolt(ms: number, { lift, back, forward, down }: BoltStroke): Plan {
  const first = lift ?? back;
  const last = down ?? forward;
  const end = last[1] + ON_KNOB_MS + WAY_BACK_MS;
  // Only a tuned gun shoots so fast that all of it has to go quicker.
  const scale = Math.min(1, ms / end) / ms;
  const b = new PlanBuilder("stroke", ms);
  b.right(AWAY_FROM_MS * scale, (first[0] - ON_KNOB_MS) * scale, "knob")
    .right((last[1] + ON_KNOB_MS) * scale, end * scale, "grip")
    .part("bolt", back[0] * scale, 0, back[1] * scale, 1, forward[0] * scale, 1, forward[1] * scale, 0);
  if (lift && down) b.part("boltLift", lift[0] * scale, 0, lift[1] * scale, 1, down[0] * scale, 1, down[1] * scale, 0);
  return b.done(end * scale);
}
