import type { HandGrip, HandRecord } from "../grips";
import { readHand } from "../grips";
import { MELEE_HOLDS, type MeleeHold, type MeleeLookId } from "./index";
import fantail from "./fantail-holds.json";
import rigger from "./rigger-holds.json";

/**
 * `MeleeHold`: how the right hand of a body has a knife: fixed poses made by scripts/blender/make_knife_grips.py. Wrist and turn are in
 * the knife's frame, so where the knife goes, the hand goes.
 *
 *  - fist: blade up, how the Rigger is carried;
 *  - reverse: blade down, the index finger in the ring: how the Fantail is carried;
 *  - axle: the index finger alone in the ring and the others open, at the moment when the blade points to the thumb's side.
 *    The hand stays and the knife turns about its own +X through `sockets.ring`: at every angle it is clear of the other
 *    fingers. The fist closes from here. `axleReverse` is the same with the finger from the other flat, for the reverse grip;
 *  - roll: the knife across the backs of the open fingers.
 */
const FILES: Record<MeleeLookId, unknown> = { rigger, fantail };
const read = new Map<string, Record<MeleeHold, HandGrip>>();

/** Null for a body without any. */
export function getMeleeHolds(look: MeleeLookId, characterId: string | undefined): Record<MeleeHold, HandGrip> | null {
  const records = characterId ? (FILES[look] as Record<string, Record<MeleeHold, HandRecord> | undefined>)[characterId] : undefined;
  if (!records) return null;
  const key = `${look}|${characterId}`;
  let holds = read.get(key);
  if (!holds) {
    holds = Object.fromEntries(MELEE_HOLDS.map((hold) => [hold, readHand(records[hold])])) as Record<MeleeHold, HandGrip>;
    read.set(key, holds);
  }
  return holds;
}
