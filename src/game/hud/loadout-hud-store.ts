import { useSyncExternalStore } from "react";
import type { WeaponLoadoutState, WeaponReloadState, WeaponSlotId, WeaponSwitchState } from "../Weapon";
import type { WeaponId } from "../weapons/catalog";
import type { Stance } from "./stance";

/**
 * What the gun block and the stance sign show (GunHud.tsx, StanceSign.tsx).
 * The game loop calls `publishLoadoutHud` every frame; it writes, and wakes the
 * two components, only when something on screen has to change. The browser runs
 * the waiting line by itself from `wait`, so a switch or a reload costs one
 * render at its start and one at its end.
 */

export type HudGun = Readonly<{ gun: WeaponId | null; rounds: number; magazine: number }>;

/**
 * The wanted gun cannot fire before this is over (game time). Without a start
 * the gun is still down: a gun picked in the rack waits for its model.
 */
export type GunWait = Readonly<{ startedAt: number | null; durationMs: number }>;

export type LoadoutHud = Readonly<{
  /** The gun of the last gun key, from the key press on; null: empty hands. */
  wanted: WeaponSlotId | null;
  /** The gun of the last gun key, also once the hands are empty. */
  lastGun: WeaponSlotId;
  slotA: HudGun;
  slotB: HudGun;
  /** A switch or a reload. The bolt has its own ring (RechamberRing.tsx). */
  wait: GunWait | null;
  stance: Stance;
  /** The walk toggle is on, also while standing still. */
  walkOn: boolean;
}>;

const NO_GUN: HudGun = { gun: null, rounds: 0, magazine: 0 };
/** The same wait, worked out in two frames, ends this close together (ms). */
const SAME_END_MS = 1;
/** Less than any frame takes, more than sums of large times are off. */
const SAME_LENGTH_MS = 0.01;

let hud: LoadoutHud = {
  wanted: null,
  lastGun: "slotA",
  slotA: NO_GUN,
  slotB: NO_GUN,
  wait: null,
  stance: "stand",
  walkOn: false,
};
const listeners = new Set<() => void>();

function nextGun(previous: HudGun, slot: WeaponLoadoutState["slotA"]): HudGun {
  return previous.gun === slot.weaponId &&
      previous.rounds === slot.magAmmo &&
      previous.magazine === slot.maxMagAmmo
    ? previous
    : { gun: slot.weaponId, rounds: slot.magAmmo, magazine: slot.maxMagAmmo };
}

export function publishLoadoutHud(
  loadout: WeaponLoadoutState,
  switching: WeaponSwitchState,
  reload: WeaponReloadState,
  stance: Stance,
  walkOn: boolean,
  nowMs: number,
) {
  const wanted = switching.toSlot;
  // Putting the gun away is nothing to wait for.
  const remainingMs = wanted === null
    ? 0
    : switching.active
    ? switching.remainingMs
    : reload.remainingMs;
  let { wait } = hud;
  if (remainingMs <= 0) {
    wait = null;
  } else if (wait === null || wanted !== hud.wanted) {
    wait = { startedAt: nowMs, durationMs: remainingMs };
  } else if (
    wait.startedAt === null ||
    Math.abs(wait.startedAt + wait.durationMs - nowMs - remainingMs) > SAME_END_MS
  ) {
    // Another wait, or time went by and all of this one is still to come.
    const held = Math.abs(wait.durationMs - remainingMs) < SAME_LENGTH_MS;
    if (!held) wait = { startedAt: nowMs, durationMs: remainingMs };
    else if (wait.startedAt !== null) wait = { startedAt: null, durationMs: remainingMs };
  }
  const slotA = nextGun(hud.slotA, loadout.slotA);
  const slotB = nextGun(hud.slotB, loadout.slotB);
  if (
    wanted === hud.wanted && wait === hud.wait && stance === hud.stance &&
    walkOn === hud.walkOn &&
    slotA === hud.slotA && slotB === hud.slotB
  ) {
    return;
  }
  hud = { wanted, lastGun: wanted ?? hud.lastGun, slotA, slotB, wait, stance, walkOn };
  for (const listener of listeners) listener();
}

export const getLoadoutHud = () => hud;
const getStance = () => hud.stance;
const getWalkOn = () => hud.walkOn;

export function subscribeLoadoutHud(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useLoadoutHud = () => useSyncExternalStore(subscribeLoadoutHud, getLoadoutHud);
export const useStance = () => useSyncExternalStore(subscribeLoadoutHud, getStance);
export const useWalkOn = () => useSyncExternalStore(subscribeLoadoutHud, getWalkOn);
