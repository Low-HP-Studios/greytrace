import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { getSlotInHand, takeInHand } from "../../session";
import type { WeaponSlotId } from "../../Weapon";
import { getWeapon, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { getLoadoutSight, getNextSight, type SightId, withLoadoutSight } from "../../weapons/sight-choice";
import { preloadRackPictures } from "./preload-pictures";
import { WEAPON_SLOT } from "./rack-places";
import { getShownGun, RACK_LOOK_START, stepRackLook } from "./rack-look";

/** What a pick in the gun menu does (GunRack.tsx): the gun is drawn and the menu closes. A sight closes nothing. */
export function useRackPicks(
  open: boolean,
  loadout: WeaponLoadout,
  onLoadoutChange: (next: WeaponLoadout) => void,
  onClose: () => void,
) {
  /** The slot in the hands as it opened. */
  const [hand, setHand] = useState<WeaponSlotId | null>(null);
  const [look, stepLook] = useReducer(stepRackLook, RACK_LOOK_START);

  // Before paint, so the marks are right in the first frame.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      const inHand = getSlotInHand();
      setHand(inHand);
      stepLook({ type: "open", slot: inHand ?? "slotA" });
    }
  }

  const take = useCallback((slot: WeaponSlotId, gun?: WeaponId) => {
    takeInHand(slot, gun);
    onClose();
  }, [onClose]);

  const pick = useCallback((gun: WeaponId) => {
    const { slot } = getWeapon(gun);
    const isNew = loadout[slot] !== gun;
    take(WEAPON_SLOT[slot], isNew ? gun : undefined);
    if (isNew) onLoadoutChange({ ...loadout, [slot]: gun });
  }, [loadout, onLoadoutChange, take]);

  const chooseSight = useCallback((gun: WeaponId, sight: SightId) => {
    if (sight !== getLoadoutSight(loadout, gun)) onLoadoutChange(withLoadoutSight(loadout, gun, sight));
  }, [loadout, onLoadoutChange]);

  const shownGun = getShownGun(look, loadout);
  const nextSight = useCallback(() => {
    const next = getNextSight(shownGun, getLoadoutSight(loadout, shownGun));
    if (next) chooseSight(shownGun, next);
  }, [chooseSight, loadout, shownGun]);

  return { hand, look, stepLook, take, pick, chooseSight, shownGun, nextSight };
}

/** The unseen first drawing: this many frames, and long enough for the browser to have painted it. */
const WARMUP_FRAMES = 3;
const WARMUP_MS = 250;

/** Loads the rack's pictures, then says true for as long as it is to be drawn unseen. */
export function useRackAhead(loadout: WeaponLoadout): boolean {
  const [warming, setWarming] = useState(false);
  const firstLoadout = useRef(loadout);
  useEffect(() => {
    let frame = 0;
    let cancelled = false;
    void preloadRackPictures(firstLoadout.current).then(() => {
      if (cancelled) return;
      setWarming(true);
      let left = WARMUP_FRAMES;
      let from: number | null = null;
      const step = (nowMs: number) => {
        from ??= nowMs;
        left -= 1;
        if (left <= 0 && nowMs - from >= WARMUP_MS) setWarming(false);
        else frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  return warming;
}
