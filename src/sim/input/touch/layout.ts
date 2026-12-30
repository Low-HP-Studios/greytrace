/** Where the buttons lie on the glass and which one a finger hits. Pure sums. */

/** The middle in millimetres from the nearest edges of the safe area, and the size across. */
export type Spot = Readonly<{ fromX: "left" | "right"; x: number; fromY: "top" | "bottom"; y: number; size: number }>;

/** Points of the page; y goes down. */
export type GlassArea = Readonly<{ left: number; top: number; right: number; bottom: number }>;

/** As it is drawn, in points: its middle, and half its width and height. Buttons are round, the plates of the guns are not. */
export type Placed<P> = Readonly<{ place: P; x: number; y: number; halfW: number; halfH: number; round: boolean }>;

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
    round: true,
  };
}

/** The other way round: what to keep of a button that lies at x, y, in points. Millimetres of the nearest edges, whole tenths. */
export function spotAt(x: number, y: number, area: GlassArea, perMm: number, mirror: boolean): Omit<Spot, "size"> {
  const mm = (points: number) => Math.round((points / perMm) * 10) / 10;
  const isLeft = x - area.left < area.right - x;
  const isTop = y - area.top < area.bottom - y;
  return {
    fromX: isLeft !== mirror ? "left" : "right",
    x: mm(isLeft ? x - area.left : area.right - x),
    fromY: isTop ? "top" : "bottom",
    y: mm(isTop ? y - area.top : area.bottom - y),
  };
}

/** Points looked at along each side of a button. */
const LOOKS = 16;

/** How much of the smaller one of two buttons lies under the other, 0 to 1. */
export function coveredShare<P>(a: Placed<P>, b: Placed<P>): number {
  if (Math.abs(a.x - b.x) >= a.halfW + b.halfW || Math.abs(a.y - b.y) >= a.halfH + b.halfH) return 0;
  const [small, large] = a.halfW * a.halfH <= b.halfW * b.halfH ? [a, b] : [b, a];
  let all = 0;
  let covered = 0;
  for (let i = 0; i < LOOKS; i += 1) {
    for (let j = 0; j < LOOKS; j += 1) {
      const x = small.x + ((2 * i + 1) / LOOKS - 1) * small.halfW;
      const y = small.y + ((2 * j + 1) / LOOKS - 1) * small.halfH;
      if (farFrom(small, x, y, 0) === null) continue;
      all += 1;
      if (farFrom(large, x, y, 0) !== null) covered += 1;
    }
  }
  return covered / all;
}

/** Round the ring in degrees, 0 is up, on to the right: up as long as nothing is there, then the side away from the hand. */
const WAYS = [0, 90, 45, 135, -45, -90, -135, 180];

export type SignPlace = { way: number; x: number; y: number };

/**
 * Where a small sign stands beside the ring of the stick without lying on a button: `out` is the point of the glass
 * written to. It stays on its side as long as that is free. False when no side is; it then stands in the ring's foot.
 */
export function placeSign<P>(
  out: SignPlace,
  ring: Readonly<{ x: number; y: number; half: number }>,
  sign: Readonly<{ half: number; gap: number }>,
  placed: readonly Placed<P>[],
  isThere: (place: P) => boolean,
  area: GlassArea,
  mirror: boolean,
): boolean {
  const { half, gap } = sign;
  const tries = (way: number, off: number) => {
    const angle = ((mirror ? -way : way) * Math.PI) / 180;
    const [right, up] = [Math.sin(angle), Math.cos(angle)];
    const far = ring.half + off + half * (Math.abs(right) + Math.abs(up));
    // Off the edge it moves in, as long as it does not come over the ring.
    const x = clamp(ring.x + right * far, area.left + half, area.right - half);
    const y = clamp(ring.y - up * far, area.top + half, area.bottom - half);
    if (Math.max(Math.abs(x - ring.x), Math.abs(y - ring.y)) < ring.half + half && Math.hypot(x - ring.x, y - ring.y) < far - 1) return false;
    for (const button of placed) {
      if (!isThere(button.place)) continue;
      if (Math.abs(x - button.x) < half + button.halfW + 1 && Math.abs(y - button.y) < half + button.halfH + 1) return false;
    }
    out.way = way;
    out.x = x;
    out.y = y;
    return true;
  };
  if (tries(out.way, gap)) return true;
  // Between buttons there may be room only further out.
  for (let off = gap; off <= gap * 5; off += gap) {
    for (const way of WAYS) if (tries(way, off)) return true;
  }
  out.way = 0;
  out.x = ring.x;
  out.y = ring.y + ring.half - half;
  return false;
}

/** How far a point is from the edge of a button; below 0 inside of it. Null: too far for a finger to mean it. */
function farFrom<P>({ x, y, halfW, halfH, round }: Placed<P>, atX: number, atY: number, least: number): number | null {
  const grows = (half: number) => Math.max(0, least / 2 - half);
  if (round) {
    const out = Math.hypot(atX - x, atY - y) - halfW;
    return out > grows(halfW) ? null : out;
  }
  const outX = Math.abs(atX - x) - halfW;
  const outY = Math.abs(atY - y) - halfH;
  return outX > grows(halfW) || outY > grows(halfH) ? null : Math.max(outX, outY);
}

/** Whether a smaller button has its middle on a larger one. */
const liesOn = <P>(small: Placed<P>, large: Placed<P>) =>
  small.halfW < large.halfW && (farFrom(large, small.x, small.y, 0) ?? 1) < 0;

/**
 * The button under a finger, or null. A round one counts as the circle that is drawn, a small one for `least`
 * points across; where two of these fields overlap, the one drawn nearer wins. A small one that somebody put
 * onto a larger one has all of its own circle, or it could never be hit.
 */
export function placeAt<P>(placed: readonly Placed<P>[], x: number, y: number, least: number, isOpen: (place: P) => boolean): Placed<P> | null {
  let found: Placed<P> | null = null;
  let nearest = Number.POSITIVE_INFINITY;
  for (const button of placed) {
    const out = farFrom(button, x, y, least);
    if (out === null || !isOpen(button.place)) continue;
    const lies = found !== null && out < 0 && nearest < 0;
    if (lies && liesOn(found!, button)) continue;
    if (out >= nearest && !(lies && liesOn(button, found!))) continue;
    nearest = out;
    found = button;
  }
  return found;
}
