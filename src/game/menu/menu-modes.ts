/**
 * Modes listed in the mode selector on the menu's Play screen.
 *
 * To add a mode, append an entry. A mode with a `mapId` is playable and
 * selecting it selects that practice map; a mode without one shows as
 * "In development" and cannot be picked. Mark a mode `internal` to list it
 * only on the dev server or with `?internal` in the URL. The movement maps have
 * a page of their own (movement/MovementPage.tsx), which a card beside these opens.
 */
import { INTERNAL_CONTENT, SALTERN_OPEN } from "../internal";
import type { MapId } from "../types";
import type { PlaceId } from "./play/play-places";

export type MenuMode = {
  id: string;
  /** Short display name, set large on the home screen. */
  name: string;
  /** The name of a place keeps its capital in a sentence. */
  isPlace?: boolean;
  /** What waits there, and what it is good for: two lines on the page. */
  summary: string;
  /** Two or three words under the name on its picture. */
  short: string;
  /** Practice map this mode loads; leave out while the mode is not built. */
  mapId?: PlaceId;
  /** Listed only on the dev server or with `?internal` in the URL. */
  internal?: boolean;
};

export const MENU_MODES: readonly MenuMode[] = [
  {
    id: "target-range",
    name: "Target range",
    summary: "Robots stand still, 10 to 70 m away. Warm up and learn how each gun kicks.",
    short: "Still robots",
    mapId: "range",
  },
  {
    id: "bot-range",
    name: "Bot range",
    summary: "Robots strafe, peek and crouch. Keep your aim on them while they move.",
    short: "Moving robots",
    mapId: "bots",
  },
  {
    id: "drone-range",
    name: "Drone range",
    summary: "Eight slow drones, close together. Pull your spray from one to the next.",
    short: "Flying targets",
    mapId: "drones",
  },
  {
    id: "saltern",
    name: "Saltern",
    isPlace: true,
    summary: "An old salt works by the sea, with robots walking all of it. Hold a lane or hunt them.",
    short: "A whole map",
    mapId: "saltern",
    internal: !SALTERN_OPEN,
  },
];

/** The modes the menu lists: every mode, less `internal` ones on the live site. */
export function getListedMenuModes(): readonly MenuMode[] {
  return MENU_MODES.filter((mode) => INTERNAL_CONTENT || !mode.internal);
}

export function isModePlayable(mode: MenuMode): mode is MenuMode & { mapId: MapId } {
  return mode.mapId !== undefined;
}

/** The first playable mode for a map, used to label the home screen. */
export function getModeForMap(mapId: MapId): MenuMode {
  return MENU_MODES.find((mode) => mode.mapId === mapId) ?? MENU_MODES[0];
}
