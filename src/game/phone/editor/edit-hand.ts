import { type GlassArea, type Placed, placeAt } from "../../../sim/input/touch/layout";
import { getSizeLimits, type TouchPlace } from "../../settings/touch/touch-settings";

/**
 * The fingers in the editor: one moves a button, two change its size. While they are down only `show` hears of it,
 * in the same event, and writes it into the picture; the layout itself changes when the last one lifts.
 */

/** The button in his hand. `scale`: against the size it had. The lines are where it lies level with others. */
export type InHand = Readonly<{ place: TouchPlace; x: number; y: number; scale: number; lineX: number | null; lineY: number | null }>;

/** Points. A tap rolls a little; the first step on the owner's phone is up to 2.75 long. */
export const SLIP = 4;
/** Nearer than this it lies down on the line of another button. Less than a millimetre, so it never seems to stick. */
const SNAP = 4;
/** What is smaller can still be taken with a finger. */
const LEAST_POINTS = 44;

const clamp = (value: number, least: number, most: number) => (least > most ? (least + most) / 2 : Math.min(most, Math.max(least, value)));

type Spread = { a: number; b: number; from: number; half: number; scale: number };

export type HandHost = Readonly<{
  placed: () => readonly Placed<TouchPlace>[];
  selected: () => TouchPlace | null;
  area: () => GlassArea;
  /** Points for a millimetre. */
  perMm: () => number;
  select: (place: TouchPlace | null) => void;
  show: (now: InHand) => void;
  /** All fingers are up. Null: nothing has changed. */
  done: (now: InHand | null) => void;
}>;

export class EditHand {
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private button: Placed<TouchPlace> | null = null;
  private grip: { id: number; fromX: number; fromY: number; offX: number; offY: number; moves: boolean } | null = null;
  private spread: Spread | null = null;
  private now: InHand | null = null;
  private beside = false;

  constructor(private readonly host: HandHost) {}

  get busy(): boolean {
    return this.fingers.size > 0;
  }

  down(id: number, x: number, y: number) {
    const { host, fingers } = this;
    fingers.set(id, { x, y });
    if (fingers.size === 1) {
      const hit = placeAt(host.placed(), x, y, LEAST_POINTS, () => true);
      this.beside = hit === null;
      if (hit) {
        host.select(hit.place);
        this.grip = { id, fromX: x, fromY: y, offX: 0, offY: 0, moves: false };
      }
      this.take(hit?.place ?? host.selected());
      return;
    }
    if (fingers.size > 2 || !this.button) return;
    this.beside = false;
    this.grip = null;
    const [a, b] = fingers.keys();
    this.spread = { a, b, from: Math.max(20, this.apart(a, b)), half: this.button.halfH, scale: this.now?.scale ?? 1 };
  }

  move(id: number, x: number, y: number) {
    const finger = this.fingers.get(id);
    if (!finger) return;
    finger.x = x;
    finger.y = y;
    const { spread, grip, button } = this;
    if (!button) return;
    if (spread) {
      if (id !== spread.a && id !== spread.b) return;
      const [least, most] = getSizeLimits(button.place);
      const mm = ((spread.half * 2) / this.host.perMm());
      const scale = clamp(spread.scale * (this.apart(spread.a, spread.b) / spread.from), least / mm, most / mm);
      const at = this.now ?? button;
      this.tell(at.x, at.y, scale);
      return;
    }
    if (grip?.id !== id) return;
    if (!grip.moves) {
      const [wayX, wayY] = [x - grip.fromX, y - grip.fromY];
      const way = Math.hypot(wayX, wayY);
      if (way < SLIP) return;
      grip.moves = true;
      // From here on it follows, without a jump over the way it has waited.
      grip.offX = button.x - grip.fromX - (wayX * SLIP) / way;
      grip.offY = button.y - grip.fromY - (wayY * SLIP) / way;
    }
    this.tell(x + grip.offX, y + grip.offY, 1, true);
  }

  up(id: number) {
    if (!this.fingers.delete(id) || this.fingers.size > 0) return;
    const { beside, now } = this;
    this.drop();
    if (beside) this.host.select(null);
    this.host.done(now);
  }

  /** A gesture of the phone took the fingers: everything as it was. */
  cancel() {
    this.fingers.clear();
    this.drop();
    this.host.done(null);
  }

  private take(place: TouchPlace | null) {
    this.button = this.host.placed().find((one) => one.place === place) ?? null;
  }

  private drop() {
    this.button = this.grip = this.spread = this.now = null;
  }

  private apart(a: number, b: number): number {
    const [one, other] = [this.fingers.get(a), this.fingers.get(b)];
    return one && other ? Math.hypot(one.x - other.x, one.y - other.y) : 0;
  }

  private tell(wantX: number, wantY: number, scale: number, snaps = false) {
    const { button, host } = this;
    if (!button) return;
    const { left, right, top, bottom } = host.area();
    const [halfW, halfH] = [button.halfW * scale, button.halfH * scale];
    let x = clamp(wantX, left + halfW, right - halfW);
    let y = clamp(wantY, top + halfH, bottom - halfH);
    let lineX: number | null = null;
    let lineY: number | null = null;
    if (snaps) {
      let [bestX, bestY] = [SNAP, SNAP];
      for (const other of host.placed()) {
        if (other.place === button.place) continue;
        const [offX, offY] = [Math.abs(other.x - x), Math.abs(other.y - y)];
        if (offX < bestX) [bestX, lineX] = [offX, other.x];
        if (offY < bestY) [bestY, lineY] = [offY, other.y];
      }
      x = clamp(lineX ?? x, left + halfW, right - halfW);
      y = clamp(lineY ?? y, top + halfH, bottom - halfH);
    }
    this.now = { place: button.place, x, y, scale, lineX, lineY };
    host.show(this.now);
  }
}
