import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { getSlotInHand, takeInHand } from "../../session";
import type { WeaponSlotId } from "../../Weapon";
import { getWeapon, type WeaponId, type WeaponLoadout, withLoadoutFinish } from "../../weapons/catalog";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getLoadoutSight, getNextSight, type SightId, withLoadoutSight } from "../../weapons/sight-choice";
import { isSightPick, type Pick, PickHistory } from "./pick-history";
import { preloadFinishPictures, preloadRackPictures } from "./preload-pictures";
import { LOADOUT_SLOT, WEAPON_SLOT } from "./rack-places";
import { getShownGun, RACK_LOOK_START, stepRackLook } from "./rack-look";

/** What a gun rack does, whatever it looks like: the wall of a PC (GunRack.tsx) and the page of a phone (PhoneRack.tsx). */

const history = new PickHistory();

export function useRackPicks(open: boolean, loadout: WeaponLoadout, onLoadoutChange: (next: WeaponLoadout) => void) {
  /** The slot in the hands, or on its way there. */
  const [hand, setHand] = useState<WeaponSlotId | null>(null);
  const [look, stepLook] = useReducer(stepRackLook, RACK_LOOK_START);
  const undo = history.last(loadout);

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
    setHand(slot);
    stepLook({ type: "showSlot", slot });
  }, []);

  const pick = useCallback((gun: WeaponId) => {
    const slot = getWeapon(gun).slot;
    const carried = loadout[slot];
    const weaponSlot = WEAPON_SLOT[slot];
    if (carried === gun) {
      take(weaponSlot);
      return;
    }
    history.add({ slot: weaponSlot, from: carried, to: gun, hand: getSlotInHand() });
    take(weaponSlot, gun);
    onLoadoutChange({ ...loadout, [slot]: gun });
  }, [loadout, onLoadoutChange, take]);

  const undoPick = useCallback((last: Pick) => {
    history.drop();
    if (isSightPick(last)) {
      onLoadoutChange(withLoadoutSight(loadout, last.gun, last.from));
      return;
    }
    const { slot, from, hand: before } = last;
    take(slot, from);
    if (before && before !== slot) take(before);
    onLoadoutChange({ ...loadout, [LOADOUT_SLOT[slot]]: from });
  }, [loadout, onLoadoutChange, take]);

  const chooseFinish = useCallback((gun: WeaponId, finish: FinishId) => {
    onLoadoutChange(withLoadoutFinish(loadout, gun, finish));
  }, [loadout, onLoadoutChange]);

  const chooseSight = useCallback((gun: WeaponId, sight: SightId) => {
    const from = getLoadoutSight(loadout, gun);
    if (sight === from) return;
    history.add({ gun, from, to: sight });
    onLoadoutChange(withLoadoutSight(loadout, gun, sight));
  }, [loadout, onLoadoutChange]);

  const shownGun = getShownGun(look, loadout);
  const nextSight = useCallback(() => {
    const next = getNextSight(shownGun, getLoadoutSight(loadout, shownGun));
    if (next) chooseSight(shownGun, next);
  }, [chooseSight, loadout, shownGun]);

  const undoLast = () => {
    if (!undo) return;
    stepLook({ type: "key" });
    undoPick(undo);
  };

  return { hand, look, stepLook, undo, take, pick, undoPick, undoLast, chooseFinish, chooseSight, shownGun, nextSight };
}

/** The unseen first drawing: this many frames, and long enough for the browser to have painted it. */
const WARMUP_FRAMES = 3;
const WARMUP_MS = 250;

/** Loads the rack's pictures, then says true for as long as it is to be drawn unseen. */
export function useRackAhead(open: boolean, loadout: WeaponLoadout): boolean {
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

  // The carried guns can change their finish: the other pictures of these two.
  const { primary, sidearm } = loadout;
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      preloadFinishPictures(primary);
      preloadFinishPictures(sidearm);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [open, primary, sidearm]);

  return warming;
}
