import { GUNS_TAB } from "./gun-values";
import { MOVEMENT_TAB } from "./movement-values";
import { NEW_MOVEMENT_TAB } from "./new-movement-values";
import type { TuningTab } from "./values";

/** The tabs of the tuning menu, in the order they are shown. */
export const TUNING_TABS: readonly TuningTab[] = [MOVEMENT_TAB, GUNS_TAB, NEW_MOVEMENT_TAB];
