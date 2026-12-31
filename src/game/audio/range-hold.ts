import { connectUnderCeiling } from './ceiling';

/** The sound fades this fast when the range stops and when it goes on: cut dead it would click (seconds). */
const FADE_S = 0.012;
/** The fade is over by then (ms). */
const SUSPEND_AFTER_MS = 25;

/**
 * The way out for all sounds of the range. While the range stands they stand
 * too: the audio context is suspended, so each goes on from where it was.
 */
export class RangeHold {
  /** Everything of the range goes in here. */
  readonly input: GainNode;
  private held = false;
  /** The browser lets the page make sounds. */
  private started = false;
  /** Asked to go on and not there yet: a sound played now is heard as soon as it is. */
  private waking = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly context: AudioContext) {
    this.input = context.createGain();
    connectUnderCeiling(context, this.input);
  }

  /** Whether a sound of the range may start now. */
  get canPlay(): boolean {
    return !this.held && (this.context.state === 'running' || this.waking > 0);
  }

  /** From a click or a key. */
  start(): void {
    this.started = true;
    if (!this.held && this.context.state !== 'running') void this.context.resume().catch(() => undefined);
  }

  /** It says it runs and nothing moves, as after a call: from a tap. */
  startAgain(): void {
    this.started = true;
    if (!this.held) void this.context.suspend().then(() => this.held ? undefined : this.context.resume()).catch(() => undefined);
  }

  set(held: boolean): void {
    if (held === this.held) return;
    this.held = held;
    clearTimeout(this.timer);
    const { context, input: { gain } } = this;
    const now = context.currentTime;
    gain.cancelScheduledValues(0);
    if (held) {
      gain.setValueAtTime(1, now);
      gain.linearRampToValueAtTime(0, now + FADE_S);
      const suspend = () => void context.suspend().catch(() => undefined);
      // A page in the background gets its timers late.
      if (document.hidden) suspend();
      else this.timer = setTimeout(suspend, SUSPEND_AFTER_MS);
      return;
    }
    gain.setValueAtTime(0, now);
    gain.linearRampToValueAtTime(1, now + FADE_S);
    if (!this.started) return;
    this.waking += 1;
    void context.resume().catch(() => undefined).finally(() => {
      this.waking -= 1;
    });
  }
}
