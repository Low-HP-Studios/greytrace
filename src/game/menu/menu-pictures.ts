import { MOVEMENT_MAPS } from "../../sim/maps/moves";
import { phoneFile } from "../phone/phone-files";
import type { MapId } from "../types";
import { loadPicture } from "../hud/rack/preload-pictures";
import type { CustomizePart, MenuTab } from "./menu-tabs";

/**
 * Pictures of the game's own places: those of Play by scripts/menu/make-play-pictures.cjs, out of the game itself, the
 * soft ones behind the other pages by scripts/menu/make-menu-pictures.py.
 */
const FOLDER = "/assets/menu/";
const PLACES: readonly MapId[] = ["range", "bots", "drones", "saltern"];
/** Behind the page of the movement maps; those of the maps are made by scripts/moves/make-pictures.cjs. */
const MOVES: readonly MapId[] = [...MOVEMENT_MAPS.map(({ id }) => id), "lab"];

const heroOf = (place: MapId) => phoneFile(`${FOLDER}hero-${place}.webp`);
export const tileOf = (place: MapId) => `${FOLDER}tile-${place}.webp`;
/** On the card that opens the page of the movement maps. */
export const MOVEMENT_TILE = `${FOLDER}tile-movement.webp`;

/** The one to shoot on Play (play/ShootDrone.tsx). */
export const DRONE_PICTURE = `${FOLDER}drone.webp`;

const BEHIND = {
  challenges: `${FOLDER}robot.webp`,
  customize: `${FOLDER}bench.webp`,
  character: `${FOLDER}board.webp`,
  store: `${FOLDER}locker.webp`,
  career: `${FOLDER}board.webp`,
};

/** What lies behind a page: on Play and Movement the place that is picked. */
export function getBackdrop(tab: MenuTab, place: MapId, part: CustomizePart): string {
  if (tab === "play" || tab === "movement") return heroOf(place);
  return BEHIND[tab === "customize" && part === "character" ? "character" : tab];
}

/** All of them, for the files of a phone. */
export const MENU_PICTURES: readonly string[] = [
  ...[...PLACES, ...MOVES].map(heroOf),
  ...PLACES.map(tileOf),
  MOVEMENT_TILE,
  DRONE_PICTURE,
  ...new Set(Object.values(BEHIND)),
];

/** What the menu shows first, while the loading screen is still up. */
export const loadFirstPictures = (place: MapId) =>
  Promise.all([heroOf(place), ...PLACES.map(tileOf), MOVEMENT_TILE].map(loadPicture));

/** The rest, so that no page comes up black. */
export const loadOtherPictures = () => Promise.all(MENU_PICTURES.map(loadPicture));
