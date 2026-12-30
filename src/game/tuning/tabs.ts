import { GUNS_TAB } from "./gun-values";
import { HANDS_TAB } from "./hands-values";
import { MELEE_TAB } from "./melee-values";
import { MOVEMENT_TAB } from "./movement-values";
import { RUN_TAB } from "./run-values";
import type { TuningTab } from "./values";

/** The tabs of the tuning menu, in the order they are shown. */
export const TUNING_TABS: readonly TuningTab[] = [MOVEMENT_TAB, GUNS_TAB, HANDS_TAB, RUN_TAB, MELEE_TAB];
