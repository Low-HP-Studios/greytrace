import { getWeapon, hitsToKill, type WeaponId } from "../weapons/catalog";
import { type Challenge, RUN_SECONDS } from "./challenges";
import type { RunTally } from "./run-store";

/**
 * One sentence under the score: what cost the most, taken from this run's own
 * shots. The first rule that fits is told; none is made up when nothing is wrong.
 */

const FEW_SHOTS = 15;
/** Guns that work a bolt by hand cannot fire as many. */
const SLOW_GUNS: readonly WeaponId[] = ["kestrel", "pike"];
const FEW_SLOW_SHOTS = 6;
const ENOUGH_MISSES = 15;
const MOST = 0.6;
const GOOD_SHARE = 0.6;
/** How far away most of them stand. */
const FAR_METRES = { target: 30, bot: 30, drone: 18 } as const;

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (value: number) => NUMBER_WORDS[value] ?? String(value);

export function getAdvice(challenge: Challenge, gun: WeaponId, tally: Readonly<RunTally>): string {
  const { shots, hits, heads, kills, near, behind, inFront, over, under } = tally;
  const { target } = challenge;

  if (shots === 0) return "Shoot as soon as you are on the target. A run needs shots to count.";
  if (shots < (SLOW_GUNS.includes(gun) ? FEW_SLOW_SHOTS : FEW_SHOTS)) {
    return `Shoot sooner. You fired ${shots} ${shots === 1 ? "shot" : "shots"} in ${RUN_SECONDS} seconds.`;
  }
  if (near >= ENOUGH_MISSES) {
    const misses = (count: number) => `${count} of your ${near} near misses went`;
    if (target !== "target") {
      if (behind >= near * MOST) return `${misses(behind)} behind the ${target}. Aim a little further ahead of it.`;
      if (inFront >= near * MOST) return `${misses(inFront)} in front of the ${target}. Aim a little closer to it.`;
    }
    if (over >= near * MOST) return `${misses(over)} over the ${target}. Pull down sooner as you fire.`;
    if (under >= near * MOST) return `${misses(under)} under the ${target}. Aim higher.`;
  }
  if (hits < shots * GOOD_SHARE) return `Take a moment longer. ${shots - hits} of ${shots} shots missed.`;
  if (gun !== "breach" && heads < hits * GOOD_SHARE) {
    const head = hitsToKill(gun, "head", FAR_METRES[target]);
    const body = hitsToKill(gun, "body", FAR_METRES[target]);
    if (body - head >= 2) {
      return `Go for the ${target === "drone" ? "bright ball" : "head"} more often. The ${getWeapon(gun).name} needs ${inWords(head)} ${
        head === 1 ? "hit" : "hits"
      } there and ${inWords(body)} on the body.`;
    }
  }
  if (kills === 0) return "Stay on one target until it falls.";
  return `Your aim is steady. Now go faster: ${secondsPerKill(kills)} seconds per kill.`;
}

export const secondsPerKill = (kills: number) => (RUN_SECONDS / kills).toFixed(2);
