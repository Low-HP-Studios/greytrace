import type { HandGrip, HandRecord } from "../grips";
import { readHand } from "../grips";
import { MELEE_HOLDS, type MeleeHold, type MeleeLookId } from "./index";
import fantail from "./fantail-holds.json";

/**
 * `MeleeHold`: how the right hand of a body has a knife: fixed poses made by scripts/blender/make_knife_grips.py. Wrist and turn are in
 * the knife's frame, so where the knife goes, the hand goes.
 *
 *  - reverse: blade down, the index finger in the ring: how it is carried;
 *  - axleReverse: the index finger alone in the ring and the others open, at the moment when the blade points to the thumb's
 *    side. The hand stays and the knife turns about its own +X through `sockets.ring`: at every angle it is clear of the
 *    other fingers. The fist closes from here;
 *  - point: the index finger straight up out of an easy fist, and the knife turns about its own +X on it, over the others;
 *  - roll: the knife across the backs of the open fingers.
 */
const FILES: Record<MeleeLookId, unknown> = { fantail };
const read = new Map<string, Record<MeleeHold, HandGrip>>();
const lefts = new WeakMap<object, HandGrip>();

/** Null for a body without any. */
export function getMeleeHolds(look: MeleeLookId, characterId: string | undefined): Record<MeleeHold, HandGrip> | null {
  const records = characterId ? (FILES[look] as Record<string, Record<MeleeHold | "left", HandRecord> | undefined>)[characterId] : undefined;
  if (!records) return null;
  const key = `${look}|${characterId}`;
  let holds = read.get(key);
  if (!holds) {
    holds = Object.fromEntries(MELEE_HOLDS.map((hold) => [hold, readHand(records[hold])])) as Record<MeleeHold, HandGrip>;
    read.set(key, holds);
    lefts.set(holds, readHand(records.left));
  }
  return holds;
}

/** Of the same body: the left hand as it takes the knife from the right one, its four fingers round the grip and none in the ring. Its turn is that of the palm in the knife's frame: along the fingers, to the thumb, out of it. */
export const getLeftHold = (holds: Record<MeleeHold, HandGrip>): HandGrip | null => lefts.get(holds) ?? null;
