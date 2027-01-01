import { type Buzz, CUE_TOUCH, FEEL, type FeltGun, type FeltMove, LOOSE, moveFeel, type ShotFeel, shotFeel } from "./feel-data";
import type { MeleeWeight } from "../melee/melee-data";
import { Mixer } from "./mixer";
import type { FireSide, Outlet } from "./outlets";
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
  /** The trigger that fires; null: a button does, and no trigger does anything. */
  fireSide: FireSide | null = "right";
  private readonly mixer = new Mixer();
  private readonly trigger = new TriggerState();
  private readonly buzz: Buzz = { strong: 0, weak: 0, ms: 0 };
  private lastShotAtMs = -Infinity;
  private lastKillAtMs = -Infinity;
  /** Worked out once for the gun that fired last. */
  private shotGun: FeltGun | null = null;
  private shotOf: ShotFeel | null = null;

  constructor(public settings: FeelSettings) {}

  /** The gun in the hands, or null. Costs nothing while it stays the same. */
  hold(gun: FeltGun | null): void {
    this.trigger.hold(gun);
  }

  /** Numbers of the feel or of the gun were changed; `stop` does it too. */
  refresh(): void {
    this.shotGun = null;
    this.trigger.refresh();
  }

  /** Once per trigger shot, not per pellet. `last`: the magazine is empty now. */
  shot(gun: FeltGun, nowMs: number, last = false): void {
    this.trigger.shot(nowMs);
    this.lastShotAtMs = nowMs;
    if (!this.settings.felt.shots) return;
    const { shot } = FEEL;
    if (gun !== this.shotGun || !this.shotOf) {
      this.shotGun = gun;
      this.shotOf = shotFeel(gun);
    }
    const { strong, weak, ms, run, gapMs } = this.shotOf;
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

  /** The fire trigger is up. A burst goes on by itself, and so does what is felt of it. */
  letGo(): void {
    this.trigger.letGo();
    if (!this.shotGun?.burst) this.mixer.endRun(this.lastShotAtMs + FEEL.shot.runOverMs);
  }

  dryFire(nowMs: number): void {
    if (this.settings.felt.shots) this.add(FEEL.dryFire, nowMs);
  }

  hit(nowMs: number): void {
    if (this.settings.felt.hits) this.add(FEEL.hit, nowMs);
  }

  /** Part of what he does with his body, like a landing. */
  punch(weight: MeleeWeight, nowMs: number): void {
    if (this.settings.felt.movement) this.add(weight === "heavy" ? FEEL.heavyPunch : FEEL.punch, nowMs);
  }

  /** Several at once are felt one after the other, and only so many, by the rule of their sound (`KillRun`). */
  kill(head: boolean, nowMs: number): void {
    const { apartMs, most } = FEEL.kills;
    if (!this.settings.felt.kills) return;
    const atMs = Math.max(nowMs, this.lastKillAtMs + apartMs);
    if (atMs - nowMs > (most - 1) * apartMs) return;
    this.lastKillAtMs = atMs;
    this.add(head ? FEEL.headKill : FEEL.kill, atMs);
  }

  /** The gun is put away: what a reload had still ahead does not come. */
  dropAhead(nowMs: number): void {
    this.mixer.dropAhead(nowMs);
  }

  /** A touch of a reload. `atMs` can lie a little ahead: some sounds start before it. */
  cue(cue: ReloadCue, gain: number, atMs: number): void {
    const touch = this.settings.felt.reload ? CUE_TOUCH[cue] : null;
    if (touch) this.add(FEEL.reload[touch], atMs, gain);
  }

  moved(event: FeltMove, nowMs: number): void {
    if (this.settings.felt.movement && moveFeel(event, this.buzz)) this.add(this.buzz, nowMs);
  }

  ledgeMoment(nowMs: number): void {
    if (this.settings.felt.movement) this.add(FEEL.ledgeMoment, nowMs);
  }

  /** 3, 2, 1 and Go before a challenge. */
  count(go: boolean, nowMs: number): void {
    this.add(go ? FEEL.go : FEEL.count, nowMs);
  }

  /** Once per live frame, last. `ready`: the gun in the hands could fire now. */
  step(nowMs: number, ready: boolean): void {
    const { mixer, trigger, settings, fireSide } = this;
    mixer.strength = settings.vibration;
    trigger.pushBack = settings.triggers;
    mixer.look(nowMs);
    const fire = trigger.look(nowMs, ready);
    if (!fireSide) mixer.trigger = 0;
    if (this.ps5) this.ps5.motors = !this.pad;
    const ps5Took = this.ps5?.step(mixer, fireSide ? fire : LOOSE, nowMs, fireSide ?? "right") ?? true;
    const padTook = this.pad?.step(mixer, LOOSE, nowMs, fireSide ?? "right") ?? true;
    // The browser's way has the motors if there is one, and then the other one may take its time.
    if (this.pad ? padTook : ps5Took) mixer.sent(nowMs);
  }

  /** Everything still and loose, at once. The gun's pressure point comes back with the next `step`. */
  stop(): void {
    this.lastShotAtMs = this.lastKillAtMs = -Infinity;
    this.shotGun = null;
    this.mixer.clear();
    this.trigger.stop();
    this.pad?.stop();
    this.ps5?.stop();
  }

  private add(buzz: Buzz, atMs: number, share = 1): void {
    this.mixer.add(atMs, buzz.ms, buzz.strong * share, buzz.weak * share);
  }
}
