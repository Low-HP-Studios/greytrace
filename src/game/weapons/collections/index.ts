import type { SkinKillSoundId } from "../../audio/kill-sounds";
import type { WeaponId } from "../catalog";
import { COLLECTION_FINISHES, type FinishId, WEAPON_FINISHES, type WeaponFinish } from "../finishes/catalog";
import type { Plan, PlanNeed } from "../reloads/plan";
import type { PlanStyle } from "./restyle";

/**
 * Our own gun collections. A collection is a finish (finishes/catalog.ts) that also gives a gun
 * another outer shape, with sounds, a light and small touches in the reload of its own. It is chosen
 * and saved like every other finish.
 *
 * It is a look and nothing else: rules, times, recoil, holds, sights and sockets are those of the
 * normal gun, so none of its numbers are ever named here. The models come from
 * scripts/blender/make_collection_guns.py. No three.js: tests and settings read this file.
 *
 * Each gun of a collection has a file of its own here, `<gun>-<collection>.ts`, that exports its
 * `look`. It is found by its name: there is no list to add it to. So the file comes last, when its
 * model, sounds and pictures are there: from then on the gun has a tile in the menus.
 */

/** What only a collection plays, next to the cues of a reload. */
export type LookCue = "platesOpen" | "platesClose";

/**
 * A node of the model that opens: all the way open it is turned and moved by this, about its own
 * origin. Most of them open while the magazine is out; one with `follows` goes with a part.
 */
export type LookPlate = {
  /** Its name without the side: there is one with an `l` behind it, one with an `r`, or both. */
  node: string;
  /** Its front goes down, about its rear end. */
  turnDeg: number;
  /** Its lower edge swings away from the gun, about its upper one: there its origin has to be. */
  swingDeg?: number;
  /** Metres: away from the gun, up, and forward along the barrel. */
  out: number;
  up?: number;
  forward?: number;
  /** When it starts to open, as a share of the time they all take. It shuts in the opposite order. */
  after?: number;
  /** How much of that time it needs itself; 0.7 if not given. For one after the other: three with 0.33, after 0, 0.33 and 0.66. */
  takes?: number;
  /**
   * It has no time of its own but goes with a part of the gun, in a shot, a reload and a look at the
   * gun alike: it is open once a part that slides has gone `over` metres, or one that turns `over` degrees.
   */
  follows?: { part: "part_bolt" | "part_pump" | "part_charge" | "part_cover" | "part_crane"; over: number };
};

/** The lit line, which is as long as the magazine is full. */
export type LookLight = {
  /** Where it begins and ends along the barrel, metres from the origin of its own node. */
  from: number;
  to: number;
  /**
   * It lies round the barrel instead. `from` and `to` are then shares of a turn about the origin of
   * its node, clockwise as the player sees it, 0 at the top.
   */
  round?: boolean;
  /** A round line stays out of this share of a turn, half of it on each side of the lowest point: there the gun hides it. */
  gap?: number;
  /**
   * It is cut into this many equal steps with a dark gap between them. Each step stands for as many
   * rounds: with one it is on or off, with more it dims as they go. So the magazine has to be a
   * multiple of it (tests/collections.test.mjs).
   */
  steps?: number;
  /** A shot does not run along the whole line: the shots of a burst flash one step each. */
  stepPerShot?: boolean;
  /** How bright it is; 1 if not given. */
  level?: number;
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
  /** What its kills sound like, in place of the kill sound the player chose; without it that one is heard. */
  killSound?: SkinKillSoundId;
  light: LookLight;
  /** After an empty magazine the line fills when the slide runs home, not when the magazine is in. */
  fillsWithSlide?: boolean;
  plates: readonly LookPlate[];
  /** How long the plates take to open, ms; 125 if not given. They always shut in 120, before a hand comes back to the gun. */
  openMs?: number;
  style?: PlanStyle;
  inspect?: LookInspect;
};

/** By collection and gun, from the names of the files. */
export const COLLECTIONS: Partial<Record<FinishId, Partial<Record<WeaponId, GunLook>>>> = {};
for (const [file, look] of Object.entries(import.meta.glob<GunLook>("./*-*.ts", { eager: true, import: "look" }))) {
  const [id, finish] = file.slice("./".length, -".ts".length).split("-") as [WeaponId, FinishId];
  (COLLECTIONS[finish] ??= {})[id] = look;
}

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
