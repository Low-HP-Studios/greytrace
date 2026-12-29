import type { GlassArea, Placed } from "../../../sim/input/touch/layout";

/** Where the panel of the editor stands: on as few buttons as it can, and never on the one in his hand. */

export type Corner = { x: number; y: number };
type Size = Readonly<{ width: number; height: number }>;

/** Points left free round the button in his hand. */
const ROUND_IT = 12;
const COLUMNS = 12;
const ROWS = 4;

function overlap({ x, y }: Corner, { width, height }: Size, button: Placed<unknown>, more = 0): number {
  const wide = Math.min(x + width, button.x + button.halfW + more) - Math.max(x, button.x - button.halfW - more);
  const high = Math.min(y + height, button.y + button.halfH + more) - Math.max(y, button.y - button.halfH - more);
  return wide > 0 && high > 0 ? wide * high : 0;
}

export const keepOnGlass = ({ x, y }: Corner, { width, height }: Size, { left, right, top, bottom }: GlassArea): Corner => ({
  x: Math.max(left, Math.min(right - width, x)),
  y: Math.max(top, Math.min(bottom - height, y)),
});

/** Is the button free of the panel? */
export const isClear = (at: Corner, size: Size, button: Placed<unknown>) => overlap(at, size, button, ROUND_IT) === 0;

/** `held`: the button to keep off. `from`: where the panel is; of two equal places the nearer one is taken. */
export function placePanel(
  size: Size, area: GlassArea, placed: readonly Placed<unknown>[], held: Placed<unknown> | null, from: Corner | null,
): Corner {
  const [wide, high] = [Math.max(0, area.right - area.left - size.width), Math.max(0, area.bottom - area.top - size.height)];
  const start: Corner = from ?? { x: area.left + wide / 2, y: area.top };
  let best = start;
  let least = Number.POSITIVE_INFINITY;
  const columns = Array.from({ length: COLUMNS + 1 }, (_, i) => area.left + (wide * i) / COLUMNS);
  const rows = Array.from({ length: ROWS + 1 }, (_, i) => area.top + (high * i) / ROWS);
  if (held) {
    // Just beside it, where the steps are too coarse.
    columns.push(held.x - held.halfW - ROUND_IT - size.width, held.x + held.halfW + ROUND_IT);
    rows.push(held.y - held.halfH - ROUND_IT - size.height, held.y + held.halfH + ROUND_IT);
  }
  for (const x of columns) {
    for (const y of rows) {
      const at = keepOnGlass({ x, y }, size, area);
      let cost = Math.hypot(at.x - start.x, at.y - start.y) * 0.5;
      for (const button of placed) cost += overlap(at, size, button);
      if (held) cost += overlap(at, size, held, ROUND_IT) * 100;
      if (cost >= least) continue;
      least = cost;
      best = at;
    }
  }
  return best;
}
