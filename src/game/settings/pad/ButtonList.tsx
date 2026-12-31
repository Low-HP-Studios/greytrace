import { useEffect, useRef, useState } from "react";
import { PadPrint } from "../../hud/PadPrint";
import { HAND_ACTIONS } from "../../input/actions";
import { useDevice } from "../../input/hands";
import type { PadPictures } from "../../input/pad/brand";
import { padName } from "../../input/pad/pad-names";
import { getPadLayout, PAD_ACTIONS, type PadAction, type PadSettings, PAUSE_BUTTON } from "../../input/pad/pad-settings";
import type { PadButton } from "../../input/pad/pad-state";
import { catchButton } from "./catch-button";
import { giveButton } from "./own-buttons";

/** So long a row waits for a button. */
const GIVE_UP_MS = 5000;

/** What every button does. A row waits for the next press and swaps with whoever had that button. */
export function ButtonList({ pad, pictures, onChange }: {
  pad: PadSettings;
  pictures: PadPictures;
  onChange: (change: (pad: PadSettings) => PadSettings) => void;
}) {
  const [waiting, setWaiting] = useState<PadAction | null>(null);
  /** Said below the list: what the last press did. */
  const [said, setSaid] = useState("");
  const rowRef = useRef<HTMLDivElement>(null);
  const layout = getPadLayout(pad);
  const byPad = useDevice() === "pad";
  const word = (button: PadButton) => padName(button, pictures);
  const nameOf = (action: PadAction) => HAND_ACTIONS[action].padName ?? HAND_ACTIONS[action].name;

  const latest = useRef<{ take: (action: PadAction, button: PadButton) => void }>({ take: () => undefined });
  latest.current.take = (action, button) => {
    if (button === PAUSE_BUTTON) {
      setSaid(`${word(button)} always pauses. Press another button for ${nameOf(action)}.`);
      return;
    }
    const other = PAD_ACTIONS.find((one) => one !== action && layout[one] === button);
    onChange((now) => giveButton(now, action, button));
    setSaid(other
      ? `${nameOf(action)} is now ${word(button)}. ${nameOf(other)} took ${word(layout[action])}.`
      : `${nameOf(action)} is ${word(button)}.`);
    setWaiting(null);
  };

  useEffect(() => {
    if (!waiting) return;
    const ended = new AbortController();
    const { signal } = ended;
    const giveUp = () => setWaiting(null);
    let timer = setTimeout(giveUp, GIVE_UP_MS);
    const letGo = catchButton((button) => {
      clearTimeout(timer);
      timer = setTimeout(giveUp, GIVE_UP_MS);
      latest.current.take(waiting, button);
    });
    // Before the settings window and the pause hear of it.
    window.addEventListener("keydown", (event) => {
      if (event.code !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      giveUp();
    }, { capture: true, signal });
    // On the row itself the click does it.
    window.addEventListener("pointerdown", ({ target }) => {
      if (!(target instanceof Node && rowRef.current?.contains(target))) giveUp();
    }, { capture: true, signal });
    return () => {
      clearTimeout(timer);
      letGo();
      ended.abort();
    };
  }, [waiting]);

  return (
    <>
      <div className="keybind-grid pad-buttons">
        {PAD_ACTIONS.map((action) => {
          const isWaiting = waiting === action;
          return (
            <div
              key={action}
              ref={isWaiting ? rowRef : undefined}
              className={`keybind-row${isWaiting ? " capturing" : ""}`}
              // The button's own clicks come up to here too.
              onClick={() => {
                setSaid("");
                setWaiting(isWaiting ? null : action);
              }}
            >
              <div className="keybind-label">{nameOf(action)}</div>
              <button
                type="button"
                aria-label={isWaiting ? `Press the button for ${nameOf(action)}` : `${nameOf(action)}: ${word(layout[action])}`}
                className={`keybind-btn ${isWaiting ? "active" : ""}`}
              >
                {isWaiting ? "Press a button" : <PadPrint picture={layout[action]} set={pictures} />}
              </button>
            </div>
          );
        })}
      </div>
      <p className="field-hint pad-said" role="status">
        {said || (waiting
          ? `Press the button for ${nameOf(waiting)}. ${byPad ? "Wait a moment to leave it as it is." : "Esc or a click gives up."}`
          : `${word(PAUSE_BUTTON)} always pauses. Two buttons trade places when you pick one that is taken.`)}
      </p>
    </>
  );
}
