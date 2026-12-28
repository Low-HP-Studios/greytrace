/** One finger on the glass. Places in points, times in ms as its own events have them. */
export type Finger<Job> = {
  id: number;
  /** What it does from the landing to the lift, wherever it goes; null: nothing any more. */
  job: Job | null;
  fromX: number;
  fromY: number;
  x: number;
  y: number;
  atMs: number;
  /** It has gone far enough to turn the view (look.ts). */
  steers: boolean;
};

/**
 * Which finger does what. The browser's list of the fingers that really touch
 * is the truth: an end that never came shows there at the next event.
 */
export class Fingers<Job> {
  readonly list: Finger<Job>[] = [];

  constructor(private readonly most: number) {}

  find(id: number): Finger<Job> | null {
    for (const finger of this.list) if (finger.id === id) return finger;
    return null;
  }

  /** Null: there are too many already, and this one counts for nothing until it is lifted. */
  down(id: number, x: number, y: number, atMs: number): Finger<Job> | null {
    if (this.list.length >= this.most) return null;
    const finger: Finger<Job> = { id, job: null, fromX: x, fromY: y, x, y, atMs, steers: false };
    this.list.push(finger);
    return finger;
  }

  up(id: number): Finger<Job> | null {
    const at = this.list.findIndex((finger) => finger.id === id);
    return at < 0 ? null : this.list.splice(at, 1)[0];
  }

  has(job: Job): boolean {
    for (const finger of this.list) if (finger.job === job) return true;
    return false;
  }

  /** What is still down does nothing more until it was lifted. */
  dropAll() {
    for (const finger of this.list) finger.job = null;
  }
}
