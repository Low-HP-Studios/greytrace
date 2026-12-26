import { useSyncExternalStore } from "react";
import type { PadReader } from "./pad-reader";

/** Which controller is there, for the settings and the button pictures. It changes when one comes or goes, or another takes over. */
export type PadInfo = Readonly<{
  /** The browser's own text for the player's controller; null: none that can be played with. */
  id: string | null;
  /** One is connected whose buttons the browser does not know. */
  unknown: boolean;
}>;

let info: PadInfo = { id: null, unknown: false };
const listeners = new Set<() => void>();

export function publishPadInfo(reader: PadReader) {
  const id = reader.pad?.id ?? null;
  const unknown = reader.unknownPad !== null;
  if (id === info.id && unknown === info.unknown) return;
  info = { id, unknown };
  for (const listener of listeners) listener();
}

export const getPadInfo = () => info;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const usePadInfo = () => useSyncExternalStore(subscribe, getPadInfo);
