import { PAD_OPEN, TOUCH_PLAY } from "../internal";
import type {
  ControlBindings,
  PixelRatioScale,
  StressModeCount,
} from "../types";

export type SettingsTabId =
  | "sensitivity"
  | "audio"
  | "controls"
  | "graphics"
  | "crosshair"
  | "imports"
  | "controller"
  | "touch";

export type BindingKey = keyof ControlBindings;

export type MenuTabOption = {
  id: SettingsTabId;
  label: string;
  hint: string;
};

export type BindingDefinition = {
  key: BindingKey;
  label: string;
  hint: string;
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
if (TOUCH_PLAY) MENU_TABS.push({ id: "touch", label: "Touch and tilt", hint: "Buttons, thumb speed and tilt" });

export const BINDING_ROWS: BindingDefinition[] = [
  { key: "moveForward", label: "Move forward", hint: "Jog; with sprint you run" },
  { key: "moveBackward", label: "Move backward", hint: "A little slower than forward" },
  { key: "moveLeft", label: "Move left", hint: "Sideways to the left" },
  { key: "moveRight", label: "Move right", hint: "Sideways to the right" },
  { key: "sprint", label: "Sprint", hint: "Hold to run; takes you over low cover" },
  { key: "walkModifier", label: "Walk", hint: "Press to walk, again to jog" },
  { key: "crouch", label: "Crouch", hint: "While you sprint: slide" },
  { key: "jump", label: "Jump", hint: "Also over low cover and off walls" },
  { key: "toggleView", label: "Change view", hint: "First person or third person" },
  { key: "peekLeft", label: "Peek left", hint: "Lean left" },
  { key: "peekRight", label: "Peek right", hint: "Lean right" },
  { key: "equipRifle", label: "Primary gun", hint: "Take it in your hands" },
  { key: "equipSniper", label: "Sidearm", hint: "Take it in your hands" },
  { key: "unarmSlot", label: "Empty hands", hint: "Puts the guns away; you run faster" },
  { key: "unarm", label: "Empty hands, second key", hint: "Does the same" },
  { key: "reload", label: "Reload", hint: "Starts by itself when the gun is empty" },
  { key: "inspect", label: "Inspect gun", hint: "Look at it from all sides; you can shoot at any time" },
  { key: "reset", label: "Reset targets", hint: "All targets stand again with full health. In a challenge: start over" },
];
