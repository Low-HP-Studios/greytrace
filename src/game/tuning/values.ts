/**
 * The tuning menu's values are data: a tab lists groups of values, and each
 * value knows how to read and write one number of the game. To add some, write
 * a tab (movement-values.ts is one) and put it in `TUNING_TABS` in tabs.ts.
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
  core: string | null;
  /** More about the value as it is now, for example "0 to jog in 0.13 s". */
  live?: () => string;
  /**
   * Keys it depends on. While one of them is changed, this one is set again to
   * the number the menu shows: a jump keeps its height when only the pull changes.
   */
  dependsOn?: readonly string[];
};

export type TunedGroup = {
  id: string;
  name: string;
  live?: () => string;
  values: readonly TunedValue[];
};

export type TunedNumbers = Readonly<Record<string, number>>;

export type TunedPreset = { name: string; hint: string; values: TunedNumbers };

export type TuningTab = {
  id: string;
  name: string;
  /** The objects its values write into. They are put back number by number, so a reset leaves no trace. */
  sources: readonly object[];
  groups: readonly TunedGroup[];
  presets: readonly TunedPreset[];
};

type Leaf = readonly [holder: Record<string, unknown>, key: string, value: number];

/** Every number in plain data, arrays and nested objects too, with where it is. */
function numbersOf(source: object, out: Leaf[] = []): Leaf[] {
  const holder = source as Record<string, unknown>;
  for (const [key, value] of Object.entries(holder)) {
    if (typeof value === "number") out.push([holder, key, value]);
    else if (typeof value === "object" && value !== null) numbersOf(value, out);
  }
  return out;
}

export function countDecimals(step: number): number {
  return step < 1 ? Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)) : 0;
}

/** The tabs with the numbers the game has by itself. Make it before anything is changed. */
export class TuningBook {
  readonly byKey = new Map<string, TunedValue>();
  private readonly today = new Map<string, number>();
  private readonly originals: Leaf[] = [];
  private touched = false;

  constructor(readonly tabs: readonly TuningTab[]) {
    for (const tab of tabs) {
      for (const source of tab.sources) numbersOf(source, this.originals);
      for (const group of tab.groups) {
        for (const value of group.values) {
          if (this.byKey.has(value.key)) throw new Error(`Two tuned values are called "${value.key}"`);
          this.byKey.set(value.key, value);
          this.today.set(value.key, value.get());
        }
      }
    }
  }

  todayOf(key: string): number {
    return this.today.get(key) ?? 0;
  }

  /** The number as the menu writes it: within the limits, on a step, or null when it is today's. */
  clean(key: string, wanted: unknown): number | null {
    const value = this.byKey.get(key);
    if (!value || typeof wanted !== "number" || !Number.isFinite(wanted)) return null;
    const { min, max, step } = value;
    const inside = Math.min(max, Math.max(min, wanted));
    if (Math.abs(inside - this.todayOf(key)) <= step / 2 + 1e-9) return null;
    const rounded = Math.round(inside / step) * step;
    return Number(Math.min(max, Math.max(min, rounded)).toFixed(countDecimals(step)));
  }

  cleanAll(wanted: unknown): Record<string, number> {
    const out: Record<string, number> = {};
    if (typeof wanted !== "object" || wanted === null) return out;
    for (const [key, number] of Object.entries(wanted)) {
      const cleaned = this.clean(key, number);
      if (cleaned !== null) out[key] = cleaned;
    }
    return out;
  }

  /** Puts the game's own numbers back and then the changed ones in, in the order of the tabs. */
  apply(changed: TunedNumbers): void {
    const any = Object.keys(changed).length > 0;
    if (!any && !this.touched) return;
    this.touched = any;
    for (const [holder, key, value] of this.originals) holder[key] = value;
    if (!any) return;
    for (const [key, value] of this.byKey) {
      if (key in changed) value.set(changed[key]);
      else if (value.dependsOn?.some((other) => other in changed)) value.set(this.todayOf(key));
    }
  }
}
