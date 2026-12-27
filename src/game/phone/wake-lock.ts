/** Keeps the screen on while he plays: a thumb that only holds still would let it go dark. */
export class ScreenLight {
  private isWanted = false;
  private isAsking = false;
  private lock: WakeLockSentinel | null = null;

  constructor(private readonly ask: () => Promise<WakeLockSentinel> | undefined) {}

  /** Also after the page was hidden: the browser takes the lock away then. */
  want(on: boolean) {
    this.isWanted = on;
    if (on) void this.take();
    else this.letGo();
  }

  private async take() {
    if (this.isAsking || (this.lock && !this.lock.released)) return;
    this.isAsking = true;
    try {
      this.lock = await this.ask() ?? null;
    } catch {
      // Low battery, or a browser that has none: the phone's own time holds.
      this.lock = null;
    } finally {
      this.isAsking = false;
    }
    if (!this.isWanted) this.letGo();
  }

  private letGo() {
    this.lock?.release().catch(() => {});
    this.lock = null;
  }
}

export const createScreenLight = () => new ScreenLight(() => navigator.wakeLock?.request("screen"));
