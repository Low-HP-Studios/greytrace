import type { ControlBindings } from "../types";

/**
 * Every action has two places for a key, and both work alike: `keybinds` holds
 * the first ones, `secondKeys` the second ones, "" is no key. The mouse gives
 * keys too, by the names below. Play asks `ActionKeys`, everything that shows
 * a key asks `getShownKeys`.
 */

export type BindingKey = keyof ControlBindings;
export type KeyPlace = "first" | "second";
export type BothKeys = { keybinds: ControlBindings; secondKeys: ControlBindings };

/** All keys of each action; an action without a key has an empty list. */
export type ActionKeys = Record<BindingKey, readonly string[]>;

export const WHEEL_UP = "WheelUp";
export const WHEEL_DOWN = "WheelDown";
/** By `MouseEvent.button`; the left and the right one stay fire and aim. */
export const MOUSE_KEYS: Readonly<Record<number, string>> = { 1: "MouseMiddle", 3: "MouseBack", 4: "MouseForward" };

export const isWheel = (code: string) => code === WHEEL_UP || code === WHEEL_DOWN;
export const isMouseKey = (code: string) => isWheel(code) || Object.values(MOUSE_KEYS).includes(code);

const actionsOf = (keys: ControlBindings) => Object.keys(keys) as BindingKey[];

export function getActionKeys({ keybinds, secondKeys }: BothKeys): ActionKeys {
  return Object.fromEntries(
    actionsOf(keybinds).map((key) => [key, [keybinds[key], secondKeys[key]].filter((code) => code !== "")]),
  ) as unknown as ActionKeys;
}

export function isKeyInUse(keys: ActionKeys, code: string): boolean {
  for (const action in keys) if (keys[action as BindingKey].includes(code)) return true;
  return false;
}

/**
 * The one key of each action that is drawn on signs and caps: the first there is.
 * Where only "crouch" is asked for, somebody who switches it sees the key that does.
 */
export function getShownKeys({ keybinds, secondKeys }: BothKeys): ControlBindings {
  const shown = Object.fromEntries(
    actionsOf(keybinds).map((key) => [key, keybinds[key] || secondKeys[key]]),
  ) as ControlBindings;
  return { ...shown, crouch: shown.crouch || shown.crouchToggle };
}

/** A place that waits for a key. */
export type BindingCapture = { key: BindingKey; place: KeyPlace };
/** What happened to a key that was already in use. `left`: what that action has now, "" for nothing. */
export type KeyMove = { key: BindingKey; code: string; from: BindingKey; left: string };

/**
 * Puts a key on a place. Where it was before, the old key of this place goes:
 * so no key ever does two things by accident, and nothing is lost unseen.
 */
export function bindKey(
  keys: BothKeys, { key, place }: BindingCapture, code: string,
): { keys: BothKeys; moved: KeyMove | null } {
  const field = place === "first" ? "keybinds" : "secondKeys";
  const next = { keybinds: { ...keys.keybinds }, secondKeys: { ...keys.secondKeys } };
  const old = next[field][key];
  let moved: KeyMove | null = null;
  if (code !== "" && code !== old) {
    for (const other of ["keybinds", "secondKeys"] as const) {
      const from = actionsOf(next[other]).find((action) => next[other][action] === code);
      if (from === undefined) continue;
      next[other][from] = old;
      if (from !== key) moved = { key, code, from, left: next.keybinds[from] || next.secondKeys[from] };
      break;
    }
  }
  next[field][key] = code;
  return { keys: next, moved };
}
