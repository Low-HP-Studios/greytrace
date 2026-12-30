import type { CSSProperties, ReactNode } from "react";
import { leaveStanding, lookByMouse, standOn } from "./pad-look";
import { stepOnArrow } from "./step-on-arrow";

/** `cardName`: a shorter name, where a tile is too narrow for the whole one. */
type Option = { id: string; name: string; cardName?: string };

type ChoiceProps<T extends Option> = {
  name: string;
  options: readonly T[];
  current: string;
  onPick: (option: T) => void;
  /** The one the mouse or the controller is on, null when it leaves: to show it without choosing it. */
  onLook?: (option: T | null) => void;
};

/** One Tab stop, arrows to move and pick. */
function getGroupProps<T extends Option>({ name, options, current, onPick, onLook }: ChoiceProps<T>) {
  return {
    role: "radiogroup",
    "aria-label": name,
    onPointerLeave: () => onLook?.(null),
    onBlur: leaveStanding,
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) =>
      stepOnArrow(event, options, current, (option) => {
        onLook?.(null);
        onPick(option);
      }),
  };
}

/** `current` is where Tab lands; it counts as picked unless `idle`. */
function getOptionProps<T extends Option>(option: T, { current, onPick, onLook }: ChoiceProps<T>, idle: boolean, disabled = false) {
  const lands = option.id === current;
  return {
    type: "button" as const,
    role: "radio",
    "aria-checked": lands && !idle,
    tabIndex: lands ? 0 : -1,
    disabled,
    "data-option": option.id,
    onClick: () => {
      onLook?.(null);
      onPick(option);
    },
    onPointerEnter: () => {
      lookByMouse();
      onLook?.(option);
    },
    // The arrow keys pick at once; a controller only looks until it presses.
    onFocus: () => standOn({ show: () => onLook?.(option), end: () => onLook?.(null) }),
  };
}

/** A few words to choose from, side by side. */
export function Choices<T extends Option>({ getIcon, ...choice }: ChoiceProps<T> & { getIcon?: (option: T) => ReactNode }) {
  return (
    <section>
      <h2>{choice.name}</h2>
      <div className="gt-choices" {...getGroupProps(choice)}>
        {choice.options.map((option) => (
          <button
            key={option.id}
            className={`gt-choice${option.id === choice.current ? " is-on" : ""}`}
            {...getOptionProps(option, choice, false)}
          >
            {getIcon?.(option)}
            {option.name}
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * Small pictures to choose from. `kind` gives their size and number in a row. Colors have no room for
 * names: the chosen one stands beside the heading. `idle`: none of them counts now; `disabled`: and picking
 * one would change nothing. `isWide`: a tile that takes the place of two.
 */
export function Tiles<T extends Option>({ kind, idle = false, disabled = false, note, isWide, getStyle, children, ...choice }: ChoiceProps<T> & {
  kind: "finish" | "outfit" | "cloth" | "color" | "hair" | "hair-color" | "melee";
  idle?: boolean;
  disabled?: boolean;
  /** A few words beside the heading. */
  note?: string | null;
  isWide?: (option: T) => boolean;
  getStyle: (option: T) => CSSProperties | undefined;
  children?: ReactNode;
}) {
  const named = kind !== "color" && kind !== "hair-color";
  const picked = choice.options.find(({ id }) => id === choice.current);
  return (
    <section>
      <h2>
        {choice.name}
        {named || idle || disabled ? null : <small>{picked?.name}</small>}
        {note ? <small>{note}</small> : null}
      </h2>
      <div className={`gt-tiles is-${kind}`} {...getGroupProps(choice)}>
        {choice.options.map((option) => (
          <button
            key={option.id}
            className={`gt-tile${isWide?.(option) ? " is-wide" : ""}${!idle && !disabled && option.id === choice.current ? " is-on" : ""}`}
            aria-label={option.name}
            title={named ? undefined : option.name}
            {...getOptionProps(option, choice, idle || disabled, disabled)}
          >
            <i style={getStyle(option)} aria-hidden="true" />
            {named ? <span>{option.cardName ?? option.name}</span> : null}
          </button>
        ))}
      </div>
      {children}
    </section>
  );
}
