/**
 * Modes listed in the mode selector on the menu's Play screen.
 *
 * To add a mode, append an entry. A mode with a `mapId` is playable and
 * selecting it selects that practice map; a mode without one shows as
 * "In development" and cannot be picked. Mark a mode `internal` to list it
 * only on the dev server or with `?internal` in the URL.
 */
import { INTERNAL_CONTENT, MOVEMENT_MAP_OPEN, SALTERN_OPEN } from "../internal";
import type { MapId } from "../types";

export type MenuMode = {
  id: string;
  /** Short display name, set large on the home screen. */
  name: string;
  /** The name of a place keeps its capital in a sentence. */
  isPlace?: boolean;
  /** One sentence on what the mode trains. */
  summary: string;
  /** What the player works on, shown as tags on the mode card. */
  focus: readonly string[];
  /** Practice map this mode loads; leave out while the mode is not built. */
  mapId?: MapId;
  /** Listed only on the dev server or with `?internal` in the URL. */
  internal?: boolean;
};

export const MENU_MODES: readonly MenuMode[] = [
  {
    id: "target-range",
    name: "Target range",
    summary:
      "Open lane with standing targets 10 to 70 m from where you stand. Warm up, check your sensitivity, learn each gun's spray.",
    focus: ["Flicks", "Spray control", "Range"],
    mapId: "range",
  },
  {
    id: "bot-range",
    name: "Bot range",
    summary: "Targets that strafe, peek and crouch, so you track bodies that move like players.",
    focus: ["Tracking", "Peeks"],
    mapId: "bots",
  },
  {
    id: "drone-range",
    name: "Drone range",
    summary: "Fast airborne targets on changing paths for vertical tracking and target switching.",
    focus: ["Air tracking", "Switching"],
    mapId: "drones",
  },
  {
    id: "movement-lab",
    name: "Movement",
    summary: "Eighteen stations that teach one move each, and a course against the clock.",
    focus: ["Slides", "Bounces", "Timed run"],
    mapId: "lab",
    // Listed for everybody once the switch in internal.ts says so.
    internal: !MOVEMENT_MAP_OPEN,
  },
  {
    id: "saltern",
    name: "Saltern",
    isPlace: true,
    summary: "An old salt works by the sea. Bots walk all of it: hold a lane, or hunt them.",
    focus: ["Lanes", "Tracking", "Peeks"],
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
