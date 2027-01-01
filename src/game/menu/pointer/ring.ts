/** Where the ring goes: round the pointer, or round what can be clicked. Middle and size, pixels. */
export type Box = { x: number; y: number; w: number; h: number };

/** The numbers of the ring: its size on its own, its room round a button, and how fast it follows (1/s). */
export const RING = { free: 46, room: 14, follows: 15, locks: 22, calms: 14, squeeze: 16, mostStretch: 26 };

/** Half a pixel in all: nobody sees what is left. */
const AT_REST = 0.5;

/**
 * The ring behind the pointer. It trails, gets longer the further it is behind, closes round what can be clicked and
 * gives way for a moment when he presses. The same at every frame rate.
 */
export class RingMotion {
  /** As drawn. */
  readonly box: Box = { x: 0, y: 0, w: RING.free, h: RING.free };
  private readonly at: Box = { x: 0, y: 0, w: RING.free, h: RING.free };
  private squeeze = 0;
  private isNew = true;

  /** It starts where the pointer is, not where it was left. */
  reset() {
    this.isNew = true;
    this.squeeze = 0;
  }

  press() {
    this.squeeze = 1;
  }

  /** True while there is more to come. */
  step(seconds: number, target: Box, locked: boolean): boolean {
    const { at, box } = this;
    if (this.isNew) Object.assign(at, target);
    this.isNew = false;
    const share = 1 - Math.exp(-seconds * (locked ? RING.locks : RING.follows));
    at.x += (target.x - at.x) * share;
    at.y += (target.y - at.y) * share;
    at.w += (target.w - at.w) * share;
    at.h += (target.h - at.h) * share;
    this.squeeze *= Math.exp(-seconds * RING.calms);
    const behind = Math.hypot(target.x - at.x, target.y - at.y);
    const larger = (locked ? 0 : Math.min(RING.mostStretch, behind * 0.35)) - this.squeeze * RING.squeeze;
    const moves = behind + Math.abs(target.w - at.w) + Math.abs(target.h - at.h) + this.squeeze * RING.squeeze > AT_REST;
    if (!moves) {
      Object.assign(at, target);
      this.squeeze = 0;
    }
    box.x = at.x;
    box.y = at.y;
    box.w = at.w + (moves ? larger : 0);
    box.h = at.h + (moves ? larger : 0);
    return moves;
  }
}
