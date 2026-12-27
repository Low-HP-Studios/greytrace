import { useMemo } from "react";
import type { ControlBindings } from "../types";
import { type ActionKeys, type BothKeys, getActionKeys, getShownKeys } from "./bindings";

/** The saved keys as play reads them, and the one of each action that is drawn. New only when a key changed. */
export function useKeys({ keybinds, secondKeys }: BothKeys): { actionKeys: ActionKeys; shownKeys: ControlBindings } {
  return useMemo(() => {
    const both = { keybinds, secondKeys };
    return { actionKeys: getActionKeys(both), shownKeys: getShownKeys(both) };
  }, [keybinds, secondKeys]);
}
