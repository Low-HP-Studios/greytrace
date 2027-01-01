import { useState } from "react";
import { useRun } from "../challenges/run-store";
import { useDevice } from "../input/hands";
import { openGunRack } from "../session";
import { useLoadoutHud } from "./loadout-hud-store";
import { ActionPrint } from "./PadPrint";
import "./gun-prompt.css";

/**
 * He starts with empty hands, and this says how to get a gun. It is gone for good, until the next start, once a gun
 * was in the hands or the gun menu was open. A finger has no key for it: for him it is a button.
 */
export function GunPrompt({ hidden, menuOpen }: { hidden: boolean; menuOpen: boolean }) {
  const [done, setDone] = useState(false);
  const hasGun = useLoadoutHud().wanted !== null;
  const inRun = useRun().phase !== "idle";
  const device = useDevice();
  if (!done && (hasGun || menuOpen)) setDone(true);
  if (done || hidden || inRun) return null;
  return device === "touch"
    ? <button type="button" className="gun-prompt" onClick={openGunRack}>Tap here to pick a gun</button>
    : <p className="gun-prompt">Press <ActionPrint action="guns"><kbd>B</kbd></ActionPrint> to pick a gun</p>;
}
