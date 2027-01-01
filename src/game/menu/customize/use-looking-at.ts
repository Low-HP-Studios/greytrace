import { useCallback, useEffect, useMemo, useState } from "react";
import type { SuitChoice } from "../../suits/catalog";
import type { HairId } from "../../suits/hair-catalog";
import type { WeaponId, WeaponLoadout } from "../../weapons/catalog";
import { useBack } from "../back";
import { askedOfGun, askedOfHands, forgetAsked } from "./ask-to-look";
import {
  type BodyWear,
  getGunWear,
  getHandWear,
  type Held,
  isLooking,
  readHeld,
  showBody,
  type Wear,
  wearInHand,
  wearOnBody,
  wearOnGun,
} from "./looking-at";

export type LookingAt<T> = {
  /** What is saved, and ready behind the menu. */
  worn: T;
  /** What the page shows: what he wears, with what he looks at over it. */
  shown: T;
  /** Only what differs. */
  look: Partial<T>;
  /** He looks at something he does not wear: Equip has something to do. */
  isLooking: boolean;
  /** A click. To look at what he wears ends the look. */
  lookAt: (change: Partial<T>) => void;
  drop: () => void;
  equip: () => void;
};

/**
 * What he looks at under Customize, apart from what he wears. It is held only here: another gun, another page or Esc
 * and it is gone. Only `equip` writes, once, and only then the range behind the menu makes anything ready.
 */
function useLookingAt<T extends object>(
  of: string,
  worn: T,
  wear: (look: Partial<T>) => void,
  show: (worn: T, look: Partial<T>) => T,
  /** What another page asked him to look at. */
  first?: () => Partial<T> | null,
): LookingAt<T> {
  const [held, setHeld] = useState<Held<T> | null>(() => {
    const look = first?.();
    return look ? { of, look } : null;
  });
  useEffect(forgetAsked, []);
  // Another gun ends the look for good: back at the first one he sees what it wears.
  if (held && held.of !== of) setHeld(null);
  const look = useMemo(() => readHeld(held, of, worn), [held, of, worn]);
  const shown = useMemo(() => show(worn, look), [show, worn, look]);
  const looking = isLooking(look);
  const lookAt = useCallback((change: Partial<T>) => {
    setHeld((before) => ({ of, look: { ...(before?.of === of ? before.look : {}), ...change } }));
  }, [of]);
  const drop = useCallback(() => setHeld(null), []);
  const equip = () => {
    if (!looking) return;
    setHeld(null);
    wear(look);
  };
  useBack(drop, looking);
  return { worn, shown, look, isLooking: looking, lookAt, drop, equip };
}

const over = <T extends object>(worn: T, look: Partial<T>): T => ({ ...worn, ...look });

/** The finish and the sight of one gun. */
export function useLookingAtGun(gun: WeaponId, loadout: WeaponLoadout, onWear: (wear: Wear) => void) {
  const worn = useMemo(() => getGunWear(loadout, gun), [loadout, gun]);
  return useLookingAt(gun, worn, (look) => onWear(wearOnGun(loadout, gun, look)), over, () => askedOfGun(gun));
}

/** Fists or a knife. */
export function useLookingAtHands(loadout: WeaponLoadout, onWear: (wear: Wear) => void) {
  const worn = useMemo(() => getHandWear(loadout), [loadout]);
  return useLookingAt("hands", worn, (look) => onWear(wearInHand(loadout, look)), over, askedOfHands);
}

/** The body, its clothes and its hair. */
export function useLookingAtBody(
  characterId: string,
  suit: SuitChoice,
  hairOf: (characterId: string) => HairId | null,
  onWear: (wear: Wear) => void,
) {
  const worn = useMemo<BodyWear>(() => ({ ...suit, characterId }), [suit, characterId]);
  const show = useCallback((now: BodyWear, look: Partial<BodyWear>) => showBody(now, look, hairOf), [hairOf]);
  return useLookingAt("body", worn, (look) => onWear(wearOnBody(look)), show);
}
