import type { ReactNode } from "react";
import type { SightId } from "../../weapons/sight-choice";

/** What one sees through each sight, in a circle or a window of 24 units. */
const PICTURES: Record<SightId, ReactNode> = {
  irons: (
    <>
      <path className="is-dark" d="M2.5 6v14.5h19V6h-4.2v8H6.7V6z" />
      <path d="M10.4 7.5h3.2V14h-3.2z" />
    </>
  ),
  dot: (
    <>
      <rect className="is-frame" x="3" y="4" width="18" height="16" rx="4" />
      <circle cx="12" cy="12" r="2" />
    </>
  ),
  holo: (
    <>
      <rect className="is-frame" x="3" y="4" width="18" height="16" rx="1.5" />
      <circle className="is-line" cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.3" />
    </>
  ),
  "2x": (
    <>
      <circle className="is-frame" cx="12" cy="12" r="10" />
      <path className="is-line" d="M8.4 15.4 12 12l3.6 3.4" />
    </>
  ),
  "3x": (
    <>
      <circle className="is-frame" cx="12" cy="12" r="10" />
      <path className="is-line" d="M5.5 12h4M14.5 12h4M12 14.5v4" />
      <circle cx="12" cy="12" r="1.3" />
    </>
  ),
  "8x": (
    <>
      <circle className="is-frame" cx="12" cy="12" r="10" />
      <path className="is-line" d="M3 12h6.5M14.5 12H21M12 14.5V21" />
      <circle cx="12" cy="12" r="1.3" />
    </>
  ),
};

/** The view through a sight as a small drawing. */
export const SightIcon = ({ sight }: { sight: SightId }) => (
  <svg className="gt-sight-icon" viewBox="0 0 24 24" aria-hidden="true">{PICTURES[sight]}</svg>
);
