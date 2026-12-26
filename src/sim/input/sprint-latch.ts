export type SprintNumbers = Readonly<{
  /** Degrees from straight ahead: it starts within the first, ends past the second. */
  sprintIn: number;
  sprintOut: number;
  /** It ends below this push. */
  sprintPush: number;
  /** So long it may be off its way before it ends. */
  sprintLostMs: number;
  /** "Sprint at full push": it starts by itself from here. */
  sprintFullPush: number;
}>;

/** Degrees between the stick and straight ahead. */
const fromAhead = (x: number, y: number) => (Math.atan2(Math.abs(x), y) * 180) / Math.PI;

/**
 * The sprint of a stick. A thumb cannot hold the stick pressed and steer with
 * it, so one press switches the sprint on and the way of the stick ends it.
 */
export class SprintLatch {
  on = false;
  private lostSince: number | null = null;

  constructor(private readonly numbers: SprintNumbers) {}

  /** The stick was pressed. */
  press(x: number, y: number, push: number) {
    this.on = !this.on && push > 0 && fromAhead(x, y) <= this.numbers.sprintOut;
    this.lostSince = null;
  }

  /** `byPush`: the player has "At full push". Returns whether he sprints. */
  step(x: number, y: number, push: number, aiming: boolean, byPush: boolean, nowMs: number): boolean {
    const angle = push > 0 ? fromAhead(x, y) : 180;
    if (aiming) {
      this.stop();
      return false;
    }
    if (!this.on && byPush && push >= this.numbers.sprintFullPush && angle <= this.numbers.sprintIn) {
      this.on = true;
      this.lostSince = null;
    }
    if (!this.on) return false;
    if (push >= this.numbers.sprintPush && angle <= this.numbers.sprintOut) this.lostSince = null;
    else if (this.lostSince === null) this.lostSince = nowMs;
    else if (nowMs - this.lostSince >= this.numbers.sprintLostMs) this.stop();
    return this.on;
  }

  stop() {
    this.on = false;
    this.lostSince = null;
  }
}

/**
 * The way given to the movement while he sprints. It runs up to about 51
 * degrees from ahead, so a stick between the two limits is taken as at the
 * first one, or the sprint would come and go there.
 */
export function holdInSprint(way: { x: number; y: number }, numbers: SprintNumbers) {
  const angle = fromAhead(way.x, way.y);
  if (angle <= numbers.sprintIn || angle > numbers.sprintOut) return;
  const turn = (numbers.sprintIn * Math.PI) / 180;
  way.x = Math.sign(way.x) * Math.sin(turn);
  way.y = Math.cos(turn);
}
