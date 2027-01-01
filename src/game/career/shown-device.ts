import { useState, useSyncExternalStore } from "react";
import { handSettings, onHandSettings } from "../input/hand-settings";
import { type Device, DEVICES, useDevice } from "../input/hands";
import type { AssistStrength } from "../input/pad/pad-settings";
import { careerOf, hasCareer } from "./career-store";

/** The mouse always has a place, so there it is asked whether anything is in it. */
function hasNumbers(device: Device): boolean {
  if (device !== "mouse") return hasCareer(device);
  const { seconds, runs } = careerOf("mouse").get().data;
  return seconds > 0 || Object.keys(runs).length > 0;
}

/**
 * Whose numbers a page shows: first those of the device in use, then what is
 * picked. `devices`: whose there are to pick from. `has`: whether a device has anything to show here.
 */
export function useShownDevice(has: (device: Device) => boolean = hasNumbers) {
  const inUse = useDevice();
  const [device, setDevice] = useState(inUse);
  const devices = DEVICES.filter((one) => one === device || one === inUse || has(one));
  return { device, devices, setDevice };
}

/** The aim assist as it is set now; null for the mouse. */
export const useAssistOf = (device: Device): AssistStrength | null =>
  useSyncExternalStore(onHandSettings, () => (device === "mouse" ? null : handSettings[device].assist));
