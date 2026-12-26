import { handSettings } from "../hand-settings";
import { PAD } from "./pad-numbers";
import { clearPadState, createPadState, PAD_BUTTON_INDEX, type PadState, readPad } from "./pad-state";

/**
 * Reads the connected controllers. The browser is asked only while one is
 * connected. Several are never added up: one is the player's, and another
 * takes over only while that one rests (`PAD.takeStick` and the numbers below it).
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
  /** In the last reading a button went down or a stick left the middle. */
  acted = false;
  /** In the last reading, enough to take the game from one that rests; enough not to lose it. */
  claims = false;
  keeps = false;
  /** Somebody holds it: a button is down, or a stick is out further than one that drifts. */
  inHand = false;
  private hasActed = false;
  private readonly down = this.state.values.map(() => false);
  private readonly out = [false, false];
  private readonly far = [false, false];

  constructor(readonly id: string, readonly standard: boolean) {}

  read(gamepad: Gamepad) {
    const { state, down, out, far } = this;
    readPad(gamepad, state);
    let acted = false;
    let isDown = false;
    for (let i = 0; i < down.length; i += 1) {
      const value = state.values[i];
      const is = down[i] ? value > releasedFrom(i) : value >= pressedFrom(i);
      if (is && !down[i]) acted = true;
      isDown ||= is;
      down[i] = is;
    }
    let claims = acted;
    this.keeps = this.inHand = isDown;
    const { deadLeft, deadRight } = handSettings.pad;
    for (let side = 0; side < 2; side += 1) {
      const way = side === 0 ? Math.hypot(state.leftX, state.leftY) : Math.hypot(state.rightX, state.rightY);
      const dead = side === 0 ? deadLeft : deadRight;
      const is = way > dead + (out[side] ? 0 : MOVED_PAST);
      if (is && !out[side]) acted = true;
      out[side] = is;
      if (way > dead + MOVED_PAST) this.inHand = true;
      if (way > PAD.keepStick) this.keeps = true;
      const isFar = way > (far[side] ? PAD.keepStick : PAD.takeStick);
      if (isFar && !far[side]) claims = true;
      far[side] = isFar;
    }
    // What is held already was not done now.
    this.acted = acted && !this.isNew;
    this.claims = claims && !this.isNew;
    this.isNew = false;
    this.hasActed ||= this.acted;
    // One that only lies there, on a button perhaps, keeps nobody out.
    this.keeps &&= this.hasActed;
  }

  get sticksOut() {
    return this.out[0] || this.out[1];
  }
}

export class PadReader {
  private readonly pads = new Map<number, TrackedPad>();
  private current: number | null = null;
  /** When the player's own last kept the game to itself, and who has asked for it since. */
  private keptAt = Number.NEGATIVE_INFINITY;
  private claimBy: number | null = null;
  private claimAt = 0;
  /** The player's controller did something in the last reading. */
  acted = false;
  /** When a stick of it was last out of the middle (ms, the time given to `read`). */
  sticksOutAt = Number.NEGATIVE_INFINITY;
  /** When somebody last held it, and did not only leave it to drift. */
  inHandAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly getPads: () => readonly (Gamepad | null)[]) {}

  /** One is connected, also if the browser does not know how it is built. */
  get connected() {
    return this.pads.size > 0;
  }

  /** The player's own; null as long as none is there that can be read. */
  get pad(): { readonly id: string; readonly state: PadState } | null {
    return this.current === null ? null : this.pads.get(this.current) ?? null;
  }

  /** Its place in the browser's list. */
  get index(): number | null {
    return this.current;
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

  /** True when it was the player's. Another one is then his, but what is held on it counts for nothing. */
  disconnect(index: number): boolean {
    this.pads.delete(index);
    if (this.claimBy === index) this.claimBy = null;
    if (this.current !== index) return false;
    this.setCurrent(null, Number.NEGATIVE_INFINITY);
    this.sticksOutAt = this.inHandAt = Number.NEGATIVE_INFINITY;
    for (const [other, pad] of this.pads) {
      if (!pad.standard || this.current !== null) continue;
      pad.isNew = true;
      this.current = other;
    }
    return true;
  }

  private setCurrent(index: number | null, keptAt: number) {
    this.current = index;
    this.keptAt = keptAt;
    this.claimBy = null;
  }

  /** Ones that were there before the page, after a reload. */
  findConnected() {
    for (const pad of this.getPads()) if (pad) this.connect(pad);
  }

  /** The page was not in front: what is held when it comes back is old. */
  gap() {
    this.claimBy = null;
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
    let claim: number | null = null;
    const gamepads = this.getPads();
    for (let i = 0; i < gamepads.length; i += 1) {
      const gamepad = gamepads[i];
      const pad = gamepad && this.pads.get(gamepad.index);
      if (!gamepad || !pad?.standard) continue;
      const { isNew } = pad;
      pad.read(gamepad);
      if (gamepad.index === this.current) {
        reading = isNew ? "new" : "same";
        this.acted = pad.acted;
        if (pad.keeps) this.keptAt = nowMs;
      } else if (pad.claims) {
        claim = gamepad.index;
      }
    }
    if (nowMs - this.keptAt < PAD.takeRestMs) {
      this.claimBy = null;
    } else {
      if (claim !== null && this.claimBy === null) {
        this.claimBy = claim;
        this.claimAt = nowMs;
      }
      if (this.claimBy !== null && nowMs - this.claimAt >= PAD.takeWaitMs) {
        this.setCurrent(this.claimBy, nowMs);
        this.acted = true;
        reading = "new";
      }
    }
    const current = this.current === null ? undefined : this.pads.get(this.current);
    if (current?.sticksOut) this.sticksOutAt = nowMs;
    if (current?.inHand) this.inHandAt = nowMs;
    return reading;
  }
}
