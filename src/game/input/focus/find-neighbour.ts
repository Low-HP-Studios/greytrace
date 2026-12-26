export type Direction = "up" | "down" | "left" | "right";
type Step = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];

const STEPS: Record<Direction, Step> = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };

/** The names of the arrow keys, which the gun rack goes by. */
export const ARROW_OF: Record<Direction, string> = {
  left: "ArrowLeft",
  right: "ArrowRight",
  up: "ArrowUp",
  down: "ArrowDown",
};
const ARROWS = Object.fromEntries((Object.keys(STEPS) as Direction[]).map((name) => [ARROW_OF[name], STEPS[name]]));

export const isArrow = (code: string) => code in ARROWS;

/** The control nearest to `from` in the direction of an arrow key, by their middles: for the wall of the gun rack. */
export function findNeighbour<T extends HTMLElement>(
  controls: Iterable<T>,
  from: HTMLElement,
  arrow: string,
): T | null {
  const [x, y] = ARROWS[arrow];
  const a = from.getBoundingClientRect();
  let best: T | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const control of controls) {
    if (control === from) continue;
    const b = control.getBoundingClientRect();
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const along = dx * x + dy * y;
    if (along <= 1) continue;
    // Prefer controls straight ahead over ones off to the side.
    const score = along + Math.abs(dx * y + dy * x) * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = control;
    }
  }
  return best;
}

type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom">;

/** Boxes that overlap by this little still lie one after the other (pixels). */
const OVERLAP = 3;
/** Off to the side counts more than along the way, and the middles only decide between equals. */
const ASIDE = 2.5;
const MIDDLE = 0.05;
/** What lies in the same row or column comes before everything else, however far away. */
const OTHER_ROW = 10_000;

/** How far `to` lies from `from` in this direction, by their edges; null: it does not lie there. */
export function wayTo(from: Box, to: Box, direction: Direction): number | null {
  const [x, y] = STEPS[direction];
  const along = x !== 0
    ? (x > 0 ? to.left - from.right : from.left - to.right)
    : (y > 0 ? to.top - from.bottom : from.top - to.bottom);
  if (along < -OVERLAP) return null;
  const [low, high, toLow, toHigh] = x !== 0
    ? [from.top, from.bottom, to.top, to.bottom]
    : [from.left, from.right, to.left, to.right];
  const aside = Math.max(0, toLow - high, low - toHigh);
  const middle = Math.abs(low + high - toLow - toHigh) / 2;
  return Math.max(0, along) + aside * ASIDE + middle * MIDDLE + (aside > 0 ? OTHER_ROW : 0);
}

/** Among the controls of one line: so little that no line is ever passed over for it. */
const IN_LINE = 0.001;
const NO_ROWS = { row: null, rowOf: () => null };

const asWideAs = (box: Box, row: Box | null): Box =>
  row ? { left: Math.min(box.left, row.left), right: Math.max(box.right, row.right), top: box.top, bottom: box.bottom } : box;

/**
 * The next control on a page with controls of all sizes: a wide slider and the small switch under it are
 * neighbours, though their middles are far apart. `isNear`: the control lies in the same scrolled part. Up and
 * down go through that first; the rest of the page comes after its last one. `rowOf`: the line of the page a
 * control belongs to. Up and down go from line to line, or a button at the far end of one would be passed over.
 */
export function findNext<T extends HTMLElement>(
  controls: readonly T[],
  from: Box,
  direction: Direction,
  isNear: (control: T) => boolean = () => false,
  { row, rowOf }: { row: Box | null; rowOf: (control: T) => Box | null } = NO_ROWS,
): T | null {
  let best: T | null = null;
  let bestWay = Number.POSITIVE_INFINITY;
  let bestNear = false;
  const upDown = direction === "up" || direction === "down";
  const fromLine = upDown ? asWideAs(from, row) : from;
  for (const control of controls) {
    const box = control.getBoundingClientRect();
    const toRow = upDown ? rowOf(control) : null;
    const line = wayTo(fromLine, asWideAs(box, toRow), direction);
    if (line === null) continue;
    // On the line itself the one right above or below.
    const way = line + (toRow || row ? Math.abs(from.left + from.right - box.left - box.right) * IN_LINE : 0);
    const near = upDown && isNear(control);
    if (near === bestNear ? way < bestWay : near) {
      best = control;
      bestWay = way;
      bestNear = near;
    }
  }
  return best;
}
