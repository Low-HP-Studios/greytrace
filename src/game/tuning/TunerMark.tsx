import { useSyncExternalStore } from "react";
import { useSession } from "../session";
import { countChanges, otherSlot, sameNumbers, type Tuner } from "./tuner-store";

/** On the HUD during play while tuned values are in use, and for a moment after each swap. */
export function TunerMark({ tuner }: { tuner: Tuner }) {
  const { open, active, slots, blind, swaps } = useSyncExternalStore(tuner.subscribe, tuner.get);
  const { phase } = useSession();
  if (open || phase !== "playing") return null;

  const changes = countChanges(slots[active]);
  const tuned = blind || changes > 0 || countChanges(slots[otherSlot(active)]) > 0;
  if (!tuned && swaps === 0) return null;
  const same = sameNumbers(slots.A.values, slots.B.values);
  let text = changes === 0 ? "As today" : `Tuned: ${changes} ${changes === 1 ? "value" : "values"}`;
  if (same) text = tuned ? `${text}, A and B are the same` : "A and B are the same";
  // In a blind test it must not tell which slot this is.
  const career = blind ? "Changed numbers do not count in Career" : changes > 0 ? "Not counted in Career" : null;

  return (
    // The key starts the short flash again with every swap.
    <div key={swaps} className={`gt-tune-mark${tuned ? "" : " is-passing"}${swaps > 0 ? " is-swapped" : ""}`} role="status">
      {blind
        ? <span>{same ? "Blind test: A and B are the same" : "Blind test"}</span>
        : (
          <>
            <b className={changes > 0 ? "is-tuned" : ""}>{active}</b>
            <span>{text}</span>
          </>
        )}
      {career ? <span className="gt-tune-mark-keys">{career}</span> : null}
      <span className="gt-tune-mark-keys"><kbd>Tab</kbd> swap <kbd>~</kbd> menu</span>
    </div>
  );
}
