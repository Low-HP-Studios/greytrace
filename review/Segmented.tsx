export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="toolbar-group" role="group" aria-label={label}>
      <span className="toolbar-label">{label}</span>
      <div className="toolbar-buttons segmented">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={option.value === value ? "is-on" : ""}
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
