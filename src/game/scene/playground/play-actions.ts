import { dispatchRun, isRunCardUp, isRunUp } from "../../challenges/run-store";
import { getPlaygroundHud, setPlaygroundHelp } from "./playground-store";
import { stepBotDifficulty } from "./sections";

/** What H and N do in play, for the keys and for whatever else the player holds. */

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

export function pressBotLevel() {
  // A challenge has its own level.
  if (hasBots && !isRunUp()) stepBotDifficulty();
}
