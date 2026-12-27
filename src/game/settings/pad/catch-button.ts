import { PAD } from "../../input/pad/pad-numbers";
import { type PadMenus, padMenus } from "../../input/pad/pad-menus";
import type { PadButton, PadState } from "../../input/pad/pad-state";

const isAtRest = ({ values, leftX, leftY, rightX, rightY }: PadState) =>
  values.every((value) => value < PAD.buttonOff) &&
  Math.max(Math.hypot(leftX, leftY), Math.hypot(rightX, rightY)) < PAD.menuOff;

/**
 * The next press on the controller goes to `onPress` and to nobody else, and so
 * do all after it until the returned function is called. The menus get the
 * controller back once everything on it is let go, or the button that was just
 * picked would move something there. What is held at the start does not count:
 * `PadMenus.press` hears of new presses only.
 */
export function catchButton(onPress: (button: PadButton) => void): () => void {
  const before = padMenus.current;
  let isDone = false;
  const giveBack = () => {
    if (padMenus.current === mine) padMenus.current = before;
  };
  const mine: PadMenus = {
    open: () => {
      // The page was closed over it, and he plays: nothing may stand in his way.
      if (!isDone || before.open() !== "none") return "all";
      giveBack();
      return "none";
    },
    press: (button) => {
      if (!isDone) onPress(button);
    },
    step: (state) => {
      if (isDone && isAtRest(state)) giveBack();
    },
  };
  padMenus.current = mine;
  return () => {
    isDone = true;
  };
}
