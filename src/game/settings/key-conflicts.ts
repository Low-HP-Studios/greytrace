import type { ActionKeys, BindingKey } from "./bindings";
import { BINDING_ROWS } from "./settings-constants";

/** Keys the game listens to that cannot be changed (PlayKeys, use-persisted-settings). */
export const FIXED_KEYS: readonly { code: string; label: string }[] = [
  { code: "KeyB", label: "Guns" },
  { code: "KeyH", label: "Help" },
  { code: "KeyN", label: "Bot level" },
  { code: "KeyP", label: "Stats bar" },
  { code: "Backspace", label: "End run" },
];

export type KeyConflict = { code: string; others: readonly string[] };

/** For every action with a key that does something else too: which key, and what else. */
export function findKeyConflicts(keys: ActionKeys): Map<BindingKey, KeyConflict[]> {
  const conflicts = new Map<BindingKey, KeyConflict[]>();
  for (const { key } of BINDING_ROWS) {
    const found = keys[key].map((code) => ({
      code,
      others: [
        ...BINDING_ROWS.filter((row) => row.key !== key && keys[row.key].includes(code)),
        ...FIXED_KEYS.filter((fixed) => fixed.code === code),
      ].map(({ label }) => label),
    })).filter(({ others }) => others.length > 0);
    if (found.length > 0) conflicts.set(key, found);
  }
  return conflicts;
}
