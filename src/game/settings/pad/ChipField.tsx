/** One line of a settings page: a few words to pick from. */
export function ChipField<T extends string | number>({ label, hint, value, options, onPick }: {
  label: string;
  hint: string;
  /** Null: none of them. */
  value: T | null;
  options: readonly { value: T; label: string }[];
  onPick: (value: T) => void;
}) {
  return (
    <div className="field-row" role="group" aria-label={label}>
      <div>
        <div className="field-label">{label}</div>
        <div className="field-hint">{hint}</div>
      </div>
      <div className="segmented-row compact">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={option.value === value}
            className={`chip-btn ${option.value === value ? "active" : ""}`}
            onClick={() => onPick(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
