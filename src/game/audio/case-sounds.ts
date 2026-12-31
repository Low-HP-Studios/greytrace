import type { WeaponId } from '../weapons/catalog';
import type { SheetPlan } from './take-sheet';

/**
 * Empty cases and belt links on hard ground: four files for all guns, made from
 * recordings by scripts/audio/make_hit_sounds.py. Sand and water take the ring
 * off them (`SOFT_GROUND` in gun-sounds.ts). When one is heard is not decided
 * here: scene/runtime/gun-leavings.ts sees it touch.
 */
export type CaseSoundKind = 'pistol' | 'rifle' | 'shell' | 'link';

const SLOT_S = 0.95;
const sheet = (kind: CaseSoundKind, count: number): SheetPlan<CaseSoundKind> =>
  ({ url: `/assets/audio/weapons/cases/${kind}.flac`, slotS: SLOT_S, takes: { [kind]: count } as Record<CaseSoundKind, number> });

export const CASE_SHEETS: Readonly<Record<CaseSoundKind, SheetPlan<CaseSoundKind>>> = {
  pistol: sheet('pistol', 5), rifle: sheet('rifle', 4), shell: sheet('shell', 3), link: sheet('link', 3),
};

type CaseSound = { kind: CaseSoundKind; /** A big case rings a little lower, a short one higher. */ rate: number };

export const CASE_SOUNDS: Readonly<Record<WeaponId, CaseSound>> = {
  wren: { kind: 'pistol', rate: 1 },
  hornet: { kind: 'pistol', rate: 1.04 },
  lancer: { kind: 'pistol', rate: 0.98 },
  viper: { kind: 'pistol', rate: 1.02 },
  anvil: { kind: 'pistol', rate: 0.94 },
  hush: { kind: 'rifle', rate: 1.05 },
  arc: { kind: 'rifle', rate: 1.03 },
  forge: { kind: 'rifle', rate: 1 },
  tally: { kind: 'rifle', rate: 0.98 },
  pike: { kind: 'rifle', rate: 0.96 },
  kestrel: { kind: 'rifle', rate: 0.94 },
  grinder: { kind: 'rifle', rate: 0.99 },
  breach: { kind: 'shell', rate: 1 },
};

/** The belt of the Grinder falls apart into links. */
export const hasLinks = (id: WeaponId) => id === 'grinder';

/** What the cases of this gun need. */
export const caseSheetsOf = (id: WeaponId): CaseSoundKind[] =>
  hasLinks(id) ? [CASE_SOUNDS[id].kind, 'link'] : [CASE_SOUNDS[id].kind];
