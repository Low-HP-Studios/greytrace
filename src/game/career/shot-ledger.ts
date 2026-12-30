import { type Device, hands } from "../input/hands";
import type { Bullet } from "../scene/runtime/bullets";
import type { TargetState } from "../types";
import { getWeapon, hitsToKill, type WeaponId } from "../weapons/catalog";
import type { Kind } from "./career-data";

/**
 * Joins bullets to shots. A shot is one number of `Bullet.shot`: a round of a
 * burst is one, and so are the nine pellets of the Breach. It is settled when
 * its last pellet has landed, and is a hit if any of them hit somebody.
 *
 * Also keeps the lives of the targets, for the hits a kill took: a life is clean
 * when it began at full health and one gun did all of it.
 *
 * Runs inside the frame loop: the entries are made once and used again, so a
 * shot makes no objects. A listener gets such an entry and copies the numbers.
 */

/** As many as bullets can be in the air (`CAPACITY` in bullets.ts). */
const OPEN = 64;

export type ShotResult = {
  shot: number;
  weaponId: WeaponId;
  /** Who pulled the trigger. */
  device: Device;
  firedAtMs: number;
  hit: boolean;
  /** A pellet or bullet hit a head. */
  head: boolean;
  kills: number;
  /** Clean kills, the shots that hit in those lives, and the fewest that could have done it from where the last one came. */
  cleanKills: number;
  cleanHits: number;
  cleanBest: number;
  /** Whom it hit, or went past within a metre; null: neither, so it was at nobody. */
  kind: Kind | null;
  /** For a miss: metres past the target's middle, ahead along its way and above its body (negative: behind, below). */
  ahead: number;
  up: number;
};

type OpenShot = ShotResult & { pelletsLeft: number };
type Life = { gun: WeaponId; hits: number; lastShot: number; clean: boolean; byHand: boolean };

export type ShotListener = (shot: Readonly<ShotResult>) => void;

/** What the store told of a hit. */
type HitReport = { hpBefore: number; killed: boolean };

const kindOf = (target: TargetState): Kind =>
  target.kind === "bot" ? "moving" : target.kind === "drone" ? "air" : "standing";

const createOpenShot = (): OpenShot => ({
  shot: -1,
  weaponId: "arc",
  device: "mouse",
  firedAtMs: 0,
  hit: false,
  head: false,
  kills: 0,
  cleanKills: 0,
  cleanHits: 0,
  cleanBest: 0,
  kind: null,
  ahead: 0,
  up: 0,
  pelletsLeft: 0,
});

export class ShotLedger {
  private readonly open = Array.from({ length: OPEN }, createOpenShot);
  private readonly lives = new Map<string, Life>();
  private readonly listeners: ShotListener[] = [];

  /** Returns the remover. */
  listen(listener: ShotListener) {
    this.listeners.push(listener);
    return () => {
      this.listeners.splice(this.listeners.indexOf(listener), 1);
    };
  }

  /** A bullet or pellet left the gun. */
  fired(bullet: Bullet) {
    this.entryOf(bullet);
  }

  /** It hit `target`, as it was before the hit. */
  hit(bullet: Bullet, target: TargetState, head: boolean, distance: number, { hpBefore, killed }: HitReport) {
    const entry = this.entryOf(bullet);
    entry.hit = true;
    entry.head ||= head;
    entry.kind = kindOf(target);

    const life = this.lifeOf(target.id);
    if (hpBefore >= target.maxHp) {
      life.gun = bullet.weaponId;
      life.hits = 0;
      life.lastShot = -1;
      life.clean = true;
      life.byHand = false;
    } else if (life.gun !== bullet.weaponId || life.byHand) {
      life.clean = false;
    }
    if (life.lastShot !== bullet.shot) {
      life.lastShot = bullet.shot;
      life.hits += 1;
    }
    if (killed) {
      entry.kills += 1;
      if (life.clean && entry.kind !== "air") {
        entry.cleanKills += 1;
        entry.cleanHits += life.hits;
        entry.cleanBest += hitsToKill(bullet.weaponId, "head", distance);
      }
      life.clean = false;
    }
    this.settle(entry);
  }

  /** It ended on the map or in the sky. `passed`: whom it went past within a metre. */
  stop(bullet: Bullet, passed: TargetState | null) {
    const entry = this.entryOf(bullet);
    if (passed && !entry.hit) {
      entry.kind = kindOf(passed);
      entry.ahead = bullet.passAhead;
      entry.up = bullet.passUp;
    }
    this.settle(entry);
  }

  /** Somebody was hurt by something that is no shot: what a gun still needs for him says nothing about it. */
  hurtByHand(id: string) {
    this.lifeOf(id).byHand = true;
  }

  /** Shots fired in this time that have not landed. */
  countOpen(fromMs: number, untilMs: number): number {
    let count = 0;
    for (const { pelletsLeft, firedAtMs } of this.open) {
      if (pelletsLeft > 0 && firedAtMs >= fromMs && firedAtMs < untilMs) count += 1;
    }
    return count;
  }

  /** The bullets were taken out of the air: their shots never count. */
  clear() {
    for (const entry of this.open) {
      entry.shot = -1;
      entry.pelletsLeft = 0;
    }
  }

  private entryOf(bullet: Bullet): OpenShot {
    const entry = this.open[bullet.shot % OPEN];
    if (entry.shot === bullet.shot) return entry;
    entry.shot = bullet.shot;
    entry.weaponId = bullet.weaponId;
    entry.device = hands.triggerBy;
    entry.firedAtMs = bullet.firedAtMs;
    entry.hit = entry.head = false;
    entry.kills = entry.cleanKills = entry.cleanHits = entry.cleanBest = 0;
    entry.kind = null;
    entry.ahead = entry.up = 0;
    entry.pelletsLeft = getWeapon(bullet.weaponId).pellets?.length ?? 1;
    return entry;
  }

  private lifeOf(id: string): Life {
    let life = this.lives.get(id);
    if (!life) {
      life = { gun: "arc", hits: 0, lastShot: -1, clean: false, byHand: false };
      this.lives.set(id, life);
    }
    return life;
  }

  private settle(entry: OpenShot) {
    entry.pelletsLeft -= 1;
    if (entry.pelletsLeft !== 0) return;
    for (const listener of this.listeners) listener(entry);
  }
}

export const shotLedger = new ShotLedger();
