import { PAD_OPEN, TOUCH_PLAY } from "../internal";
import type {
  PixelRatioScale,
  StressModeCount,
} from "../types";
import type { BindingKey } from "./bindings";

export type SettingsTabId =
  | "sensitivity"
  | "audio"
  | "controls"
  | "graphics"
  | "crosshair"
  | "imports"
  | "controller"
  | "touch";

export type MenuTabOption = {
  id: SettingsTabId;
  label: string;
  hint: string;
};

export type BindingDefinition = {
  key: BindingKey;
  label: string;
  hint: string;
  /** It lasts as long as the key is down: a notch of the wheel is over at once. */
  held?: true;
};

export const STRESS_STEPS: StressModeCount[] = [0, 50, 100, 200];

export const PIXEL_RATIO_OPTIONS: Array<{ value: PixelRatioScale; label: string }> = [
  { value: 0.5, label: "50%" },
  { value: 0.75, label: "75%" },
  { value: 1, label: "100%" },
];


export const MENU_TABS: MenuTabOption[] = [
  { id: "sensitivity", label: "Sensitivity", hint: "Mouse speed and aiming" },
  { id: "audio", label: "Audio", hint: "Volumes and the kill sound" },
  { id: "controls", label: "Controls", hint: "Keys and movement" },
  { id: "graphics", label: "Graphics", hint: "Picture and speed" },
  { id: "crosshair", label: "Crosshair", hint: "Crosshair and sights" },
  { id: "imports", label: "Imports", hint: "Copy or load your settings" },
];
if (PAD_OPEN) MENU_TABS.push({ id: "controller", label: "Controller", hint: "Sticks, buttons and vibration" });
if (TOUCH_PLAY) MENU_TABS.unshift({ id: "touch", label: "Touch", hint: "Thumb speed and buttons" });

/**
 * On a phone: what one changes there comes first. Mouse speed is on the list only while a mouse plays, and
 * Controls, which has no keys then, says what is left on it.
 */
const PHONE_TABS: readonly SettingsTabId[] = ["touch", "audio", "graphics", "crosshair", "imports", "controls", "controller"];

export function getPhoneTabs(hasKeys: boolean): MenuTabOption[] {
  const ids: readonly SettingsTabId[] = hasKeys ? [...PHONE_TABS, "sensitivity"] : PHONE_TABS;
  return ids.flatMap((id) => MENU_TABS.filter((tab) => tab.id === id))
    .map((tab) => (tab.id === "controls" && !hasKeys ? { ...tab, label: "Movement" } : tab));
}

export const BINDING_ROWS: BindingDefinition[] = [
  { key: "moveForward", label: "Move forward", hint: "Jog; with sprint you run. On the wheel: in a jump your speed turns to where you look" },
  { key: "moveBackward", label: "Move backward", hint: "A little slower than forward" },
  { key: "moveLeft", label: "Move left", hint: "Sideways to the left" },
  { key: "moveRight", label: "Move right", hint: "Sideways to the right" },
  { key: "sprint", label: "Sprint", hint: "Hold to run", held: true },
  { key: "walkModifier", label: "Walk", hint: "Press to walk, again to jog" },
  { key: "crouch", label: "Crouch (hold)", hint: "Low while the key is down. While you sprint: slide", held: true },
  { key: "crouchToggle", label: "Crouch (toggle)", hint: "One press down, one press up. While you sprint: slide" },
  { key: "jump", label: "Jump", hint: "Also over and onto blocks and off walls. Again just as you come onto the top: a boost" },
  { key: "toggleView", label: "Change view", hint: "First person or third person" },
  { key: "peekLeft", label: "Peek left", hint: "Lean left", held: true },
  { key: "peekRight", label: "Peek right", hint: "Lean right", held: true },
  { key: "equipRifle", label: "Primary gun", hint: "Take it in your hands" },
  { key: "equipSniper", label: "Sidearm", hint: "Take it in your hands" },
  { key: "unarm", label: "Empty hands", hint: "Puts the guns away; you run faster" },
  { key: "reload", label: "Reload", hint: "Starts by itself when the gun is empty" },
  { key: "zoom", label: "Change zoom", hint: "While you aim with a scope that has two. The wheel always does it too" },
  { key: "melee", label: "Melee", hint: "A quick punch, also with a gun. With empty hands left click does the same, and right click hits harder" },
  { key: "inspect", label: "Inspect gun", hint: "Look at it from all sides; you can shoot at any time" },
  { key: "reset", label: "Reset targets", hint: "All targets stand again with full health. In a challenge: start over" },
];
