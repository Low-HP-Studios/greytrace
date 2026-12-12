/**
 * Critically damped smoothing (no overshoot, no velocity jump), frame-rate
 * independent: the value follows its target with a lag of about `time`
 * seconds. `velocity[i]` carries the rate between frames. Game Programming
 * Gems 4, 1.10 ("Critically damped ease-in/ease-out smoothing").
 */
export function smoothDamp(
  current: number,
  target: number,
  velocity: Float32Array | number[],
  i: number,
  time: number,
  dt: number,
): number {
  if (!(dt > 0)) return current;
  const omega = 2 / Math.max(time, 1e-4);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity[i] + omega * change) * dt;
  velocity[i] = (velocity[i] - omega * temp) * exp;
  return target + (change + temp) * exp;
}
