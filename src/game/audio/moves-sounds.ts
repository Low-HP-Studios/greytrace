import type { SheetPlan } from './take-sheet';

/**
 * What a run on a movement map sounds like: a latch that snaps shut at a checkpoint, a blow on metal at the
 * finish, clothes and air in a fall. Recordings only, cut and levelled by scripts/audio/make_run_sounds.py:
 * slots and counts stand there, too. They play at level 1 into the bus of the steps and moves.
 */
export type MovesCue = 'gate' | 'finish' | 'fall';

export const MOVES_SHEET = {
  url: '/assets/audio/moves/run.flac', slotS: 0.9, takes: { gate: 3, finish: 2, fall: 2 },
} as const satisfies SheetPlan<MovesCue>;
