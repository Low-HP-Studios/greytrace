import type { Medal } from "../../sim/maps/moves/movement-map";
import "./medal-icon.css";

const STRIPES: Record<Medal, number> = { bronze: 1, silver: 2, gold: 3 };

/** A medal: a six-sided plate with one, two or three stripes, so nobody has to tell the metals apart. Without one it is an empty place. */
export function MedalIcon({ medal }: { medal: Medal | null }) {
  const stripes = medal ? STRIPES[medal] : 0;
  return (
    <svg className={`gt-medal is-${medal ?? "none"}`} viewBox="0 0 24 26" aria-hidden="true">
      <path className="plate" d="M12 1 22.6 7v12L12 25 1.4 19V7z" />
      {medal ? <path className="light" d="M12 1 22.6 7 12 13 1.4 7z" /> : null}
      {Array.from({ length: stripes }, (_, i) => (
        <path key={i} className="stripe" d={`M7 ${13.4 + (i - (stripes - 1) / 2) * 4}h10`} />
      ))}
    </svg>
  );
}
