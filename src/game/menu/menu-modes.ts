/**
 * Modes shown in the menu's Playground tab and on the home screen.
 *
 * To add a mode, append an entry. A mode with a `mapId` is playable and
 * selecting it selects that practice map; a mode without one shows as
 * "In development" and cannot be picked.
 */
import type { MapId } from "../types";

export type MenuMode = {
  id: string;
  /** Short display name, set large on the home screen. */
  name: string;
  /** One sentence on what the mode trains. */
  summary: string;
  /** What the player works on, shown as tags on the mode card. */
  focus: readonly string[];
  /** Practice map this mode loads; leave out while the mode is not built. */
  mapId?: MapId;
};

export const MENU_MODES: readonly MenuMode[] = [
  {
    id: "target-range",
    name: "Target range",
    summary:
      "Open range with standing targets at set distances. Warm up, check your sensitivity, learn each gun's spray.",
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
    id: "movement-course",
    name: "Movement course",
    summary: "A timed run of mantles, vaults, slide ramps, wall jumps and jump gaps, with checkpoints and a best time.",
    focus: ["Slides", "Jumps", "Routes"],
    mapId: "course",
  },
];

export function isModePlayable(mode: MenuMode): mode is MenuMode & { mapId: MapId } {
  return mode.mapId !== undefined;
}

/** The first playable mode for a map, used to label the home screen. */
export function getModeForMap(mapId: MapId): MenuMode {
  return MENU_MODES.find((mode) => mode.mapId === mapId) ?? MENU_MODES[0];
}
