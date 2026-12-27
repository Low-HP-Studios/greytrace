import { getSession, isHeldByHands, resumeWith } from "../../session";
import { isMouseHeld } from "../../session-input";
import { askedBy } from "../who-asks";
import type { PadButton, PadState } from "./pad-state";

/** Who gets the controller while something other than play is open. */
export type PadMenus = {
  /** "none": all of it is play's. "buttons": the sticks still move the player (the card of a challenge). "all": nothing is. */
  open: () => "none" | "buttons" | "all";
  /** A real press. Nothing that was held when the picture changed comes here. */
  press: (button: PadButton, nowMs: number) => void;
  /** Once per reading while something is open: held directions, scrolling. */
  step: (state: PadState, nowMs: number) => void;
};

/** The range is open and somebody holds it. */
export function isInPlay(): boolean {
  const session = getSession();
  return session.phase === "playing" && session.overlay === "none" &&
    (isHeldByHands(session) || isMouseHeld());
}

/** Just enough to play: start, go on, close. The menus have more than this. */
const SIMPLE_MENUS: PadMenus = {
  open: () => (isInPlay() ? "none" : "all"),
  press: (button) => {
    const { phase, overlay } = getSession();
    if (phase === "menu") {
      const play = button === "south" ? document.querySelector<HTMLElement>(".gt-play") : null;
      if (play && !play.closest("[inert]")) askedBy("pad", () => play.click());
      return;
    }
    if (button === "south" || button === "east" || (button === "menu" && overlay !== "guns") ||
      (button === "view" && overlay === "guns")) resumeWith("pad");
  },
  step: () => undefined,
};

/** The menus of `input/focus/` put themselves in here. */
export const padMenus: { current: PadMenus } = { current: SIMPLE_MENUS };
