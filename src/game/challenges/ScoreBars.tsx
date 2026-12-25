import "./score-bars.css";

const PLACES = 10;

/** The last ten scores, the newest on the right. `now` marks it: it was just made. */
export function ScoreBars({ scores, best, now = false }: {
  scores: readonly number[];
  best: number;
  now?: boolean;
}) {
  const shown = scores.slice(-PLACES);
  const top = Math.max(1, ...shown);
  const empty = PLACES - shown.length;
  return (
    <div
      className="gt-bars"
      role="img"
      aria-label={shown.length > 0 ? `Last scores: ${shown.join(", ")}` : "No scores yet"}
    >
      {Array.from({ length: PLACES }, (_, place) => {
        if (place < empty) return <i key={place} className="is-none" />;
        const score = shown[place - empty];
        const look = now && place === PLACES - 1 ? "is-now" : score === best ? "is-best" : undefined;
        return <i key={place} className={look} style={{ height: `${(100 * score) / top}%` }} />;
      })}
    </div>
  );
}
