/** A PS5 controller by cable, through WebHID: its triggers, and its motors where the browser has no way to them. */
import { LOOSE, sameTrigger, type TriggerFeel } from "./feel-data";
import type { Level } from "./mixer";
import type { FireSide, Hid, HidDevice, Outlet } from "./outlets";
import { BLUETOOTH, CABLE, type Ps5State, writeReport } from "./ps5-report";

/** After so many failed messages in a row it is left alone until it is connected anew. */
const MOST_FAILURES = 3;

const takes = ({ collections }: HidDevice, id: number) =>
  collections.some(({ outputReports }) => outputReports?.some(({ reportId }) => reportId === id));

export class Ps5Outlet implements Outlet {
  /** False: the browser runs the motors itself, so only the triggers are ours. `FeelPlayer` sets it. */
  motors = true;
  newMotors = false;
  /** Nothing arrives any more. */
  broken = false;
  /** Messages so far. */
  sends = 0;

  private readonly report = new Uint8Array(CABLE.length);
  private readonly message: Ps5State = { strong: 0, weak: 0, motors: true, newMotors: false, right: null, left: null };
  /** What the controller was told last; `isKnown` is false when that is uncertain. */
  private strong = 0;
  private weak = 0;
  /** The trigger that fires; the other one is always loose. */
  private fire: TriggerFeel = LOOSE;
  private side: FireSide = "right";
  private isKnown = false;
  private isStopped = true;
  private onTheWay = 0;
  private failures = 0;

  private constructor(readonly device: HidDevice, private readonly detach: () => void, private readonly gaveUp: () => void) {}

  /** The full message of a Bluetooth connection has a number of its own. */
  static readonly isByBluetooth = (device: HidDevice) => takes(device, BLUETOOTH.id);
  static readonly isByCable = (device: HidDevice) => takes(device, CABLE.id) && !takes(device, BLUETOOTH.id);

  static async open(device: HidDevice, hid: Hid, onLost: (why: "lost" | "busy") => void): Promise<Ps5Outlet | null> {
    try {
      if (!device.opened) await device.open();
    } catch {
      return null;
    }
    const lost = (event: { device: HidDevice }) => {
      if (event.device !== device) return;
      outlet.broken = true;
      outlet.detach();
      onLost("lost");
    };
    const outlet = new Ps5Outlet(device, () => hid.removeEventListener("disconnect", lost), () => onLost("busy"));
    hid.addEventListener("disconnect", lost);
    // An older page may have left something running.
    outlet.allOff();
    return outlet;
  }

  step(level: Level, fire: TriggerFeel, _nowMs: number, side: FireSide = "right"): boolean {
    if (this.broken) return true;
    if (this.onTheWay > 0) return false;
    // As the bytes will say it, so that a change nobody can feel sends nothing.
    const strong = this.motors ? Math.round(level.strong * 255) : 0;
    const weak = this.motors ? Math.round(level.weak * 255) : 0;
    const changesSide = side !== this.side;
    const turns = !this.isKnown || changesSide || !sameTrigger(fire, this.fire);
    if (!turns && strong === this.strong && weak === this.weak) return true;
    this.isStopped = false;
    // An unchanged trigger is left out: told again, its beat would start anew.
    this.side = side;
    this.send(strong, weak, fire, turns, changesSide);
    return true;
  }

  stop(): void {
    if (this.broken || (this.isStopped && this.isKnown)) return;
    this.allOff();
  }

  /** Leaves it loose and free for others. */
  async close(): Promise<void> {
    this.detach();
    if (!this.broken) await this.allOff();
    this.broken = true;
    await this.device.close().catch(() => {});
  }

  /** Does not wait for a message that is still on its way. */
  private allOff(): Promise<void> {
    this.isStopped = true;
    return this.send(0, 0, LOOSE, true, true);
  }

  /** `turns`: the trigger that fires is told anew; `turnsBoth`: the other one too. */
  private send(strong: number, weak: number, fire: TriggerFeel, turns: boolean, turnsBoth: boolean): Promise<void> {
    const { message, report } = this;
    message.strong = strong / 255;
    message.weak = weak / 255;
    // A stop is for everything, whoever started it.
    message.motors = this.motors || this.isStopped;
    message.newMotors = this.newMotors;
    const other = turnsBoth ? LOOSE : null;
    const own = turns ? fire : null;
    message.right = this.side === "right" ? own : other;
    message.left = this.side === "left" ? own : other;
    writeReport(report, CABLE, message);
    this.strong = strong;
    this.weak = weak;
    this.fire = fire;
    this.isKnown = true;
    this.onTheWay += 1;
    this.sends += 1;
    // The browser copies the bytes at the call, so one array is enough.
    return this.device.sendReport(CABLE.id, report).then(this.arrived, this.failed);
  }

  private readonly arrived = () => {
    this.onTheWay -= 1;
    this.failures = 0;
  };

  private readonly failed = () => {
    this.onTheWay -= 1;
    this.failures += 1;
    this.isKnown = false;
    if (this.failures >= MOST_FAILURES) this.giveUp();
    // Nobody looks again after a stop, and a motor must not run on.
    else if (this.isStopped) void this.allOff();
  };

  private giveUp(): void {
    if (this.broken) return;
    this.broken = true;
    this.detach();
    this.gaveUp();
    this.device.close().catch(() => {});
  }
}
