import { useId, useState } from "react";
import { useDevice } from "../input/hands";

/**
 * A small card on the menu offering fullscreen. Not modal: the menu works
 * around it. "Not now" closes it until the next visit; with "Don't ask
 * again" ticked, closing it is remembered (see fullscreen.ts).
 */
export function FullscreenPrompt({
  playOpensFullscreen,
  onEnter,
  onDismiss,
}: {
  playOpensFullscreen: boolean;
  onEnter: () => void;
  onDismiss: (forever: boolean) => void;
}) {
  const [neverAgain, setNeverAgain] = useState(false);
  const hasKeys = useDevice() === "mouse";
  const titleId = useId();
  const checkboxId = useId();

  return (
    <aside className="gt-fs-prompt" role="dialog" aria-labelledby={titleId}>
      <p id={titleId} className="gt-fs-prompt-title">Go fullscreen now?</p>
      <p className="gt-fs-prompt-copy">
        {playOpensFullscreen
          ? "Play opens it anyway; you can turn that off in Settings, Graphics."
          : hasKeys
          ? "In fullscreen, a tap on Esc pauses and resumes the game."
          : "The game then fills the whole screen."}
        {" "}Leave it with the button in the top bar{hasKeys ? ", or hold Esc." : "."}
      </p>
      <div className="gt-fs-prompt-actions">
        <button
          type="button"
          className="gt-btn gt-btn--accent"
          onClick={() => {
            if (neverAgain) onDismiss(true);
            onEnter();
          }}
        >
          Go fullscreen
        </button>
        <button
          type="button"
          className="gt-btn gt-btn--quiet"
          onClick={() => onDismiss(neverAgain)}
        >
          Not now
        </button>
      </div>
      <label className="gt-fs-prompt-never" htmlFor={checkboxId}>
        <input
          id={checkboxId}
          type="checkbox"
          checked={neverAgain}
          onChange={(event) => setNeverAgain(event.target.checked)}
        />
        <span>Don&apos;t ask again</span>
      </label>
    </aside>
  );
}
