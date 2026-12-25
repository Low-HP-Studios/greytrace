import type { ControlBindings } from "../types";
import { BINDING_ROWS, type BindingKey } from "./settings-constants";

/** Keys the game listens to that cannot be changed (PlaygroundController, use-persisted-settings). */
export const FIXED_KEYS: readonly { code: string; label: string }[] = [
  { code: "KeyB", label: "Guns" },
  { code: "KeyH", label: "Help" },
  { code: "KeyN", label: "Bot level" },
  { code: "KeyP", label: "Stats bar" },
];

/** Both empty the hands, so one key for the two is no conflict. */
const SAME: readonly BindingKey[] = ["unarm", "unarmSlot"];

/** For every action whose key does something else too: what that is. */
export function findKeyConflicts(keybinds: ControlBindings): Map<BindingKey, string[]> {
  const conflicts = new Map<BindingKey, string[]>();
  for (const { key } of BINDING_ROWS) {
    const code = keybinds[key];
    if (code === "") continue;
    const others = [
      ...BINDING_ROWS.filter((row) =>
        row.key !== key && keybinds[row.key] === code && !(SAME.includes(key) && SAME.includes(row.key))
      ),
      ...FIXED_KEYS.filter((fixed) => fixed.code === code),
    ].map(({ label }) => label);
    if (others.length > 0) conflicts.set(key, others);
  }
  return conflicts;
}
