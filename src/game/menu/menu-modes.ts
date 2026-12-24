/**
 * Modes listed in the mode selector on the menu's Play screen.
 *
 * To add a mode, append an entry. A mode with a `mapId` is playable and
 * selecting it selects that practice map; a mode without one shows as
 * "In development" and cannot be picked. Mark a mode `internal` to list it
 * only on the dev server or with `?internal` in the URL.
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
    name: "Movement lab",
    summary: "Sixteen stations that teach one move each, from the first sprint to the wall bounce, and a timed course at the end.",
    focus: ["Slides", "Bounces", "Timed run"],
    mapId: "lab",
    // For testing, not for the live site: dev server or ?internal only.
    internal: true,
  },
];

function showInternalModes(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).has("internal");
}

/** The modes the menu lists: every mode, less `internal` ones on the live site. */
export function getListedMenuModes(): readonly MenuMode[] {
  const showInternal = showInternalModes();
  return MENU_MODES.filter((mode) => showInternal || !mode.internal);
}

export function isModePlayable(mode: MenuMode): mode is MenuMode & { mapId: MapId } {
  return mode.mapId !== undefined;
}

/** The first playable mode for a map, used to label the home screen. */
export function getModeForMap(mapId: MapId): MenuMode {
  return MENU_MODES.find((mode) => mode.mapId === mapId) ?? MENU_MODES[0];
}
