import { RACK_BAYS } from "../../hud/rack/rack-places";
import type { WeaponId } from "../../weapons/catalog";
import { getGunLook } from "../../weapons/collections";
import type { FinishId } from "../../weapons/finishes/catalog";
import { MELEE_LOOKS } from "../../weapons/melee-looks";

/**
 * The skin lines of the store, as data. The first one hangs in the large locker, every other one gets a locker beside
 * it: a new line needs its entry here, its collection (weapons/collections/), and the colors of its locker (store.css).
 * Nothing is listed that does not exist.
 */
export type SkinLine = {
  /** The collection of its guns. */
  finish: FinishId;
  name: string;
  /** One sentence. */
  text: string;
  /** What is special about it: a word or two, and a short line. */
  has: readonly { name: string; line: string }[];
  /** How one gets it, in two or three words. */
  how: string;
};

export const LINES: readonly SkinLine[] = [
  {
    finish: "strake",
    name: "Strake",
    text: "A new shape for all 13 guns, and a knife.",
    has: [
      { name: "Own shape", line: "New plates. Sights and aim stay the same." },
      { name: "Own sounds", line: "Its own shots, reloads and hits." },
      { name: "A light that counts", line: "It gets shorter with every shot and fills up as you reload." },
    ],
    how: "Free now",
  },
];

/** What hangs in a locker. */
export type StorePiece = { gun: WeaponId; melee?: undefined } | { gun?: undefined; melee: string };

/** The guns that have this line as they lie in the gun menu, the long ones first, and then its knives. */
export function getPieces({ finish }: Pick<SkinLine, "finish">): StorePiece[] {
  const guns = RACK_BAYS.flatMap(({ places }) => places.map(({ gun }) => gun));
  return [
    ...guns.filter((gun) => getGunLook(gun, finish)).map((gun) => ({ gun })),
    ...MELEE_LOOKS.filter(({ collection }) => collection === finish).map(({ id }) => ({ melee: id })),
  ];
}
