import type { KeyboardEvent } from "react";

/** One Tab stop for a radio group, arrows to move and pick. */
export function stepOnArrow<T extends { id: string }>(
  event: KeyboardEvent<HTMLElement>,
  options: readonly T[],
  current: string,
  pick: (option: T) => void,
) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!by) return;
  event.preventDefault();
  const at = options.findIndex(({ id }) => id === current);
  const next = options[(at + by + options.length) % options.length];
  pick(next);
  event.currentTarget.querySelector<HTMLButtonElement>(`[data-option="${next.id}"]`)?.focus();
}
