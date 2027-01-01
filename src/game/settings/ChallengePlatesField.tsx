import { useSyncExternalStore } from "react";
import { getPlaygroundHud, setChallengePlates, subscribePlaygroundHud } from "../scene/playground/playground-store";

/** The same switch as the plate "Challenges" on the back wall of every hall. */
export function ChallengePlatesField() {
  const { challengePlates } = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundHud);
  return (
    <div className="field-row">
      <div>
        <div className="field-label">Start challenges by shooting</div>
        <div className="field-hint">
          On the back wall of each hall a plate starts a challenge when you shoot it. Off: it does nothing. The Challenges page always works.
        </div>
      </div>
      <div className="segmented-row compact">
        {[true, false].map((on) => (
          <button
            key={String(on)}
            type="button"
            className={`chip-btn ${challengePlates === on ? "active" : ""}`}
            onClick={() => setChallengePlates(on)}
          >
            {on ? "On" : "Off"}
          </button>
        ))}
      </div>
    </div>
  );
}
