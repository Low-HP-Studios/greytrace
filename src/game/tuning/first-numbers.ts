import { RECOIL_KICK_OMEGA } from "../weapons/recoil-spring";
import type { TunedNumbers } from "./values";

const USUAL_EASE_MS = 1000 / RECOIL_KICK_OMEGA;

/**
 * What the game had, until 23 December 2026, where it has the owner's numbers
 * now. The first version of the browser's storage kept only the changes; these
 * are the numbers they were made on. Nothing is ever added here: storage and
 * files hold every number since.
 */
const FIRST_NUMBERS: TunedNumbers = {
  "wren.damage": 26, "wren.ring": 1.8, "wren.damageFar": 18,
  "hornet.damage": 12, "hornet.up": 100, "hornet.side": 2.2, "hornet.ring": 1.2, "hornet.damageFar": 8,
  "anvil.interval": 480, "anvil.up": 100,
  "viper.damageFar": 10, "viper.farFrom": 30, "viper.interval": 55, "viper.magazine": 27, "viper.up": 100,
  "viper.side": -4.2, "viper.first": 100, "viper.hop": 0, "viper.ease": USUAL_EASE_MS, "viper.ownReturn": 0,
  "viper.ring": 1.8, "viper.raise": 130, "viper.lower": 160, "viper.equip": 350, "viper.reload": 1900,
  "viper.damage": 14,
  "hush.farFrom": 30, "hush.interval": 72, "hush.up": 100, "hush.side": 0, "hush.bend": 0, "hush.first": 100,
  "hush.ease": USUAL_EASE_MS, "hush.ownReturn": 0, "hush.ring": 1,
  "breach.pelletDamageFar": 10, "breach.farFrom": 30, "breach.magazine": 6, "breach.up": 100, "breach.sideStep": 0,
  "breach.first": 100, "breach.hop": 0, "breach.ease": USUAL_EASE_MS, "breach.ownReturn": 0,
  "breach.pelletDamage": 15,
  "arc.mode": 0, "arc.interval": 84, "arc.burstCount": 3, "arc.burstGap": 60, "arc.up": 100, "arc.side": 3.4,
  "arc.bend": 2, "arc.hop": 0, "arc.ease": USUAL_EASE_MS, "arc.ownReturn": 0,
  "forge.damage": 34, "forge.headFactor": 2, "forge.interval": 195, "forge.magazine": 14, "forge.up": 100,
  "forge.side": 0, "forge.first": 100, "forge.hop": 1.1, "forge.ease": USUAL_EASE_MS, "forge.ownReturn": 0,
  "forge.damageFar": 34,
  "tally.ring": 7, "tally.ringEnd": 100,
  "pike.ring": 7,
};

/** Everything a slot of that storage was played with, as far as it is not the game's today. */
export function numbersOfFirstStorage(changed: TunedNumbers): TunedNumbers {
  const all: Record<string, number> = { ...FIRST_NUMBERS, ...changed };
  for (const [far, firstFar] of Object.entries(FIRST_NUMBERS)) {
    if (!/amageFar$/.test(far) || far in changed) continue;
    // The far damage moved along with the body's.
    const body = far.slice(0, -"Far".length);
    if (body in changed) all[far] = Math.max(1, Math.round((firstFar * changed[body]) / FIRST_NUMBERS[body]));
  }
  return all;
}
