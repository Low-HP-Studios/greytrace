import { useSyncExternalStore } from "react";
import { FEEL, type FeltGun, shotFeel } from "./feel-data";
import type { FeelPlayer } from "./feel-player";

/**
 * "Try it" in the settings: the gun's pressure point for a while, one shot,
 * three shots in a row and a kill, without the range. It runs on real time in a
 * loop of its own, because there the range stands or draws nothing.
 */
export class TryOut {
  private startedAt: number | null = null;
  /** How many of the shots and the kill have been. */
  private done = 0;
  private gun: FeltGun | null = null;
  private times: readonly number[] = [];
  private readonly listeners = new Set<() => void>();

  constructor(private readonly player: FeelPlayer) {}

  readonly isOn = () => this.startedAt !== null;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start(gun: FeltGun): void {
    this.end();
    this.player.stop();
    const { wallMs, pauseMs, tailMs, gapMs: { least, most } } = FEEL.tryOut;
    const gap = Math.min(most, Math.max(least, shotFeel(gun).gapMs));
    const first = this.player.ps5 && this.player.settings.triggers === "full" ? wallMs : 0;
    const row = first + pauseMs;
    // One shot, three in a row, a kill, and the end.
    this.times = [first, row, row + gap, row + 2 * gap, row + 2 * gap + pauseMs, row + 2 * gap + pauseMs + tailMs];
    this.gun = gun;
    this.done = 0;
    // eslint-disable-next-line no-restricted-properties -- real time: tried while the range stands
    this.startedAt = performance.now();
    this.tell();
    requestAnimationFrame(this.step);
  }

  /** The caller stops the motors. */
  end(): void {
    if (this.startedAt === null) return;
    this.startedAt = null;
    this.tell();
  }

  private readonly step = () => {
    const { player, gun, times, startedAt } = this;
    if (startedAt === null || !gun) return;
    // eslint-disable-next-line no-restricted-properties -- real time: as above
    const nowMs = performance.now();
    const [KILL, END] = [times.length - 2, times.length - 1];
    player.hold(gun);
    while (this.done < times.length && nowMs - startedAt >= times[this.done]) {
      const { done } = this;
      this.done += 1;
      if (done === END) {
        this.end();
        player.stop();
        return;
      }
      if (done === KILL) player.kill(false, nowMs);
      else player.shot(gun, nowMs, done === 0 || done === KILL - 1);
    }
    player.step(nowMs, true);
    requestAnimationFrame(this.step);
  };

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}

export const useTryOut = (tryOut: TryOut): boolean => useSyncExternalStore(tryOut.subscribe, tryOut.isOn);
