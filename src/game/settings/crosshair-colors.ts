import { type CrosshairColor } from "../types";
import {  } from "../types";

export const CROSSHAIR_COLOR_HEX: Record<CrosshairColor, string> = {
  white: "#eff7ff",
  green: "#57f287",
  red: "#ff5666",
  yellow: "#ffd45e",
  cyan: "#53dfff",
  magenta: "#ff63df",
};

export const CROSSHAIR_COLOR_OPTIONS: Array<{
  id: CrosshairColor;
  label: string;
}> = [
  { id: "white", label: "White" },
  { id: "green", label: "Green" },
  { id: "red", label: "Red" },
  { id: "yellow", label: "Yellow" },
  { id: "cyan", label: "Cyan" },
  { id: "magenta", label: "Magenta" },
];
