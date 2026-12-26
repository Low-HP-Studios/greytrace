import { type Buzz, CUE_TOUCH, FEEL, type FeltGun, type FeltMove, LOOSE, moveFeel, shotFeel } from "./feel-data";
import { Mixer } from "./mixer";
import type { Outlet } from "./outlets";
import type { ReloadCue } from "../weapons/reloads/plan";
import { type PushBack, TriggerState } from "./trigger-state";

/** The player's choices, as they stand in the settings of the controller. */
export type FeelSettings = {
  /** 0 to 1. */
  vibration: number;
  felt: { shots: boolean; kills: boolean; reload: boolean; movement: boolean; hits: boolean };
  triggers: PushBack;
};

/**
 * From what happens on the range to the outlets: one mixer for the motors, one
 * state for the fire trigger. Every call gets its time, so it runs in Node and
 * on the trial page as in the game. The caller decides when nothing may shake
 * and calls `stop`; nothing goes on by itself after it.
 */
export class FeelPlayer {
  /** The browser's own way to the motors, if this controller has one. */
  pad: Outlet | null = null;
  /** A PS5 controller through its own way. It gets the motors only while `pad` is null. */
  ps5: (Outlet & { motors: boolean }) | null = null;
  private readonly mixer = new Mixer();
  private readonly trigger = new TriggerState();
  private readonly buzz: Buzz = { strong: 0, weak: 0, ms: 0 };
  private lastShotAtMs = -Infinity;

  constructor(public settings: FeelSettings) {}

  /** The gun in the hands, or null. Costs nothing while it stays the same. */
  hold(gun: FeltGun | null): void {
    this.trigger.hold(gun);
  }

  /** Numbers of the feel or of the gun were changed; `stop` does it too. */
  refresh(): void {
    this.trigger.refresh();
  }

  /** Once per trigger shot, not per pellet. `last`: the magazine is empty now. */
  shot(gun: FeltGun, nowMs: number, last = false): void {
    this.trigger.shot(nowMs);
    this.lastShotAtMs = nowMs;
    if (!this.settings.felt.shots) return;
    const { shot } = FEEL;
    const { strong, weak, ms, run, gapMs } = shotFeel(gun);
    const trigger = strong * shot.triggerShare;
    if (!run) {
      this.mixer.add(nowMs, ms, strong, weak, trigger);
      return;
    }
    const share = shot.runShare;
    const untilMs = nowMs + (last ? 0 : gapMs) + shot.runOverMs;
    if (this.mixer.carryRun(nowMs, untilMs, strong * share, weak * share, trigger * share)) {
      this.mixer.add(nowMs, ms, strong, weak, trigger);
    }
  }

  /** The fire trigger is up. */
  letGo(): void {
    this.trigger.letGo();
    this.mixer.endRun(this.lastShotAtMs + FEEL.shot.runOverMs);
  }

  dryFire(nowMs: number): void {
    if (this.settings.felt.shots) this.add(FEEL.dryFire, nowMs);
  }

  hit(nowMs: number): void {
    if (this.settings.felt.hits) this.add(FEEL.hit, nowMs);
  }

  /** `inShot`: how many this shot has killed before. */
  kill(head: boolean, inShot: number, nowMs: number): void {
    if (!this.settings.felt.kills || inShot >= FEEL.kills.most) return;
    this.add(head ? FEEL.headKill : FEEL.kill, nowMs + inShot * FEEL.kills.apartMs);
  }

  /** A touch of a reload. `atMs` is when it is heard, which can lie a little ahead. */
  cue(cue: ReloadCue, gain: number, atMs: number): void {
    const touch = this.settings.felt.reload ? CUE_TOUCH[cue] : null;
    if (touch) this.add(FEEL.reload[touch], atMs, gain);
  }

  moved(event: FeltMove, nowMs: number): void {
    if (this.settings.felt.movement && moveFeel(event, this.buzz)) this.add(this.buzz, nowMs);
  }

  /** 3, 2, 1 and Go before a challenge. */
  count(go: boolean, nowMs: number): void {
    this.add(go ? FEEL.go : FEEL.count, nowMs);
  }

  /** Once per live frame, last. `ready`: the gun in the hands could fire now. */
  step(nowMs: number, ready: boolean): void {
    const { mixer, trigger, settings } = this;
    mixer.strength = settings.vibration;
    trigger.pushBack = settings.triggers;
    mixer.look(nowMs);
    const right = trigger.look(nowMs, ready);
    if (this.ps5) this.ps5.motors = !this.pad;
    const ps5Took = this.ps5?.step(mixer, right, nowMs) ?? true;
    const padTook = this.pad?.step(mixer, LOOSE, nowMs) ?? true;
    // The browser's way has the motors if there is one, and then the other one may take its time.
    if (this.pad ? padTook : ps5Took) mixer.sent(nowMs);
  }

  /** Everything still and loose, at once. The gun's pressure point comes back with the next `step`. */
  stop(): void {
    this.mixer.clear();
    this.trigger.stop();
    this.pad?.stop();
    this.ps5?.stop();
  }

  private add(buzz: Buzz, atMs: number, share = 1): void {
    this.mixer.add(atMs, buzz.ms, buzz.strong * share, buzz.weak * share);
  }
}
