import type { FinishId } from "../../weapons/finishes/catalog";

/** Lines one has to earn first. There are none: everybody has all there is. */
const LOCKED: readonly FinishId[] = [];

export const ownsLine = (finish: FinishId): boolean => !LOCKED.includes(finish);
