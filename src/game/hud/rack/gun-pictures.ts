import { isPhone } from "../../phone/phone-profile";
import type { WeaponId } from "../../weapons/catalog";
import { getFinishChoices, getGunLook } from "../../weapons/collections";
import { DEFAULT_FINISH_ID, type FinishId, WEAPON_FINISHES } from "../../weapons/finishes/catalog";
import { getOpticPlace } from "../../weapons/optic-places";
import { getDefaultSight, getSightChoices, type SightId } from "../../weapons/sight-choice";
import data from "./gun-pictures.json";

/**
 * The still pictures of the rack and the menu: files made from the gun models by
 * `scripts/weapons/make-pictures.cjs`, which also writes gun-pictures.json. Run
 * it again when a gun, an optic or a finish has changed; the dev server says so.
 */

type Picture = {
  /** Pixels. */
  width: number;
  height: number;
  /** Pixels per metre of gun. */
  scale: number;
};

type Point = readonly [x: number, y: number];

type GunPicture = Picture & {
  /** Where an optic sits, in pixels. */
  mount: Point | null;
  /** The optic it ships with; the picture of an optic is a layer of its own. */
  optic: string | null;
  /** Its iron sights are a layer of their own, for a gun without an optic. */
  irons: boolean;
  /** So is what carries an optic on it. */
  carrier: boolean;
};

export type GunPictures = {
  guns: Record<WeaponId, GunPicture>;
  optics: Record<string, Picture & { mount: Point }>;
};

const { guns, optics, version } = data as unknown as GunPictures & { version: string };
const FOLDER = "/assets/weapons/pictures";
const fileUrl = (name: string) => `${FOLDER}/${name}.webp?v=${version}`;

/**
 * Where a swatch looks, [up, along the barrel] in gun space (metres), when the
 * middle of the receiver is no good: the Pike's is sunk in its stock, so it
 * shows the front end, where receiver, barrel and stock meet.
 */
export const SWATCH_AIM: Partial<Record<WeaponId, readonly [number, number]>> = {
  pike: [0.094, 0.136],
};

/** One image of a gun's picture, placed in parts of the whole (0 to 1). */
export type PictureLayer = { url: string; left: number; top: number; width: number };

/** The size of a gun's picture in metres. */
export function getPictureSize(id: WeaponId) {
  const { width, height, scale } = guns[id];
  return { width: width / scale, height: height / scale };
}

/** The gun in a finish and the sight on it, from the back to the front. */
export function getPictureLayers(id: WeaponId, finish: FinishId, sight = getDefaultSight(id)): PictureLayer[] {
  const gun = guns[id];
  const layers: PictureLayer[] = [];
  const optic = sight === "irons" ? undefined : optics[sight];
  if (optic && gun.mount) {
    const size = gun.scale / optic.scale;
    const forward = sight === "irons" ? 0 : getOpticPlace(id, sight)?.forward ?? 0;
    layers.push({
      url: fileUrl(`opt_${sight}.${finish}`),
      left: (gun.mount[0] + forward * gun.scale - optic.mount[0] * size) / gun.width,
      top: (gun.mount[1] - optic.mount[1] * size) / gun.height,
      width: (optic.width * size) / gun.width,
    });
  } else if (gun.irons) {
    layers.push({ url: fileUrl(`${id}.irons`), left: 0, top: 0, width: 1 });
  }
  // The gun covers the foot of what is mounted on it, and a bridge over its slide goes past its side.
  layers.push({ url: fileUrl(`${id}.${finish}`), left: 0, top: 0, width: 1 });
  if (optic && gun.carrier) layers.push({ url: fileUrl(`${id}.mount`), left: 0, top: 0, width: 1 });
  return layers;
}

const getSwatchSheet = (id: WeaponId) => fileUrl(`${id}.swatches`);

/**
 * CSS background that shows one finish of a gun's swatch sheet, in a box of any size. A collection is
 * more than a color: it shows the whole gun, for a box about as wide as a gun.
 */
export function getSwatchBackground(id: WeaponId, finish: FinishId) {
  if (getGunLook(id, finish)) {
    return { backgroundImage: `url("${fileUrl(`${id}.${finish}`)}")`, backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat" };
  }
  const last = WEAPON_FINISHES.length - 1;
  const index = WEAPON_FINISHES.findIndex((entry) => entry.id === finish);
  return {
    backgroundImage: `url("${getSwatchSheet(id)}")`,
    backgroundSize: `${WEAPON_FINISHES.length * 100}% 100%`,
    backgroundPosition: `${(index * 100) / last}% 0`,
  };
}

/** All sights a gun can wear, the one it ships with first. */
const getAllSights = (id: WeaponId): readonly SightId[] => {
  const choices = getSightChoices(id);
  return choices.length > 0 ? choices : [getDefaultSight(id)];
};

/** A gun in a finish with each of its sights: a change must not wait for a picture. */
export const getPictureUrls = (id: WeaponId, finish: FinishId): string[] =>
  getAllSights(id).flatMap((sight) => getPictureLayers(id, finish, sight).map((layer) => layer.url));

/** The tiles of a gun's finishes: one sheet, and a picture for each collection. */
export const getFinishTileUrls = (id: WeaponId): string[] => [
  getSwatchSheet(id),
  ...getFinishChoices(id).filter(({ id: finish }) => getGunLook(id, finish)).map(({ id: finish }) => fileUrl(`${id}.${finish}`)),
];

/**
 * What the rack shows at first: every gun in its finish, all swatch sheets, and the tiles of the collections. A phone
 * gets only the guns with it; the rest comes right after (phone/file-plan.ts).
 */
export function getRackPictureUrls(finishOf: (id: WeaponId) => FinishId = () => DEFAULT_FINISH_ID): string[] {
  const ids = Object.keys(guns) as WeaponId[];
  const ready = ids.flatMap((id) => getPictureUrls(id, finishOf(id)));
  if (isPhone) return [...new Set(ready)];
  return [...new Set([
    ...ready,
    ...ids.flatMap(getFinishTileUrls),
  ])];
}
