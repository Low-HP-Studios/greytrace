/** Where the buttons lie on the glass and which one a finger hits. Pure sums. */

/** The middle in millimetres from the nearest edges of the safe area, and the size across. */
export type Spot = Readonly<{ fromX: "left" | "right"; x: number; fromY: "top" | "bottom"; y: number; size: number }>;

/** Points of the page; y goes down. */
export type GlassArea = Readonly<{ left: number; top: number; right: number; bottom: number }>;

/** A button as it is drawn, in points: its middle, and half its width and height. */
export type Placed<P> = Readonly<{ place: P; x: number; y: number; halfW: number; halfH: number }>;

const clamp = (value: number, least: number, most: number) => Math.max(least, Math.min(most, value));

/** `perMm`: points for a millimetre of the layout. `mirror`: for the left-handed, left and right change places. */
export function placeSpot<P>(place: P, spot: Spot, area: GlassArea, perMm: number, mirror: boolean): Placed<P> {
  const half = (spot.size * perMm) / 2;
  const isLeft = (spot.fromX === "left") !== mirror;
  const x = isLeft ? area.left + spot.x * perMm : area.right - spot.x * perMm;
  const y = spot.fromY === "top" ? area.top + spot.y * perMm : area.bottom - spot.y * perMm;
  return {
    place,
    // On a glass too small for the layout a button stops at the edge.
    x: clamp(x, area.left + half, area.right - half),
    y: clamp(y, area.top + half, area.bottom - half),
    halfW: half,
    halfH: half,
  };
}

/**
 * The button under a finger, or null. A small one counts for `least` points
 * across; where two of these fields overlap, the one drawn nearer wins.
 */
export function placeAt<P>(placed: readonly Placed<P>[], x: number, y: number, least: number, isOpen: (place: P) => boolean): Placed<P> | null {
  let found: Placed<P> | null = null;
  let nearest = Number.POSITIVE_INFINITY;
  for (const button of placed) {
    const outX = Math.abs(x - button.x) - button.halfW;
    const outY = Math.abs(y - button.y) - button.halfH;
    if (outX > Math.max(0, least / 2 - button.halfW) || outY > Math.max(0, least / 2 - button.halfH)) continue;
    const out = Math.max(outX, outY);
    if (out >= nearest || !isOpen(button.place)) continue;
    nearest = out;
    found = button;
  }
  return found;
}
