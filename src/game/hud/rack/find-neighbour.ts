type Direction = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];

const ARROWS: Record<string, Direction> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

export const isArrow = (code: string) => code in ARROWS;

/** The control nearest to `from` in the direction of an arrow key, by place on the screen. */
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
