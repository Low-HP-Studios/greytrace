import type { WeaponId } from "../weapons/catalog";

/**
 * The tuning menu's values are data: a tab lists groups of values, and each
 * value knows how to read and write one number of the game. To add some, write
 * a tab (movement-values.ts is one, gun-values.ts makes one per gun) and put it
 * in `TUNING_TABS` in tabs.ts.
 *
 * The game must read a tuned number each time it uses it: a copy kept in a
 * constant when the module loads does not change.
 */
export type TunedValue = {
  /** Its name in saved files. One of a kind over all tabs; renaming it loses saved values. */
  key: string;
  /** In plain words, and one line that says what the player will feel. */
  name: string;
  hint: string;
  unit: string;
  /** Hard limits, also for typed and loaded numbers: nothing inside them may break or freeze the game. */
  min: number;
  max: number;
  step: number;
  get: () => number;
  set: (value: number) => void;
  /** The number of the new movement core it becomes (`MOVE` in src/sim/movement/tuning.ts), or null. */
  core?: string | null;
  /** Where the number is in the code, and what it says there now: for the saved file. */
  code?: { at: string; text: () => string };
  /** A choice instead of a number: the value is the place in this list. */
  options?: readonly string[];
  /** The same number on another gun has the same name here ("Copy to guns of this family"). Without it: not copied. */
  field?: string;
  /** Left out of the menu while it means nothing. */
  shown?: () => boolean;
  /** More about the value as it is now, for example "0 to jog in 0.13 s". */
  live?: () => string;
  /**
   * Keys it depends on. While one of them is changed, this one is set again to
   * the number the menu shows: a jump keeps its height when only the pull changes.
   */
  dependsOn?: readonly string[];
  /** The number it is set to then, worked out from the changed ones; today's unless given. */
  follows?: (changed: TunedNumbers) => number;
};

export type TunedGroup = {
  /** Groups that say the same about several guns share it, so they fold together. */
  id: string;
  name: string;
  /** Only shown for this gun. A value that several guns share may stand in the group of each. */
  gun?: WeaponId;
  /** Shows the gun's recoil path above the values. */
  drawsRecoil?: boolean;
  live?: () => string;
  values: readonly TunedValue[];
};

export type TunedNumbers = Readonly<Record<string, number>>;

/** Changes only the values it lists. */
export type TunedPreset = { name: string; hint: string; values: TunedNumbers };

export type TuningTab = {
  id: string;
  name: string;
  /** The objects its values write into. They are put back entry by entry, so a reset leaves no trace. */
  sources: readonly object[];
  groups: readonly TunedGroup[];
  presets: readonly TunedPreset[];
};

type Kept = readonly [holder: object, entries: object];

/** Plain data with every array and object inside it, each beside a copy of its own entries. */
function keep(holder: object, out: Kept[] = []): Kept[] {
  out.push([holder, Array.isArray(holder) ? [...holder] : { ...holder }]);
  for (const value of Object.values(holder)) {
    if (typeof value === "object" && value !== null) keep(value as object, out);
  }
  return out;
}

function putBack([holder, entries]: Kept): void {
  for (const key of Object.keys(holder)) {
    if (!(key in entries)) delete (holder as Record<string, unknown>)[key];
  }
  if (Array.isArray(holder)) holder.length = (entries as unknown[]).length;
  Object.assign(holder, entries);
}

export function countDecimals(step: number): number {
  return step < 1 ? Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)) : 0;
}

/** The tabs with the numbers the game has by itself. Make it before anything is changed. */
export class TuningBook {
  readonly byKey = new Map<string, TunedValue>();
  private readonly today = new Map<string, number>();
  private readonly originals: Kept[] = [];
  private touched = false;

  constructor(readonly tabs: readonly TuningTab[]) {
    for (const tab of tabs) {
      for (const source of tab.sources) keep(source, this.originals);
      for (const group of tab.groups) {
        for (const value of group.values) {
          const known = this.byKey.get(value.key);
          if (known === value) continue;
          if (known) throw new Error(`Two tuned values are called "${value.key}"`);
          this.byKey.set(value.key, value);
          this.today.set(value.key, value.get());
        }
      }
    }
  }

  todayOf(key: string): number {
    return this.today.get(key) ?? 0;
  }

  /** What a value is as long as it is not changed itself: today's number, or one that moves along with the changed ones. */
  byItself(key: string, changed: TunedNumbers): number {
    const { dependsOn, follows } = this.byKey.get(key) ?? {};
    return follows && dependsOn?.some((other) => other in changed) ? follows(changed) : this.todayOf(key);
  }

  /** The number as the menu writes it: within the limits, on a step, or null when it is that by itself beside the changed ones. */
  clean(key: string, wanted: unknown, changed: TunedNumbers = {}): number | null {
    const value = this.byKey.get(key);
    if (!value || typeof wanted !== "number" || !Number.isFinite(wanted)) return null;
    const { min, max, step } = value;
    const inside = Math.min(max, Math.max(min, wanted));
    if (Math.abs(inside - this.byItself(key, changed)) <= step / 2 + 1e-9) return null;
    const rounded = Math.round(inside / step) * step;
    return Number(Math.min(max, Math.max(min, rounded)).toFixed(countDecimals(step)));
  }

  /** `beside`: changed numbers that stay. */
  cleanAll(wanted: unknown, beside: TunedNumbers = {}): Record<string, number> {
    const out: Record<string, number> = {};
    if (typeof wanted !== "object" || wanted === null) return out;
    const entries = Object.entries(wanted);
    // Those that move along come last: they are measured by the others.
    const movesAlong = ([key]: [string, unknown]) => this.byKey.get(key)?.follows !== undefined;
    for (const [key, number] of [...entries.filter((entry) => !movesAlong(entry)), ...entries.filter(movesAlong)]) {
      const cleaned = this.clean(key, number, { ...beside, ...out });
      if (cleaned !== null) out[key] = cleaned;
    }
    return out;
  }

  /** What a slot holds once these values are put into it; the others stay. */
  merge(slot: TunedNumbers, wanted: TunedNumbers): Record<string, number> {
    const others = Object.fromEntries(Object.entries(slot).filter(([key]) => !(key in wanted)));
    return { ...others, ...this.cleanAll(wanted, others) };
  }

  /** Puts the game's own numbers back and then the changed ones in, in the order of the tabs. */
  apply(changed: TunedNumbers): void {
    const any = Object.keys(changed).length > 0;
    if (!any && !this.touched) return;
    this.touched = any;
    for (const kept of this.originals) putBack(kept);
    if (!any) return;
    for (const [key, value] of this.byKey) {
      if (key in changed) value.set(changed[key]);
      else if (value.dependsOn?.some((other) => other in changed)) value.set(this.byItself(key, changed));
    }
  }
}
