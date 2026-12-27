/** The ways out to a real controller. */
import type { TriggerFeel } from "./feel-data";
import type { Level } from "./mixer";
import type { Ps5Outlet } from "./ps5-outlet";

/** Which trigger fires. */
export type FireSide = "right" | "left";

export type Outlet = {
  /**
   * Once per frame, with what should be felt now; sends only what is new.
   * False: a message is still on its way, look again in the next frame.
   */
  step(level: Level, fire: TriggerFeel, nowMs: number, side: FireSide): boolean;
  /** All off and loose, now and not in the next frame. */
  stop(): void;
};

/** An effect of the browser ends by itself after this, so a page that hangs leaves nothing running. */
const EFFECT_MS = 200;
/** One that is still needed is sent again when less than this is left. */
const RENEW_MS = 100;

type Actuator = GamepadHapticActuator & { effects?: readonly GamepadHapticEffectType[] };

/** The motors of a controller through the browser (Gamepad API): Xbox and PS4 controllers in Chrome and Edge. */
export class PadOutlet implements Outlet {
  /** Messages so far. */
  sends = 0;
  private readonly kind: GamepadHapticEffectType;
  /** One object, changed for each message: the browser reads it at once. */
  private readonly effect: Required<GamepadEffectParameters>;
  private endsAtMs = 0;
  private side: FireSide = "right";

  constructor(private readonly actuator: Actuator) {
    this.kind = hasTriggerMotors(actuator) ? "trigger-rumble" : "dual-rumble";
    // No other `startDelay`: with one, the motors are stopped first.
    this.effect = {
      duration: EFFECT_MS, startDelay: 0, strongMagnitude: 0, weakMagnitude: 0, leftTrigger: 0, rightTrigger: 0,
    };
  }

  step(level: Level, _fire: TriggerFeel, nowMs: number, side: FireSide = "right"): boolean {
    const { effect } = this;
    const trigger = this.kind === "trigger-rumble" ? level.trigger : 0;
    const quiet = level.strong === 0 && level.weak === 0 && trigger === 0;
    if (
      level.strong === effect.strongMagnitude && level.weak === effect.weakMagnitude && trigger === this.buzz &&
      (quiet || side === this.side) && (quiet || this.endsAtMs - nowMs >= RENEW_MS)
    ) return true;
    if (quiet) {
      this.stop();
      return true;
    }
    effect.strongMagnitude = level.strong;
    effect.weakMagnitude = level.weak;
    this.side = side;
    effect.rightTrigger = side === "right" ? trigger : 0;
    effect.leftTrigger = side === "left" ? trigger : 0;
    this.endsAtMs = nowMs + EFFECT_MS;
    this.sends += 1;
    // The promise ends with the effect, so it says nothing about the way. A newer effect simply takes its place.
    this.actuator.playEffect(this.kind, effect).catch(nothing);
    return true;
  }

  stop(): void {
    const { effect } = this;
    if (effect.strongMagnitude === 0 && effect.weakMagnitude === 0 && this.buzz === 0) return;
    effect.strongMagnitude = effect.weakMagnitude = effect.rightTrigger = effect.leftTrigger = 0;
    this.sends += 1;
    this.actuator.reset().catch(nothing);
  }

  /** Of the trigger that fires. */
  private get buzz(): number {
    return this.side === "right" ? this.effect.rightTrigger : this.effect.leftTrigger;
  }
}

const nothing = () => {};

/** The controller's own motors as this browser gives them to a page, or null. */
export function actuatorOf(pad: Gamepad): Actuator | null {
  const actuator: Actuator | null | undefined = pad.vibrationActuator;
  return typeof actuator?.playEffect === "function" && typeof actuator.reset === "function" ? actuator : null;
}

export const hasTriggerMotors = (actuator: Actuator) => actuator.effects?.includes("trigger-rumble") ?? false;

/** The browser's way to other devices (WebHID), as far as it is used here: TypeScript does not know it yet. */
export type HidDevice = {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly collections: readonly { readonly outputReports?: readonly { readonly reportId?: number }[] }[];
  open(): Promise<void>;
  close(): Promise<void>;
  forget?(): Promise<void>;
  sendReport(id: number, data: Uint8Array): Promise<void>;
  addEventListener(type: "inputreport", listener: (event: HidReport) => void): void;
  removeEventListener(type: "inputreport", listener: (event: HidReport) => void): void;
};
export type HidReport = Event & { readonly reportId: number; readonly data: DataView };
type HidConnection = Event & { readonly device: HidDevice };
export type Hid = {
  requestDevice(options: { filters: readonly object[] }): Promise<HidDevice[]>;
  getDevices(): Promise<HidDevice[]>;
  addEventListener(type: "disconnect", listener: (event: HidConnection) => void): void;
  removeEventListener(type: "disconnect", listener: (event: HidConnection) => void): void;
};

const SONY = 0x054c;
/** The PS5 controller and its Edge. */
const PS5_PRODUCTS = [0x0ce6, 0x0df2];
const PS5_FILTERS = PS5_PRODUCTS.map((productId) => ({ vendorId: SONY, productId, usagePage: 1, usage: 5 }));

/** By the name the browser gives a controller ("... Vendor: 054c Product: 0ce6", "054c-0ce6-..."). */
export const isPs5Pad = (id: string) => /054c/i.test(id) && /0ce6|0df2/i.test(id);

/** Null: this browser cannot reach a trigger (or the page is not on a secure address). */
export const getHid = (): Hid | null =>
  typeof navigator === "undefined" ? null : (navigator as Navigator & { hid?: Hid }).hid ?? null;

export type Ps5Problem =
  /** The browser has no way to it. */
  | "browser"
  /** Nobody picked one in the browser's window, or none is allowed yet. */
  | "none"
  /** The browser wants a real click before it asks. */
  | "click"
  /** Connected by Bluetooth: the first message would freeze its sticks for the browser. */
  | "bluetooth"
  /** It would not open: another program holds it, or it is not what it says. */
  | "busy"
  /** The code for it did not arrive: no connection, or the page is older than the newest release. */
  | "load";

export type Ps5Connection = { outlet: Ps5Outlet; problem: null } | { outlet: null; problem: Ps5Problem };

/** Loaded only when somebody has such a controller. */
export const ps5Code = { load: () => import("./ps5-outlet") };

const failed = (problem: Ps5Problem): Ps5Connection => ({ outlet: null, problem });

/**
 * Takes a PS5 controller for its triggers. `ask` opens the browser's window and
 * needs a click; without it only one that was allowed before is taken. `onLost`:
 * it was pulled out, or it does not answer any more ("busy").
 */
export async function connectPs5(ask: boolean, onLost: (why: "lost" | "busy") => void): Promise<Ps5Connection> {
  const hid = getHid();
  if (!hid) return failed("browser");
  let devices: HidDevice[];
  try {
    devices = ask ? await hid.requestDevice({ filters: PS5_FILTERS }) : await hid.getDevices();
  } catch (error) {
    return failed(error instanceof Error && error.name === "SecurityError" ? "click" : "browser");
  }
  const found = devices.filter(({ vendorId, productId }) => vendorId === SONY && PS5_PRODUCTS.includes(productId));
  if (found.length === 0) return failed("none");
  const code = await ps5Code.load().catch(() => null);
  if (!code) return failed("load");
  const { Ps5Outlet } = code;
  const byCable = found.find(Ps5Outlet.isByCable);
  if (!byCable) return failed(found.some(Ps5Outlet.isByBluetooth) ? "bluetooth" : "busy");
  const outlet = await Ps5Outlet.open(byCable, hid, onLost);
  return outlet ? { outlet, problem: null } : failed("busy");
}
