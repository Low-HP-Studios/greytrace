import { useSyncExternalStore } from "react";
import { whoAsks } from "../../input/who-asks";
import { requestFullscreen } from "../../session-input";
import type { WindowMode } from "../../types";

/** Is the editor of the button layouts open? GameRoot.tsx draws it; its page is loaded with the first opening. */
export type LayoutEditorState = "closed" | "open" | "trying";

let state: LayoutEditorState = "closed";
const listeners = new Set<() => void>();

export function setLayoutEditor(next: LayoutEditorState) {
  if (next === state) return;
  state = next;
  for (const listener of listeners) listener();
}

/** Call it in the click: he should see the glass he plays on, without the bars of the browser. */
export function openLayoutEditor(windowMode: WindowMode) {
  if (windowMode === "fullscreen" && whoAsks() === "touch") requestFullscreen();
  setLayoutEditor("open");
}

export const getLayoutEditor = () => state;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useLayoutEditor = () => useSyncExternalStore(subscribe, getLayoutEditor);
