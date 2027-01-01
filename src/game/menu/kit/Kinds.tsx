import { stepOnArrow } from "../step-on-arrow";

/** The tabs inside a page, in its upper left corner. One Tab stop, arrows to move. */
export function Kinds<T extends string>({ name, kinds, current, onPick, controls }: {
  name: string;
  kinds: readonly { id: T; name: string }[];
  current: T;
  onPick: (id: T) => void;
  /** The id of what they change. */
  controls: string;
}) {
  return (
    <div
      className="gt-kinds"
      role="tablist"
      aria-label={name}
      onKeyDown={(event) => stepOnArrow(event, kinds, current, ({ id }) => onPick(id))}
    >
      {kinds.map((kind) => (
        <button
          key={kind.id}
          type="button"
          role="tab"
          aria-selected={kind.id === current}
          aria-controls={controls}
          tabIndex={kind.id === current ? 0 : -1}
          data-option={kind.id}
          className="gt-kind"
          onClick={() => onPick(kind.id)}
        >
          {kind.name}
        </button>
      ))}
    </div>
  );
}
