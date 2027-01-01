import type { MovementView } from "../../../sim/movement/movement-sim";
import type { EventList } from "../../../sim/movement/state";
import { MOVE } from "../../../sim/movement/tuning";

/** What the last moves came to, for the readout of the movement map. */
export type LabReadout = {
  /** Highest feet over the take-off, once landed; how far along the ground, and off how many walls. */
  jump: { metres: number; far: number; bounces: number } | null;
  /** `quality` 1 is perfect, `lateS` after the touch, `high`: with crouch. */
  bounce: { quality: number; lateS: number; high: boolean } | null;
  /** Along the ground, also over a drop in the middle. */
  slide: { metres: number; pushed: boolean } | null;
  /** How far round a fresh key turned him, and how long after he left the ground. */
  turn: { degrees: number; afterS: number } | null;
  /** The boost off a ledge: its speed and how good it was, or how much too early (over 0) or too late (under 0) the jump came. */
  ledge: { speed: number; perfect: boolean } | { missedS: number } | null;
};

export const NO_READOUT: LabReadout = { jump: null, bounce: null, slide: null, turn: null, ledge: null };

export type LabMove = keyof LabReadout;
/** Of two that end in one frame the first one here is told. */
const MOVES: readonly LabMove[] = ["bounce", "ledge", "turn", "slide", "jump"];

/** The move that is new in `after`, or null. A jump off walls is told as its last bounce. */
export function newestMove(before: LabReadout, after: LabReadout): LabMove | null {
  const move = MOVES.find((name) => after[name] !== before[name]) ?? null;
  return move === "jump" && after.jump && after.jump.bounces > 0 ? "bounce" : move;
}

/** A jump this long after he came onto the top was meant for the boost. */
const LEDGE_LATE_S = 0.35;

/** Reads jumps, bounces and slides out of the movement's events, once per frame. */
export class LabMeter {
  readout: LabReadout = NO_READOUT;
  private takeOffY = NaN;
  private topY = 0;
  private jumpX = 0;
  private jumpZ = 0;
  private bounces = 0;
  private slideX = NaN;
  private slideZ = 0;
  private pushed = false;
  /** When he came onto a ledge without a throw. */
  private ledgeAt = NaN;

  /** Forgets a jump or slide that is under way (a teleport). */
  drop() {
    this.takeOffY = this.slideX = this.ledgeAt = NaN;
  }

  /** A new readout, or null when nothing ended in this frame. */
  read(view: MovementView, { items, count }: EventList): LabReadout | null {
    const before = this.readout;
    this.topY = Math.max(this.topY, view.y);
    for (let i = 0; i < count; i += 1) {
      const event = items[i];
      switch (event.type) {
        case "jumped":
          this.endSlide(event.x, event.z);
          this.takeOffY = event.y;
          this.topY = view.y;
          this.jumpX = event.x;
          this.jumpZ = event.z;
          this.bounces = 0;
          if (event.boosted) this.readout = { ...this.readout, ledge: { speed: event.speed, perfect: event.quality === 1 } };
          else if (event.t - this.ledgeAt < LEDGE_LATE_S) this.readout = { ...this.readout, ledge: { missedS: Math.min(-0.01, this.ledgeAt + MOVE.ledgeLateS - event.t) } };
          this.ledgeAt = NaN;
          break;
        case "overEnded":
          if (event.height < MOVE.ledgeFrom || MOVE.ledgeBoost <= 0) break;
          this.ledgeAt = event.t;
          if (event.late > MOVE.ledgeS) {
            this.readout = { ...this.readout, ledge: { missedS: event.late - MOVE.ledgeS } };
            this.ledgeAt = NaN;
          }
          break;
        case "airTurned":
          this.readout = { ...this.readout, turn: { degrees: event.turned, afterS: event.late } };
          break;
        case "landed":
          if (!Number.isNaN(this.takeOffY)) {
            const far = Math.hypot(event.x - this.jumpX, event.z - this.jumpZ);
            this.readout = { ...this.readout, jump: { metres: this.topY - this.takeOffY, far, bounces: this.bounces } };
          }
          this.takeOffY = NaN;
          break;
        case "climbStarted":
        case "overStarted":
          // The hands do the rest of the way up.
          this.takeOffY = NaN;
          break;
        case "kicked":
          this.bounces += 1;
          this.readout = {
            ...this.readout, bounce: { quality: event.quality, lateS: event.late, high: event.crouched },
          };
          break;
        case "slideStarted":
          if (event.goesOn) break;
          this.slideX = event.x;
          this.slideZ = event.z;
          this.pushed = event.pushed;
          break;
        case "slideEnded":
          this.endSlide(event.x, event.z);
          break;
      }
    }
    return this.readout === before ? null : this.readout;
  }

  private endSlide(x: number, z: number) {
    if (Number.isNaN(this.slideX)) return;
    this.readout = {
      ...this.readout, slide: { metres: Math.hypot(x - this.slideX, z - this.slideZ), pushed: this.pushed },
    };
    this.slideX = NaN;
  }
}
