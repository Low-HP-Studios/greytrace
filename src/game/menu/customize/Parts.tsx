import { type ReactNode, useId } from "react";
import { PadPicturePrint } from "../../hud/PadPrint";
import { useDevice } from "../../input/hands";
import type { Room } from "../inspector/live-view";
import { SectionLabel } from "../kit/Pieces";
import { stepOnArrow } from "../step-on-arrow";

/*
 * The pattern of all three parts of Customize: what can be changed on the left, one thing large in the middle with its looks
 * as tiles under it, the small choices on the right, and at the foot what he wears, what he looks at, and Equip.
 */

export function CustomizeLayout({ kind, list, stage, tiles, side, foot }: {
  kind: string;
  list: ReactNode;
  stage: ReactNode;
  tiles: ReactNode;
  side: ReactNode;
  foot: ReactNode;
}) {
  return (
    <div className={`gt-cz is-${kind}`}>
      <div className="gt-cz-list">{list}</div>
      {stage}
      <div className="gt-cz-tiles">{tiles}</div>
      <div className="gt-cz-side">{side}</div>
      {foot}
    </div>
  );
}

/** A phone with all the bars of its browser: there the model stands between the three parts and its name. The same height is in phone.css. */
const TINY_GLASS = 300;
/** A small phone; in phone.css, too. */
export const NARROW_GLASS = 843;

export const getRoomHere = (isLowGlass: boolean, room: Room, low: Room, tiny: Room): Room =>
  !isLowGlass ? room : window.innerHeight > TINY_GLASS ? low : tiny;

/** What a row or tile of a group needs: one Tab stop for all, and the arrow keys. */
export type PickOf = { picked: boolean; tabIndex: number; onClick: () => void; "data-option": string };

/** Several to pick from, one of them lit, or none (`current` null). A pick is only a look. */
export function Group<T extends { id: string }>({ name, label = true, options, current, onPick, className, children }: {
  name: string;
  /** False: its name is only told to a reader. */
  label?: boolean;
  options: readonly T[];
  current: string | null;
  onPick: (option: T) => void;
  className: string;
  children: (option: T, pick: PickOf) => ReactNode;
}) {
  const id = useId();
  const stop = options.some((option) => option.id === current) ? current : options[0]?.id;
  return (
    <>
      {label ? <SectionLabel id={id}>{name}</SectionLabel> : null}
      <div
        role="radiogroup"
        {...(label ? { "aria-labelledby": id } : { "aria-label": name })}
        className={className}
        onKeyDown={(event) => stepOnArrow(event, options, current ?? "", onPick)}
      >
        {options.map((option) =>
          children(option, {
            picked: option.id === current,
            tabIndex: option.id === stop ? 0 : -1,
            onClick: () => onPick(option),
            "data-option": option.id,
          }))}
      </div>
    </>
  );
}

/** The name of what stands there, what it wears, and what there is to say about it. */
export const StageName = ({ name, look, lit, children }: { name: string; look?: string; lit?: boolean; children: ReactNode }) => (
  <header className="gt-cz-name" aria-live="polite">
    <h1 key={name} className="gt-display">
      {name}
      {look ? <span className={lit ? "is-lit" : undefined}>{look}</span> : null}
    </h1>
    <div>{children}</div>
  </header>
);

/** Something to try out. `first`: a controller has a button for it. `sounds`: it is heard itself, so it makes no click. */
export function Try({ children, first, sounds, on, onClick }: {
  children: ReactNode;
  first?: boolean;
  sounds?: boolean;
  /** One of several views. */
  on?: boolean;
  onClick: () => void;
}) {
  const byPad = useDevice() === "pad";
  return (
    <button
      type="button"
      className={`gt-plain${on ? " is-on" : ""}${first ? " is-first" : ""}`}
      aria-pressed={on}
      data-own-sound={sounds || undefined}
      onClick={onClick}
    >
      {first && byPad ? <PadPicturePrint picture="north" /> : null}
      {children}
    </button>
  );
}
