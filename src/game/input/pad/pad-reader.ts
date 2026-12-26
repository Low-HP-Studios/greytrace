import { handSettings } from "../hand-settings";
import { PAD } from "./pad-numbers";
import { clearPadState, createPadState, PAD_BUTTON_INDEX, type PadState, readPad } from "./pad-state";

/**
 * Reads the connected controllers. The browser is asked only while one is
 * connected. Several are never added up: the one that did something last is
 * the player's.
 */

/** So far past its dead zone a stick was moved on purpose. */
export const MOVED_PAST = 0.1;

const isTrigger = (index: number) => index === PAD_BUTTON_INDEX.l2 || index === PAD_BUTTON_INDEX.r2;
export const pressedFrom = (index: number) => (isTrigger(index) ? PAD.triggerOn : PAD.buttonOn);
export const releasedFrom = (index: number) => (isTrigger(index) ? PAD.triggerOff : PAD.buttonOff);

/** One connected controller. */
class TrackedPad {
  readonly state = createPadState();
  /** Nothing was read since it came, or since the page was in front again. */
  isNew = true;
  private readonly down = this.state.values.map(() => false);
  private readonly out = [false, false];

  constructor(readonly id: string, readonly standard: boolean) {}

  /** True when a button went down or a stick left the middle. */
  read(gamepad: Gamepad): boolean {
    const { state, down, out } = this;
    readPad(gamepad, state);
    let acted = false;
    for (let i = 0; i < down.length; i += 1) {
      const value = state.values[i];
      const is = down[i] ? value > releasedFrom(i) : value >= pressedFrom(i);
      if (is && !down[i]) acted = true;
      down[i] = is;
    }
    const { deadLeft, deadRight } = handSettings.pad;
    for (let side = 0; side < 2; side += 1) {
      const way = side === 0 ? Math.hypot(state.leftX, state.leftY) : Math.hypot(state.rightX, state.rightY);
      const dead = side === 0 ? deadLeft : deadRight;
      const is = way > dead + (out[side] ? 0 : MOVED_PAST);
      if (is && !out[side]) acted = true;
      out[side] = is;
    }
    if (!this.isNew) return acted;
    // What is held already was not done now.
    this.isNew = false;
    return false;
  }

  get sticksOut() {
    return this.out[0] || this.out[1];
  }
}

export class PadReader {
  private readonly pads = new Map<number, TrackedPad>();
  private current: number | null = null;
  /** The player's controller did something in the last reading. */
  acted = false;
  /** When a stick of it was last out of the middle (ms, the time given to `read`). */
  sticksOutAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly getPads: () => readonly (Gamepad | null)[]) {}

  /** One is connected, also if the browser does not know how it is built. */
  get connected() {
    return this.pads.size > 0;
  }

  /** The player's own; null as long as none is there that can be read. */
  get pad(): { readonly id: string; readonly state: PadState } | null {
    return this.current === null ? null : this.pads.get(this.current) ?? null;
  }

  /** Connected, but its buttons are in an order nobody told us. */
  get unknownPad(): string | null {
    if (this.current !== null) return null;
    for (const pad of this.pads.values()) if (!pad.standard) return pad.id;
    return null;
  }

  connect({ index, id, mapping }: Pick<Gamepad, "index" | "id" | "mapping">) {
    if (this.pads.has(index)) return;
    const pad = new TrackedPad(id, mapping === "standard");
    this.pads.set(index, pad);
    if (pad.standard) this.current ??= index;
  }

  /** True when it was the player's. */
  disconnect(index: number): boolean {
    this.pads.delete(index);
    if (this.current !== index) return false;
    this.current = null;
    this.sticksOutAt = Number.NEGATIVE_INFINITY;
    for (const [other, pad] of this.pads) if (pad.standard && this.current === null) this.current = other;
    return true;
  }

  /** Ones that were there before the page, after a reload. */
  findConnected() {
    for (const pad of this.getPads()) if (pad) this.connect(pad);
  }

  /** The page was not in front: what is held when it comes back is old. */
  gap() {
    for (const pad of this.pads.values()) {
      pad.isNew = true;
      clearPadState(pad.state);
    }
  }

  /**
   * "new": the first reading of this controller, so what is held in it was held
   * before. One that takes over from another begins like that, too: its first
   * press only says that it is his now.
   */
  read(nowMs: number): "none" | "same" | "new" {
    this.acted = false;
    if (this.pads.size === 0) return "none";
    let reading: "none" | "same" | "new" = "none";
    let next = this.current;
    const gamepads = this.getPads();
    for (let i = 0; i < gamepads.length; i += 1) {
      const gamepad = gamepads[i];
      const pad = gamepad && this.pads.get(gamepad.index);
      if (!gamepad || !pad?.standard) continue;
      const { isNew } = pad;
      const acted = pad.read(gamepad);
      if (gamepad.index === this.current) {
        reading = isNew ? "new" : "same";
        this.acted = acted;
      } else if (acted) {
        next = gamepad.index;
      }
    }
    if (next !== this.current && !this.acted) {
      this.current = next;
      this.acted = true;
      reading = "new";
    }
    if (this.current !== null && this.pads.get(this.current)?.sticksOut) this.sticksOutAt = nowMs;
    return reading;
  }
}
