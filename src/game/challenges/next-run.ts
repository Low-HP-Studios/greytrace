import { countRuns, getRecord } from "../career/career-data";
import { career } from "../career/career-store";
import type { WeaponId } from "../weapons/catalog";
import { type ChallengeId, getChallenge, seedForRun } from "./challenges";
import { dispatchRun } from "./run-store";

/** The seed that is next in turn: a run that was cut short comes again with the same one. */
export function nextSeed(id: ChallengeId): number {
  return seedForRun(getChallenge(id), countRuns(getRecord(career.get().data, id)));
}

/** From the menu, a plate or the card. The caller sees to it that the player is, or soon will be, in its area. */
export function startRun(challenge: ChallengeId, gun: WeaponId) {
  dispatchRun({ type: "start", challenge, gun, seed: nextSeed(challenge) });
}
