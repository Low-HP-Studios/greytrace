import type { ControlBindings } from "../types";

/** Everything the hands can ask for, by whatever device. */
export type HandAction =
  | "fire" | "aim" | "jump" | "crouch" | "sprint" | "peekLeft" | "peekRight"
  | "reload" | "otherGun" | "primary" | "sidearm" | "unarm" | "zoomOrView"
  | "zoom" | "view" | "inspect" | "reset" | "guns" | "pause" | "help" | "botLevel" | "lookAround" | "melee";

export type ActionInfo = {
  /** In the button list of the settings. */
  name: string;
  /** The same in the list of a controller, where holding the button does something else as well. */
  padName?: string;
  /** The key that does the same: one of the player's own, one that is fixed, or a word for the mouse. */
  key?: keyof ControlBindings;
  fixedKey?: string;
  mouse?: string;
  /** It lasts as long as it is held; the others happen on the press. */
  held?: true;
};

export const HAND_ACTIONS: Record<HandAction, ActionInfo> = {
  fire: { name: "Fire", mouse: "Click", held: true },
  aim: { name: "Aim", mouse: "Right click", held: true },
  jump: { name: "Jump", key: "jump", held: true },
  crouch: { name: "Crouch, slide", key: "crouch", held: true },
  sprint: { name: "Sprint", key: "sprint", held: true },
  peekLeft: { name: "Peek left", key: "peekLeft", held: true },
  peekRight: { name: "Peek right", key: "peekRight", held: true },
  reload: { name: "Reload", key: "reload" },
  otherGun: { name: "Other gun (hold: empty hands)" },
  primary: { name: "Long gun", key: "equipRifle" },
  sidearm: { name: "Sidearm", key: "equipSniper" },
  unarm: { name: "Empty hands", key: "unarm" },
  zoomOrView: { name: "Zoom, or camera" },
  zoom: { name: "Zoom", key: "zoom", mouse: "Wheel" },
  view: { name: "Camera", key: "toggleView" },
  inspect: { name: "Look at the gun", key: "inspect" },
  reset: { name: "Reset targets, run again", key: "reset" },
  guns: { name: "Guns", fixedKey: "KeyB" },
  pause: { name: "Pause", fixedKey: "Escape" },
  help: { name: "Help", fixedKey: "KeyH" },
  botLevel: { name: "Bot level", padName: "Bot level (hold: help, end run)", fixedKey: "KeyN" },
  // Only on the glass so far: no key and no button of a controller has it.
  lookAround: { name: "Look around", held: true },
  // D-pad left on a controller, the fist button on the glass; with empty hands Fire does the same, and Aim a heavy one.
  melee: { name: "Melee", key: "melee" },
};
