import { type CSSProperties, useRef, useState } from "react";
import type { Tuner } from "./tuner-store";
import { countDecimals, type TunedValue } from "./values";

type ValueRowProps = {
  value: TunedValue;
  /** The changed number, or undefined while it is `own`. */
  changed: number | undefined;
  /** What it is by itself: today's number, unless it moves along with another. */
  own: number;
  tuner: Tuner;
};

export function ValueRow({ value, changed, own, tuner }: ValueRowProps) {
  const { key, name, hint, unit, min, max, step, options } = value;
  const decimals = countDecimals(step);
  const today = tuner.book.todayOf(key);
  const now = changed ?? own;
  const [draft, setDraft] = useState<string | null>(null);
  const dropDraft = useRef(false);
  const share = (number: number) => Math.min(1, Math.max(0, (number - min) / (max - min)));

  const keepDraft = () => {
    // A comma is a decimal point on many keyboards. An empty field changes nothing.
    const typed = draft?.trim().replace(",", ".");
    if (typed && !dropDraft.current) tuner.setValue(key, Number(typed));
    dropDraft.current = false;
    setDraft(null);
  };

  return (
    <div className={`gt-tune-row${changed === undefined ? "" : " is-changed"}`} data-tuning-key={key}>
      <div className="gt-tune-row-head">
        <label className="gt-tune-name" htmlFor={options ? undefined : `gt-tune-${key}`}>{name}</label>
        <span className="gt-tune-today">today {options ? options[today] : today.toFixed(decimals)}</span>
        <button
          type="button"
          className="gt-tune-small"
          disabled={changed === undefined}
          aria-label={`Reset ${name}`}
          onClick={() => tuner.reset([key])}
        >
          Reset
        </button>
      </div>
      <p className="gt-tune-hint">
        {hint}
        {value.live ? <span className="gt-tune-live"> Now: {value.live()}.</span> : null}
      </p>
      {options
        ? (
          <div className="gt-tune-options" role="radiogroup" aria-label={name}>
            {options.map((option, index) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={index === now}
                className={`gt-tune-small${index === now ? " is-chosen" : ""}`}
                onClick={() => tuner.setValue(key, index)}
              >
                {option}
              </button>
            ))}
          </div>
        )
        : null}
      <div className="gt-tune-control" hidden={options !== undefined}>
        <span
          className="gt-tune-slider"
          style={{ "--at": share(now), "--today": share(Number(today.toFixed(decimals))) } as CSSProperties}
        >
          <input
            id={`gt-tune-${key}`}
            type="range"
            min={min}
            max={max}
            step={step}
            value={now}
            onChange={(event) => tuner.setValue(key, Number(event.currentTarget.value))}
          />
        </span>
        <span className="gt-tune-number">
          <input
            type="text"
            inputMode="decimal"
            aria-label={`${name}, number`}
            title={`${min} to ${max}`}
            value={draft ?? now.toFixed(decimals)}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onFocus={(event) => event.currentTarget.select()}
            onBlur={keepDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                // Leaving the field keeps the draft, so tell it not to.
                dropDraft.current = true;
                event.currentTarget.blur();
              }
            }}
          />
          <span className="gt-tune-unit">{unit}</span>
        </span>
      </div>
    </div>
  );
}
