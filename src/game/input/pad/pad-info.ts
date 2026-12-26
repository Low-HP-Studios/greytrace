import { useSyncExternalStore } from "react";
import type { PadReader } from "./pad-reader";

/** Which controller is there, for the settings and the button pictures. It changes when one comes or goes, or another takes over. */
export type PadInfo = Readonly<{
  /** The browser's own text for the player's controller; null: none that can be played with. */
  id: string | null;
  /** Its place in the browser's list: two of the same kind have the same text. */
  index: number | null;
  /** One is connected whose buttons the browser does not know. */
  unknown: boolean;
}>;

let info: PadInfo = { id: null, index: null, unknown: false };
const listeners = new Set<() => void>();

export function publishPadInfo(reader: PadReader) {
  const id = reader.pad?.id ?? null;
  const unknown = reader.unknownPad !== null;
  const { index } = reader;
  if (id === info.id && index === info.index && unknown === info.unknown) return;
  info = { id, index, unknown };
  for (const listener of listeners) listener();
}

export const getPadInfo = () => info;

export function onPadInfo(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const usePadInfo = () => useSyncExternalStore(onPadInfo, getPadInfo);
