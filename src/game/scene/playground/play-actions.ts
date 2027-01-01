import { dispatchRun, getRun, isRunCardUp, isRunUp, isTriggerClosed } from "../../challenges/run-store";
import { gameNow } from "../../game-clock";
import { getPlaygroundHud, setPlaygroundHelp } from "./playground-store";
import { stepBotDifficulty } from "./sections";

/** What H, N and Backspace do in play, for the keys and for whatever else the player holds. */

let hasBots = false;
/** Set by PlayKeys.tsx: this map has bots. */
export function setPlayHasBots(bots: boolean) {
  hasBots = bots;
}

export function pressHelp() {
  // From the card of a challenge it leads to free practice.
  if (isRunCardUp()) dispatchRun({ type: "end" });
  else if (!isRunUp()) setPlaygroundHelp(!getPlaygroundHud().helpOpen);
}

/**
 * Out of a challenge, back to free practice where he stands: at the count, in the run and from its card. False: there
 * is none. Pressed just as the time ran out it does nothing, or he would never see the score he made.
 */
export function pressEndRun(): boolean {
  if (!isRunUp()) return false;
  const isJustOver = getRun().phase === "settling" || (isRunCardUp() && isTriggerClosed(gameNow()));
  if (!isJustOver) dispatchRun({ type: "end" });
  return true;
}

export function pressBotLevel() {
  // A challenge has its own level.
  if (hasBots && !isRunUp()) stepBotDifficulty();
}
