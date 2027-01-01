import { ClosedPlay } from "../../phone/closed-play";
import { useIsPlayClosed } from "../../phone/play-closed";
import { BigButton } from "../kit/Buttons";
import { isModePlayable, type MenuMode } from "../menu-modes";
import { tileOf } from "../menu-pictures";
import { stepOnArrow } from "../step-on-arrow";
import { ShootDrone } from "./ShootDrone";

/** Where one goes: the place as a picture behind the whole page, its name, Play, and the other places under it. */
export function PlayPage({ modes, mode, onSelectMode, onEnter }: {
  modes: readonly MenuMode[];
  mode: MenuMode;
  onSelectMode: (mode: MenuMode) => void;
  onEnter: () => void;
}) {
  const isClosed = useIsPlayClosed();
  const playable = modes.filter(isModePlayable);
  return (
    <section className="gt-playpage" aria-labelledby="gt-play-title">
      <div className="gt-hero">
        <h1 id="gt-play-title" className="gt-display">{mode.name}</h1>
        <p>{mode.summary}</p>
        {isClosed ? <ClosedPlay /> : (
          <BigButton size="go" label="Play" onClick={onEnter} disabled={!isModePlayable(mode)}>
            <span className="gt-play-detail gt-visually-hidden">Enter {mode.isPlace ? mode.name : mode.name.toLowerCase()}</span>
          </BigButton>
        )}
      </div>
      <ShootDrone />

      <div
        className="gt-mode-select"
        role="radiogroup"
        aria-label="Mode"
        onKeyDown={(event) => stepOnArrow(event, playable, mode.id, onSelectMode)}
      >
        {modes.map((entry) => {
          const canPlay = isModePlayable(entry);
          const selected = entry.id === mode.id;
          return (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-disabled={!canPlay}
              tabIndex={selected ? 0 : -1}
              data-option={entry.id}
              className="gt-mode-option"
              onClick={canPlay ? () => onSelectMode(entry) : undefined}
              onDoubleClick={canPlay && !isClosed
                ? () => {
                  onSelectMode(entry);
                  onEnter();
                }
                : undefined}
            >
              {entry.mapId ? <i style={{ backgroundImage: `url("${tileOf(entry.mapId)}")` }} /> : null}
              <span>
                <b className="gt-mode-option-name">{entry.name}</b>
                <small>{canPlay ? entry.short : "In development"}</small>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
