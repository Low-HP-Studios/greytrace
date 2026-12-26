import type { SettingsTabId } from "./settings";

export function menuTitle(tab: SettingsTabId) {
  switch (tab) {
    case "sensitivity":
      return "Sensitivity";
    case "audio":
      return "Audio";
    case "controls":
      return "Controls";
    case "graphics":
      return "Graphics";
    case "crosshair":
      return "Crosshair";
    case "controller":
      return "Controller";
    case "touch":
      return "Touch and tilt";
    case "imports":
      return "Imports";
    default:
      return "Settings";
  }
}

/** Keys whose code is longer than what is printed on them. */
const KEY_NAMES: Record<string, string> = {
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  IntlBackslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  CapsLock: "Caps",
  WheelUp: "Wheel up",
  WheelDown: "Wheel down",
  MouseMiddle: "Mouse 3",
  MouseBack: "Mouse 4",
  MouseForward: "Mouse 5",
};

export function formatKeyCode(code: string) {
  if (code === "") return "None";
  if (code in KEY_NAMES) return KEY_NAMES[code];
  if (code.startsWith("Key")) return code.slice(3).toUpperCase();
  if (code.startsWith("Digit")) return code.slice(5);
  if (code === "Space") return "Space";
  if (code === "ShiftLeft") return "L-Shift";
  if (code === "ShiftRight") return "R-Shift";
  if (code === "ControlLeft") return "L-Ctrl";
  if (code === "ControlRight") return "R-Ctrl";
  if (code === "AltLeft") return "L-Alt";
  if (code === "AltRight") return "R-Alt";
  if (code.startsWith("Arrow")) return code.slice(5);
  return code;
}
