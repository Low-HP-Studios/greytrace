import { useSyncExternalStore } from "react";
import type { PlaygroundSections } from "../scene/playground/playground-store";
import { TARGET_FLASH_MS } from "../scene/scene-constants";
import { TARGET_HEALTH } from "../target-health";
import type { CollisionCircle, TargetState } from "../types";

const RESPAWN_DELAY_MS = 2000;

export type TargetHitResult = {
  hpBefore: number;
  hpAfter: number;
  killed: boolean;
  kind: TargetState["kind"];
};

/** The section a target belongs to (range dummies, bots, drones) is off. */
function isSectionOff(target: TargetState, sections: PlaygroundSections) {
  if (target.kind === "bot") return !sections.bots;
  if (target.kind === "drone") return !sections.drones;
  return !sections.range;
}

const isSameCircle = (a: CollisionCircle, b: CollisionCircle | undefined) =>
  b !== undefined && a.x === b.x && a.z === b.z && a.radius === b.radius;

/**
 * The only live copy of the targets' health. Hits count at once, so the
 * pellets of one shot see each other's damage, and a kill is decided here.
 *
 * Dummies, bots and drones learn of hits, deaths and respawns from React
 * effects on the list, so every change makes a new list with new objects for
 * the changed targets only. `useTargets` re-renders on each change;
 * `useTargetBlockers` only when a dummy that blocks the player comes or goes.
 */
export class TargetStore {
  private targets: readonly TargetState[];
  private shootable: readonly TargetState[];
  private blockers: readonly CollisionCircle[] = [];
  private sections: PlaygroundSections = { range: true, bots: true, drones: true };
  /** What a dummy, bot or large drone has at most: `TARGET_HEALTH`, or what the tuning menu says. */
  private fullHealth = TARGET_HEALTH;
  /** Killed targets and the game time at which they are back. */
  private respawns: { id: string; atMs: number }[] = [];
  private readonly listeners = new Set<() => void>();

  /** `spawned`: the targets as they are at full health; never changed. */
  constructor(private spawned: readonly TargetState[]) {
    this.targets = this.shootable = spawned;
    this.update();
  }

  readonly getAll = () => this.targets;

  /** For the bullets: targets of a section that is off count as disabled. */
  readonly getShootable = () => this.shootable;

  /** Where standing dummies block the player. Bots and drones move, so they do not. */
  readonly getBlockers = () => this.blockers;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setSections(sections: PlaygroundSections) {
    if (sections === this.sections) return;
    this.sections = sections;
    this.update();
  }

  /** Damages a live target; null when there is none. A killed one comes back later. */
  hit(id: string, damage: number, nowMs: number): TargetHitResult | null {
    const target = this.shootable.find((entry) => entry.id === id);
    if (!target || target.disabled) return null;
    const hpAfter = Math.max(0, target.hp - damage);
    const killed = hpAfter <= 0;
    this.change(id, { hp: hpAfter, disabled: killed, hitUntil: nowMs + TARGET_FLASH_MS });
    if (killed) this.respawns.push({ id, atMs: nowMs + (target.respawnMs ?? RESPAWN_DELAY_MS) });
    return { hpBefore: target.hp, hpAfter, killed, kind: target.kind };
  }

  /** Once per frame of the range: brings back the targets whose time has come. */
  step(nowMs: number) {
    for (let i = 0; i < this.respawns.length; i += 1) {
      const { id, atMs } = this.respawns[i];
      if (nowMs < atMs) continue;
      this.respawns.splice(i, 1);
      i -= 1;
      this.change(id, { hp: this.targets.find((entry) => entry.id === id)?.maxHp, disabled: false });
    }
  }

  /** Every target back at full health. */
  reset() {
    this.load(this.spawned);
  }

  load(targets: readonly TargetState[]) {
    this.cancelRespawns();
    this.spawned = this.withHealth(targets, TARGET_HEALTH);
    if (this.spawned === this.targets) return;
    this.targets = this.spawned;
    this.update();
  }

  /** Another full health for all but the small drones; hurt ones keep their share of it. */
  setFullHealth(health: number) {
    if (health === this.fullHealth) return;
    const before = this.fullHealth;
    this.fullHealth = health;
    this.spawned = this.withHealth(this.spawned, before);
    this.targets = this.withHealth(this.targets, before);
    this.update();
  }

  /** `before`: the full health these targets were made with. */
  private withHealth(targets: readonly TargetState[], before: number): readonly TargetState[] {
    const { fullHealth } = this;
    return fullHealth === before ? targets : targets.map((target) =>
      target.maxHp === before
        ? { ...target, hp: Math.ceil((target.hp * fullHealth) / before), maxHp: fullHealth }
        : target
    );
  }

  cancelRespawns() {
    this.respawns = [];
  }

  private change(id: string, next: Partial<TargetState>) {
    this.targets = this.targets.map((target) => target.id === id ? { ...target, ...next } : target);
    this.update();
  }

  /** Works out what depends on the targets and sections, then tells React. */
  private update() {
    const { range, bots, drones } = this.sections;
    this.shootable = range && bots && drones
      ? this.targets
      : this.targets.map((target) =>
        !target.disabled && isSectionOff(target, this.sections) ? { ...target, disabled: true } : target
      );
    const blockers = this.shootable
      .filter((target) => !target.disabled && !target.kind)
      .map(({ position: [x, , z], radius }) => ({ x, z, radius }));
    // Keep the old list when it says the same: a new one re-renders the runtime.
    if (
      blockers.length !== this.blockers.length ||
      !blockers.every((circle, index) => isSameCircle(circle, this.blockers[index]))
    ) {
      this.blockers = blockers;
    }
    for (const listener of this.listeners) listener();
  }
}

export function useTargets(store: TargetStore) {
  return useSyncExternalStore(store.subscribe, store.getAll);
}

export function useTargetBlockers(store: TargetStore) {
  return useSyncExternalStore(store.subscribe, store.getBlockers);
}
