import { useEffect, useState } from "react";
import type { PadSettings } from "../../input/pad/pad-settings";
import { padReader } from "../../input/poll";
import { LET_GO_MS, RestMeasure, WATCH_MS } from "./measure-rest";

const LOOSE = {
  left: "Your left stick moves a lot by itself.",
  right: "Your right stick moves a lot by itself.",
  both: "Both sticks move a lot by themselves.",
};

/** Finds the dead zones by looking at how the sticks rest. */
export function MeasureButton({ onMeasured }: {
  onMeasured: (zones: Pick<PadSettings, "deadLeft" | "deadRight">) => void;
}) {
  const [isRunning, setIsRunning] = useState(false);
  const [said, setSaid] = useState("Finds the right size by itself: it looks at your sticks while nobody touches them.");

  useEffect(() => {
    if (!isRunning) return;
    const measure = new RestMeasure();
    const end = (text: string) => {
      setIsRunning(false);
      setSaid(text);
    };
    let frame = 0;
    let startedAt = Number.NaN;
    const look = (nowMs: number) => {
      if (Number.isNaN(startedAt)) startedAt = nowMs;
      const state = padReader.pad?.state;
      if (!state) {
        end("The controller is gone. Nothing was changed.");
        return;
      }
      const passedMs = nowMs - startedAt;
      if (passedMs >= LET_GO_MS) measure.see(state);
      if (passedMs < LET_GO_MS + WATCH_MS) {
        frame = requestAnimationFrame(look);
        return;
      }
      const result = measure.result();
      if (result.state === "held") {
        end("A thumb was still on a stick. Let go of both and try again.");
        return;
      }
      const { deadLeft, deadRight, loose } = result;
      onMeasured({ deadLeft, deadRight });
      end(`Done: left ${Math.round(deadLeft * 100)}%, right ${Math.round(deadRight * 100)}%.${loose ? ` ${LOOSE[loose]}` : ""}`);
    };
    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one measuring per press, whatever is drawn meanwhile
  }, [isRunning]);

  return (
    <div className="field-row">
      <div>
        <div className="field-label">Measure</div>
        <div className="field-hint" role="status">{isRunning ? "Let go of both sticks." : said}</div>
      </div>
      {/* Never `disabled`: the controller stands on it, and would be sent to the top of the page. */}
      <button type="button" className="btn" aria-busy={isRunning} onClick={() => setIsRunning(true)}>
        {isRunning ? "Looking" : "Measure"}
      </button>
    </div>
  );
}
