import { HITBOX_DEBUG_ENABLED } from "../scene/hitbox-debug";
import { TARGET_RULES } from "../target-health";

/**
 * Whether shots count at all, in one place: with changed numbers they say
 * nothing about the player. Never the case for players, only on the dev server
 * and with internal content.
 */

const NORMAL_HEALTH = 100;

let tuned: () => boolean = () => false;

/** The tuning menu tells here whether the numbers in play are not the game's own. */
export function setCountingBlock(isTuned: () => boolean) {
  tuned = isTuned;
}

/** A sentence for the result card; null: they count. */
export function whyNotCounted(): string | null {
  if (tuned()) return "Not saved: the tuning menu has changed numbers.";
  if (TARGET_RULES.health !== NORMAL_HEALTH) return "Not saved: the targets have another health.";
  if (HITBOX_DEBUG_ENABLED) return "Not saved: the hitboxes are shown.";
  return null;
}
