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
  | "imports";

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
  { id: "sensitivity", label: "Sensitivity", hint: "Mouse aim and ADS" },
  { id: "audio", label: "Audio", hint: "Mix levels" },
  { id: "controls", label: "Controls", hint: "Bindings and behavior" },
  { id: "graphics", label: "Graphics", hint: "Render and performance" },
  { id: "crosshair", label: "Crosshair", hint: "Preview and tuning" },
  { id: "imports", label: "Imports", hint: "Profiles and presets" },
];

export const BINDING_ROWS: BindingDefinition[] = [
  { key: "moveForward", label: "Move Forward", hint: "Walk forward" },
  { key: "moveBackward", label: "Move Backward", hint: "Backpedal" },
  { key: "moveLeft", label: "Move Left", hint: "Strafe left" },
  { key: "moveRight", label: "Move Right", hint: "Strafe right" },
  { key: "sprint", label: "Run Modifier", hint: "Hold to run; carries you over low cover" },
  { key: "walkModifier", label: "Walk", hint: "Press to walk, again to jog" },
  { key: "crouch", label: "Crouch", hint: "Hold / toggle stance; out of a run, slide" },
  { key: "jump", label: "Jump", hint: "Also over low cover and off walls" },
  { key: "toggleView", label: "Toggle View", hint: "FPP / TPP" },
  { key: "peekLeft", label: "Peek Left", hint: "Lean left" },
  { key: "peekRight", label: "Peek Right", hint: "Lean right" },
  { key: "equipRifle", label: "Equip Primary", hint: "Weapon slot" },
  { key: "equipSniper", label: "Equip Sidearm", hint: "Weapon slot" },
  { key: "unarmSlot", label: "Unarmed", hint: "Put the guns away" },
  { key: "unarm", label: "Unarmed, Second Key", hint: "Does the same" },
  { key: "reload", label: "Reload", hint: "Manual reload" },
  { key: "inspect", label: "Inspect Gun", hint: "Look it over; it is ready at once" },
  { key: "reset", label: "Reset Targets", hint: "Practice reset" },
];
