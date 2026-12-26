import { useSyncExternalStore } from "react";
import { getPadInfo } from "../input/pad/pad-info";
import type { FeelPlayer } from "./feel-player";
import { actuatorOf, connectPs5, getHid, hasTriggerMotors, isPs5Pad, PadOutlet, type Ps5Problem } from "./outlets";
import type { Ps5Outlet } from "./ps5-outlet";

/** How it stands with the way to a PS5 controller's triggers. `off`: never asked. `lost`: pulled out. */
export type Ps5Way = "off" | "asking" | "on" | "lost" | Ps5Problem;

/** What the player's controller can do in this browser, for the settings. Changes on events only. */
export type FeltPadInfo = Readonly<{
  /** The browser itself can move its motors; the small ones in its triggers. */
  motors: boolean;
  triggerMotors: boolean;
  isPs5: boolean;
  ps5: Ps5Way;
}>;

/**
 * The player's controller as something that is felt: finds the ways out to it
 * whenever another one becomes his, and keeps the connection to a PS5 one.
 * Only the settings ask the browser for that; one it allowed before is taken by
 * itself, and only while such a controller is his.
 */
export class FeltPad {
  private info: FeltPadInfo = { motors: false, triggerMotors: false, isPs5: false, ps5: getHid() ? "off" : "browser" };
  private outlet: Ps5Outlet | null = null;
  private isConnecting = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly player: FeelPlayer) {}

  readonly get = (): FeltPadInfo => this.info;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Another controller is his, or none. The one before is left still and loose. */
  readonly follow = (): void => {
    const { player } = this;
    player.stop();
    const { id, index } = getPadInfo();
    const pad = index === null ? null : navigator.getGamepads()[index];
    const actuator = pad ? actuatorOf(pad) : null;
    const isPs5 = id !== null && isPs5Pad(id);
    player.pad = actuator && new PadOutlet(actuator);
    player.ps5 = isPs5 ? this.outlet : null;
    this.set({ motors: actuator !== null, triggerMotors: actuator !== null && hasTriggerMotors(actuator), isPs5 });
    if (isPs5 && !this.outlet) void this.connect(false);
  };

  /** `ask`: the browser's window opens; it wants a real click. */
  async connect(ask: boolean): Promise<void> {
    if (this.outlet || this.isConnecting || !getHid()) return;
    this.isConnecting = true;
    if (ask) this.set({ ps5: "asking" });
    const { outlet, problem } = await connectPs5(ask, (why) => {
      this.outlet = this.player.ps5 = null;
      this.set({ ps5: why });
    }).finally(() => { this.isConnecting = false; });
    if (!outlet) {
      // Without a question "none" only says that nothing was allowed before.
      if (ask || problem !== "none") this.set({ ps5: problem });
      return;
    }
    this.outlet = outlet;
    if (this.info.isPs5) this.player.ps5 = outlet;
    this.set({ ps5: "on" });
  }

  /** Gives the permission back. */
  async forget(): Promise<void> {
    const { outlet } = this;
    if (!outlet) return;
    this.outlet = this.player.ps5 = null;
    this.set({ ps5: "off" });
    await outlet.close();
    await outlet.device.forget?.().catch(() => {});
  }

  private set(change: Partial<FeltPadInfo>): void {
    this.info = { ...this.info, ...change };
    for (const listener of this.listeners) listener();
  }
}

export const useFeltPad = (pad: FeltPad): FeltPadInfo => useSyncExternalStore(pad.subscribe, pad.get);
