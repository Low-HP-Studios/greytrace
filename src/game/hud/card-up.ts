import { isCardPhase, isRunCardUp, useRun } from "../challenges/run-store";
import { isMovesCardUp, useMovesHud } from "../scene/moves/moves-play";

/** A result stands in the middle of the screen: that of a challenge, or of a run on a movement map. */
export const isCardUp = () => isRunCardUp() || isMovesCardUp();

export function useIsCardUp(): boolean {
  const ofRun = isCardPhase(useRun().phase);
  return useMovesHud().card || ofRun;
}
