import type { MapId } from "../types";
import { loadPicture } from "../hud/rack/preload-pictures";
import type { CustomizePart, MenuTab } from "./menu-tabs";

/** Pictures of the game's own halls, made by scripts/menu/make-menu-pictures.py. What lies dark behind a page is soft already. */
const FOLDER = "/assets/menu/";
const PLACES: readonly MapId[] = ["range", "bots", "drones", "lab", "saltern"];

const heroOf = (place: MapId) => `${FOLDER}hero-${place}.webp`;
export const tileOf = (place: MapId) => `${FOLDER}tile-${place}.webp`;

const BEHIND = {
  challenges: `${FOLDER}robot.webp`,
  customize: `${FOLDER}bench.webp`,
  character: `${FOLDER}board.webp`,
  store: `${FOLDER}locker.webp`,
  movement: `${FOLDER}board.webp`,
  career: `${FOLDER}board.webp`,
};

/** What lies behind a page: on Play the place that is picked. */
export function getBackdrop(tab: MenuTab, place: MapId, part: CustomizePart): string {
  if (tab === "play") return heroOf(place);
  return BEHIND[tab === "customize" && part === "character" ? "character" : tab];
}

/** All of them, for the files of a phone. */
export const MENU_PICTURES: readonly string[] = [
  ...PLACES.map(heroOf),
  ...PLACES.map(tileOf),
  ...new Set(Object.values(BEHIND)),
];

/** What the menu shows first, while the loading screen is still up. */
export const loadFirstPictures = (place: MapId) =>
  Promise.all([heroOf(place), ...PLACES.map(tileOf)].map(loadPicture));

/** The rest, so that no page comes up black. */
export const loadOtherPictures = () => Promise.all(MENU_PICTURES.map(loadPicture));
