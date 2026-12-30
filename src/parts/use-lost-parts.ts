import { useSyncExternalStore } from "react";
import { getLostParts, subscribeLostParts } from "./load-part";

/** The parts of the game that did not come, also not at the second try. */
export const useLostParts = () => useSyncExternalStore(subscribeLostParts, getLostParts);
