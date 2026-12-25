import type { WeaponId } from "../catalog";
import { COLLECTION_FINISHES, type FinishId, WEAPON_FINISHES, type WeaponFinish } from "../finishes/catalog";
import type { Plan, PlanNeed } from "../reloads/plan";
import { forgeStrake } from "./forge-strake";
import type { PlanStyle } from "./restyle";
import { wrenStrake } from "./wren-strake";

/**
 * Our own gun collections. A collection is a finish (finishes/catalog.ts) that also gives a gun
 * another outer shape, with sounds, a light and small touches in the reload of its own. It is chosen
 * and saved like every other finish.
 *
 * It is a look and nothing else: rules, times, recoil, holds, sights and sockets are those of the
 * normal gun, so none of its numbers are ever named here. The models come from
 * scripts/blender/make_collection_guns.py. No three.js: tests and settings read this file.
 */

/** What only a collection plays, next to the cues of a reload. */
export type LookCue = "platesOpen" | "platesClose";

/** A node of the model that opens in a reload: it turns down about its rear end and steps off the gun. */
export type LookPlate = {
  /** Its name without the side: there is one with an `l` and one with an `r` behind it. */
  node: string;
  turnDeg: number;
  /** Metres. */
  out: number;
  /** When it starts to open, as a share of the time they all take. It shuts in the opposite order. */
  after: number;
};

/** A look at the gun of its own (F). */
export type LookInspect = {
  ms: number;
  plan(need: PlanNeed): Plan;
  /** Pairs of ms and value: how far the plates are open, and how much of the lit line is on. */
  open: readonly (readonly [ms: number, value: number])[];
  light: readonly (readonly [ms: number, value: number])[];
};

export type GunLook = {
  /** The finish it is chosen by. */
  finish: FinishId;
  /** What is new on this gun, for the Guns page: not every gun of a collection has the same. */
  line: string;
  model: string;
  /** Folder of its sounds; null: the gun's own. */
  sounds: string | null;
  /** Where the lit line begins and ends along the barrel, metres from the origin of its own node. */
  light: { from: number; to: number };
  /** After an empty magazine the line fills when the slide runs home, not when the magazine is in. */
  fillsWithSlide?: boolean;
  plates: readonly LookPlate[];
  style?: PlanStyle;
  inspect?: LookInspect;
};

export const COLLECTIONS: Partial<Record<FinishId, Partial<Record<WeaponId, GunLook>>>> = {
  strake: { forge: forgeStrake, wren: wrenStrake },
};

/** The look a finish gives this gun, or null: then it is paint on the normal gun. */
export function getGunLook(id: WeaponId, finish: FinishId): GunLook | null {
  return COLLECTIONS[finish]?.[id] ?? null;
}

/** A collection shows the whole gun in the menus, on a tile of twice the width. */
export const isCollection = (finish: FinishId): boolean => COLLECTIONS[finish] !== undefined;

/** Names the model a gun is drawn with: paint does not change it, a collection does. */
export const getModelKey = (id: WeaponId, finish: FinishId): string => getGunLook(id, finish) ? `${id}|${finish}` : id;

const choices = new Map<WeaponId, readonly WeaponFinish[]>();

/** The finishes this gun can wear, in the order they are shown: the paints, then the collections it has a look in. */
export function getFinishChoices(id: WeaponId): readonly WeaponFinish[] {
  let list = choices.get(id);
  if (!list) {
    list = [...WEAPON_FINISHES, ...COLLECTION_FINISHES.filter((finish) => getGunLook(id, finish.id))];
    choices.set(id, list);
  }
  return list;
}

export const canWearFinish = (id: WeaponId, finish: unknown): finish is FinishId =>
  getFinishChoices(id).some((entry) => entry.id === finish);
