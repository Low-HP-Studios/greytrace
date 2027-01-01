import type { CSSProperties } from "react";

const PLATES = {
  // A flag, and an arrow back to it.
  reload: { word: "Checkpoint", icon: <path d="M8 21V3M8 4h11l-3.4 4L19 12H8" /> },
  // Once round, back to the top.
  reset: { word: "Restart", icon: <path d="M18.6 8.6A8 8 0 1 0 20 13.4M19.4 3.4v5.6h-5.6" /> },
};

/** On the movement maps, where the plates of the guns are elsewhere: back to the last checkpoint, and from the start. */
export function RunPlate({ place, style }: { place: "reload" | "reset"; style: CSSProperties }) {
  const { word, icon } = PLATES[place];
  return (
    <span className="touch-plate is-run" data-place={place} style={style}>
      <svg viewBox="0 0 24 24">{icon}</svg>
      <b>{word}</b>
    </span>
  );
}
