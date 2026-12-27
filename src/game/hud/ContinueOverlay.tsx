import { useFocusLayer } from "../input/focus/use-focus-layer";
import { useDevice } from "../input/hands";
import { PadHints } from "./PadPrint";

/** The browser did not give the mouse, or took it back: one more click, or a button of the controller, which needs none. */
export function ContinueOverlay({ onContinue, onMenu }: { onContinue: () => void; onMenu: () => void }) {
  const device = useDevice();
  const byPad = device === "pad";
  useFocusLayer({
    id: "continue",
    level: 4,
    root: () => null,
    start: "",
    buttons: { south: onContinue, menu: onContinue, east: onMenu },
  }, true);
  const label = byPad ? "Paused" : device === "touch" ? "Tap to continue" : "Click or press Enter to continue";
  return (
    <div
      className="click-to-continue-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onContinue();
      }}
    >
      <p className="click-to-continue-label">{label}</p>
      {byPad
        ? <PadHints hints={[{ pictures: ["south"], text: "Continue" }, { pictures: ["east"], text: "Main menu" }]} />
        : (
          <button
            type="button"
            className="click-to-continue-menu"
            onClick={(event) => {
              // Not the click that takes the mouse.
              event.stopPropagation();
              onMenu();
            }}
          >
            Back to menu
          </button>
        )}
    </div>
  );
}
