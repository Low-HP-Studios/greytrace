import type { FeelSettings } from "../../src/game/feel/feel-player";
import { FEEL_GROUPS } from "../../src/game/feel/feel-values";
import type { TunedGroup, TunedValue } from "../../src/game/tuning/values";

/** The page's own: as the plan has it for the game, where it will stand in the numbers of the controller. */
export const TRIAL = { fireOn: 0.25, fireOff: 0.15 };
/** It counts as let go this much before that. */
const FIRE_GAP = 0.1;

export const settings: FeelSettings = {
  vibration: 0.6,
  // All on: whoever presses a button here wants to feel it.
  felt: { shots: true, kills: true, reload: true, movement: true, hits: true },
  triggers: "full",
};

const mine: TunedGroup = {
  id: "trial", name: "In general", values: [
    {
      key: "trial.vibration", name: "Vibration", hint: "Your strength, for everything in the motors.", unit: "%", min: 0, max: 100, step: 5,
      get: () => settings.vibration * 100,
      set: (value) => { settings.vibration = value / 100; },
    },
    {
      key: "trial.fireOn", name: "The gun fires at", hint: "How far the right trigger is pulled then.", unit: "%", min: 15, max: 90, step: 1,
      get: () => TRIAL.fireOn * 100,
      set: (value) => {
        TRIAL.fireOn = value / 100;
        TRIAL.fireOff = TRIAL.fireOn - FIRE_GAP;
      },
    },
  ],
};

export const GROUPS: readonly TunedGroup[] = [mine, ...FEEL_GROUPS];
const VALUES: readonly TunedValue[] = GROUPS.flatMap(({ values }) => values);

/** As the numbers stand after a change: no traces like 14.000000000000002. */
export const shown = ({ get }: TunedValue) => Number(get().toFixed(3));
const START = new Map(VALUES.map((value) => [value.key, shown(value)]));
export const startOf = ({ key }: TunedValue) => START.get(key) ?? 0;

const STORE = "greytrace.pad-trial.v1";

export function loadNumbers(): void {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    if (!saved || typeof saved !== "object") return;
    for (const value of VALUES) {
      const number: unknown = (saved as Record<string, unknown>)[value.key];
      if (typeof number === "number" && Number.isFinite(number)) value.set(Math.min(value.max, Math.max(value.min, number)));
    }
  } catch {
    // Broken text: the start values.
  }
}

const changed = () => VALUES.filter((value) => shown(value) !== startOf(value));

export function saveNumbers(): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(Object.fromEntries(changed().map((value) => [value.key, shown(value)]))));
  } catch {
    // No room or not allowed: they still count until the page is closed.
  }
}

export function resetNumbers(): void {
  for (const value of changed()) value.set(startOf(value));
  saveNumbers();
}

const inWords = ({ options, unit }: TunedValue, number: number) => options?.[number] ?? `${number}${unit && ` ${unit}`}`;

/** One line for each changed number, to be pasted into a message. */
export const changesAsText = () => changed()
  .map((value) => `${value.name}: ${inWords(value, shown(value))} (was ${inWords(value, startOf(value))}) [${value.key}]`)
  .join("\n");
