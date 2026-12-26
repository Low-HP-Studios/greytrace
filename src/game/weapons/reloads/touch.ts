import type { PlanBuilder, ReloadCue } from "./plan";

/**
 * Where the hit is in each sound file, ms from its start (measured on the files
 * in public/assets/audio/weapons/reload): a slide's clack comes 230 ms after its
 * file begins. A sound that is started on the touch would be heard that much late.
 */
const HIT_MS = {
  magRelease: 15, magOut: 15, magIn: 115, magSlap: 85, slideRelease: 230,
  chargingBack: 225, chargingForward: 100,
  cylinderOpen: 30, shellsEject: 75, speedloaderIn: 15, cylinderClose: 125,
} satisfies Partial<Record<ReloadCue, number>>;

/** Starts a sound so early that its hit is heard at `ms` of the plan as it was written. */
export function hit(b: PlanBuilder, ms: number, cue: keyof typeof HIT_MS, { gain = 1, rate = 1 }: { gain?: number; rate?: number } = {}) {
  const start = Math.max(0, b.at(ms) - b.share(HIT_MS[cue] / rate));
  return b.cue(start, cue, { gain, rate, leadMs: (b.at(ms) - start) * b.ms });
}
