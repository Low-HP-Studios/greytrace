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
    case "imports":
      return "Imports";
    default:
      return "Settings";
  }
}

export function formatKeyCode(code: string) {
  if (code === "") return "None";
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
