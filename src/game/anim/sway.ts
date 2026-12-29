import type { Eased } from "./ease";

/** A value on a spring that may swing past where it goes. It has the fields of an `Eased`, so `easeTowards` can take it over. */
export const createSway = (value = 0): Eased => ({ value, speed: 0 });

export function setSway(state: Eased, value: number): void {
  state.value = value;
  state.speed = 0;
}

/**
 * Moves `state` towards `target`: `pace` swings a second, `settles` 1 for none of them past it and less for
 * more. Worked out exactly, so many short frames come to the same as a few long ones.
 */
export function settle(state: Eased, target: number, pace: number, settles: number, dt: number): number {
  const rate = Math.PI * 2 * pace;
  const calm = Math.min(0.999, settles) * rate;
  const swing = Math.sqrt(rate * rate - calm * calm);
  const gap = state.value - target;
  const push = (state.speed + calm * gap) / swing;
  const fade = Math.exp(-calm * dt);
  const cos = Math.cos(swing * dt);
  const sin = Math.sin(swing * dt);
  state.value = target + fade * (gap * cos + push * sin);
  state.speed = fade * (state.speed * cos - ((rate * rate * gap + calm * state.speed) / swing) * sin);
  return state.value;
}
