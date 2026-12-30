import { useEffect, useRef, useState } from "react";
import { askTilt, TILT_TROUBLE } from "../../input/touch/tilt-permission";
import type { TouchSettings } from "./touch-settings";

export const TILTS = [
  { value: "off", label: "Off" },
  { value: "aiming", label: "While aiming" },
  { value: "always", label: "Always" },
] as const;

/** What he reads under the switch, as long as nothing went wrong. */
const TILT_WORDS: Readonly<Record<TouchSettings["tilt"], string>> = {
  off: "Turn the phone itself to aim, on top of your thumb.",
  aiming: "With the sight up, turning the phone aims.",
  always: "Turning the phone turns the view, all the time.",
};

/**
 * The switch for the tilt, wherever it stands. The phone is asked in the same tap; when it says
 * no, the switch goes back to Off with one sentence.
 */
export function useTiltChoice(tilt: TouchSettings["tilt"], set: (part: Pick<TouchSettings, "tilt">) => void) {
  const [trouble, setTrouble] = useState<string | null>(null);
  const latest = useRef(set);
  /** A newer pick, or a closed page: the answer to an older one says nothing here any more. */
  const pickRef = useRef(0);
  useEffect(() => {
    latest.current = set;
  });
  const pick = (next: TouchSettings["tilt"]) => {
    pickRef.current += 1;
    const mine = pickRef.current;
    setTrouble(null);
    set({ tilt: next });
    if (next === "off") return;
    void askTilt().then((answer) => {
      if (answer === "on" || mine !== pickRef.current) return;
      setTrouble(TILT_TROUBLE[answer]);
      latest.current({ tilt: "off" });
    });
  };
  return { pick, hint: trouble ?? TILT_WORDS[tilt], hasTrouble: trouble !== null };
}
