import { getMovementMap, MOVEMENT_MAPS } from "../../../sim/maps/moves";
import type { Medal, MovementMapId } from "../../../sim/maps/moves/movement-map";
import { ClosedPlay } from "../../phone/closed-play";
import { useIsPlayClosed } from "../../phone/play-closed";
import { stepOnArrow } from "../step-on-arrow";
import "../challenges.css";
import "./movement.css";

const MEDALS: readonly { id: Medal; name: string }[] = [{ id: "bronze", name: "Bronze" }, { id: "silver", name: "Silver" }, { id: "gold", name: "Gold" }];

/** Whole seconds as 0:24. */
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
const capital = (word: string) => `${word[0].toUpperCase()}${word.slice(1)}`;

/** The movement maps against the clock. Looks like the Challenges page, whose styles it uses. */
export function MovementPage({ pick, onPick, onStart, onBack }: {
  /** Kept outside: the page is gone in play, and the map shown here is built meanwhile. */
  pick: MovementMapId;
  onPick: (map: MovementMapId) => void;
  onStart: (map: MovementMapId) => void;
  onBack: () => void;
}) {
  const map = getMovementMap(pick);
  const isClosed = useIsPlayClosed();
  return (
    <section className="gt-ch gt-mv" aria-labelledby="gt-mv-title">
      <div className="gt-ch-main">
        <div className="gt-ch-head">
          <h1 id="gt-mv-title" className="gt-display">Movement</h1>
          <button type="button" className="gt-btn gt-btn--quiet" onClick={onBack}>Back</button>
        </div>
        <p>Get to the end. Fall, and you are back at the last checkpoint at once.</p>
        <div
          className="gt-ch-list"
          role="radiogroup"
          aria-label="Map"
          onKeyDown={(event) => stepOnArrow(event, MOVEMENT_MAPS, pick, ({ id }) => onPick(id))}
        >
          {MOVEMENT_MAPS.map(({ id, name, idea, level, size }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === pick}
              tabIndex={id === pick ? 0 : -1}
              data-option={id}
              className={`gt-ch-row${id === pick ? " is-picked" : ""}`}
              onClick={() => onPick(id)}
              onDoubleClick={isClosed ? undefined : () => onStart(id)}
            >
              <span className="gt-display gt-ch-row-name">{name}</span>
              <span className="gt-ch-row-what">{idea}</span>
              <span className="gt-ch-row-best gt-mv-kind">
                <span>{capital(level)}</span>
                <span>{capital(size)}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="gt-ch-panel">
        <p className="gt-ch-meta">{capital(map.level)}, {map.size}. {map.gates.length - 2} checkpoints</p>
        <h2 className="gt-display">{map.name}</h2>
        <ul className="gt-ch-how">
          <li>The clock starts when you leave the start.</li>
          <li>After a fall it runs on.</li>
          <li>Yellow is for your hands and feet.</li>
        </ul>
        <dl className="gt-mv-medals" aria-label="Times for a medal">
          {MEDALS.map(({ id, name }) => (
            <div key={id} className={`is-${id}`}>
              <dt>{name}</dt>
              <dd className="gt-display">{clock(map.medalsS[id])}</dd>
            </div>
          ))}
        </dl>
        {isClosed ? <ClosedPlay /> : (
          <button type="button" className="gt-play gt-play--compact" onClick={() => onStart(pick)}>
            <span className="gt-play-label">Start</span>
            <span className="gt-play-detail">Empty hands, same speed for everybody</span>
          </button>
        )}
      </div>
    </section>
  );
}
