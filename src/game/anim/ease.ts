/** A value on a critically damped spring: starts and stops softly, never overshoots. */
export type Eased = { value: number; speed: number };

export function createEased(value = 0): Eased {
  return { value, speed: 0 };
}

/** Moves `state` towards `target`; `seconds` is about half the time it takes to arrive. */
export function easeTowards(state: Eased, target: number, seconds: number, dt: number): number {
  const rate = 2 / seconds;
  const gap = state.value - target;
  const push = (state.speed + rate * gap) * dt;
  const fade = Math.exp(-rate * dt);
  state.speed = (state.speed - rate * push) * fade;
  state.value = target + (gap + push) * fade;
  return state.value;
}

export function setEased(state: Eased, value: number): void {
  state.value = value;
  state.speed = 0;
}

/** A foot leaves the ground before it goes anywhere, and is there before it is down. */
export const stepAlong = (t: number): number => smoothstep((t - 0.12) / 0.76);
export const stepLift = (t: number): number => Math.sin(Math.PI * t) ** 1.2;

/** 0 to 1 with a soft start and end; clamped. */
export function smoothstep(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}
