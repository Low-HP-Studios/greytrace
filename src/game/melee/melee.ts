import * as THREE from "three";
import type { TargetHitZone } from "../target-logic";
import {
  BLOWS_IN_TURN, BLOWS_START_AGAIN_MS, EARLY_PRESS_MS, getMeleeRow, HEAVY_BLOWS, KNIFE_EARLY_PRESS_MS, LANDS_AFTER_GROUND_MS,
  LANDS_AFTER_GROUND_SHARE, LET_GO_MS, MELEE, type MeleeBlow, type MeleeItem, type MeleeKind, type MeleeRow, type MeleeRowId, type MeleeWeight, rowIdOf, WAITS_AT,
} from "./melee-data";

/**
 * The rules of a hit with the hand: when one starts, lands and is over, which
 * hand it is, what waits and what cuts it. It knows no game: `scene/runtime/punches.ts`
 * tells it what the player presses and does, and looks up what the fist meets.
 *
 * A fist can wait: while he closes in on somebody it stays drawn back for up to `MELEE.waitMs`. The clock of the
 * punch stands meanwhile (`waited`), so all that comes after is later by as much.
 *
 * All times are those of the game clock. A punch starts at the moment of its press,
 * not of the frame, and the fist is looked at in fixed steps after that, so it is the
 * same at any frame rate. No timers and nothing new per frame.
 */

export type MeleeHand = "left" | "right";

/** What the player has in his hands and does, asked for in every frame. */
export type MeleeSituation = {
  /** A gun is in the right hand: only the left one punches, and a held trigger is the gun's. */
  armed: boolean;
  /** No gun is on its way, and no hand is on an edge or a wall. Not free ends a punch, too. */
  free: boolean;
  /** Really in the air, by a jump or a fall: a hit that starts now is a flying one. */
  inAir: boolean;
};

/** What the last landing met. Written once, as the fist lands. */
export type MeleeStrike = {
  /** "none": the air. */
  kind: "none" | "target" | "wall";
  /** On the body or the wall, in the world. */
  readonly point: THREE.Vector3;
  /** Out of the surface there. */
  readonly normal: THREE.Vector3;
  /** Metres from the player's own eye. */
  distance: number;
  /** Of a target. */
  targetId: string;
  zone: TargetHitZone;
  drone: boolean;
};

/**
 * For the picture and the sounds: read it in the frame, never write it, never keep it.
 * One object, the same for the whole run.
 */
export type MeleeView = {
  /** Of the hit under way, or of the last one. */
  readonly item: MeleeItem;
  /** Which one of a knife's it is. Says nothing about a fist. */
  readonly blow: MeleeBlow;
  /** A hand is out, or on its way back. Everything below is about that punch. */
  readonly active: boolean;
  /** Goes up by one with every punch. */
  readonly serial: number;
  readonly kind: MeleeKind;
  readonly weight: MeleeWeight;
  /** Both in one: its row in `MELEE`, and in every table of looks. */
  readonly row: MeleeRowId;
  readonly hand: MeleeHand;
  /** The other hand holds a gun. */
  readonly armed: boolean;
  /** 0 at the press, 1 with the hand back; it stands while the game stands, and while the fist waits. */
  readonly phase: number;
  /** The fist is drawn back (at `WAITS_AT` of its way to the landing) or all the way out, and waits for him to get there. */
  readonly waits: boolean;
  /** The phase at which the fist lands. */
  readonly landsAt: number;
  /** The fist has landed or gone past everybody: `strike` says on what. */
  readonly landed: boolean;
  readonly strike: Readonly<MeleeStrike>;
  /**
   * Where the front of the fist is to go: until it lands, what it would meet as things stand in
   * this frame (nothing there: the end of its reach), then the place of the landing, which
   * gives way before the player when he runs through it (`FistAhead`).
   */
  readonly aim: THREE.Vector3;
  /** What is there: the fist goes up to it and no further. "none": all the way out. */
  readonly meets: MeleeStrike["kind"];
  /** 1, and down to 0 in `LET_GO_MS` once the punch is cut short: this much of it is left to be seen. */
  readonly share: number;
  /** The next one is asked for already, by a press that waits or a held button: the hand need not go home first. */
  readonly follows: boolean;
};

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Looks what the fist meets at this moment and writes it into `Melee.strike`: true, and the punch
 * has landed. `last`: nothing met now is a hit at the air.
 */
export type MeleeLook = (atMs: number, last: boolean) => boolean;

/**
 * Whether it is worth waiting at this moment: he closes in on somebody, would not reach him if the fist landed `landsInMs`
 * from now, and will if it waits, for `leftMs` at most.
 */
export type MeleeWaits = (atMs: number, landsInMs: number, leftMs: number) => boolean;

/** From one look at the fist to the next while it is out. */
export const LOOK_MS = 10;
/** Hands that were idle for this long after a punch start with the left one again. */
const FORGETS_HAND_MS = 400;
/** A press found later than this starts now, or a long frame would swallow half of the punch. */
const LATEST_START_MS = 100;

export class Melee {
  private readonly now: Writable<MeleeView> & { strike: MeleeStrike } = {
    item: "fists",
    blow: "slash",
    active: false,
    serial: 0,
    kind: "punch",
    weight: "light",
    row: "punch",
    hand: "left",
    armed: false,
    phase: 0,
    waits: false,
    landsAt: 0,
    landed: false,
    strike: {
      kind: "none", point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0, targetId: "", zone: "body", drone: false,
    },
    aim: new THREE.Vector3(),
    meets: "none",
    share: 0,
    follows: false,
  };
  readonly view: MeleeView = this.now;
  /** For whoever looks up what the fist meets. */
  readonly strike: MeleeStrike = this.now.strike;
  /** ... and for where the picture sends the fist. */
  readonly shown: { aim: THREE.Vector3; meets: MeleeStrike["kind"] } = this.now;
  /** What happened in the last `step`. */
  started = false;
  landed = false;
  /** It has waited in it: whoever goes by its times has to look at them again. */
  shifted = false;

  /** What empty hands hit with. A hand beside a gun is always a fist. */
  inEmptyHand: MeleeItem = "fists";

  private readonly held: Record<MeleeWeight, boolean> = { light: false, heavy: false };
  private pressedAtMs: number | null = null;
  /** Of the last press: with both buttons held, that one goes on. */
  private pressed: MeleeWeight = "light";
  private startedAtMs = 0;
  /** So long its clock has stood (ms). */
  private waitedMs = 0;
  /** It has set off: no more waiting while it is drawn back. */
  private isOnItsWay = false;
  private cutAtMs: number | null = null;
  private nextAtMs = Number.NEGATIVE_INFINITY;
  /** How often it was looked at while it was out. */
  private looks = 0;
  /** The last frame in which the hand was not free. */
  private busyAtMs = Number.NEGATIVE_INFINITY;
  /** One flying hit for each time in the air. */
  private flown = false;
  private groundedAtMs: number | null = null;

  /** A punch is under way, not only its hand on the way back from one that was cut. */
  get punching(): boolean {
    return this.now.active && this.cutAtMs === null;
  }

  /** The numbers of the punch under way, or of the last one. */
  get row(): Readonly<MeleeRow> {
    return getMeleeRow(this.now.row);
  }

  /** When the punch under way began: at its press, or later by as long as it has waited. All its times count from here. */
  get startedAt(): number {
    return this.startedAtMs + this.waitedMs;
  }

  /** How long it has waited so far. */
  get waited(): number {
    return this.waitedMs;
  }

  /** The left hand is off the gun and not nearly back: no shot and no sight before that. */
  holdsGunFire(nowMs: number): boolean {
    return this.punching && this.now.armed && nowMs < this.startedAt + this.row.fireMs;
  }

  /** The key or the fire button with empty hands, or the aim button for a heavy one. */
  press(nowMs: number, weight: MeleeWeight = "light"): void {
    this.pressedAtMs = nowMs;
    this.pressed = weight;
  }

  /** One of the two buttons with empty hands: held, one punch follows the other. */
  hold(held: boolean, weight: MeleeWeight = "light"): void {
    this.held[weight] = held;
  }

  /** Once per frame. `started` and `landed` then say what happened in it. */
  step({ armed, free, inAir }: Readonly<MeleeSituation>, nowMs: number, look: MeleeLook, waits?: MeleeWaits): void {
    this.started = this.landed = this.shifted = false;
    if (armed) {
      this.held.light = this.held.heavy = false;
      // Beside a gun none is heavy: that button is the sight's.
      if (this.pressed === "heavy") this.pressedAtMs = null;
    }
    if (inAir) this.groundedAtMs = null;
    else {
      this.groundedAtMs ??= nowMs;
      this.flown = false;
    }
    if (!free) {
      this.busyAtMs = nowMs;
      if (this.punching) this.cut(nowMs);
    }
    if (inAir && this.flown && !this.isBeforeLanding()) this.pressedAtMs = null;
    const isHeld = this.held.light || this.held.heavy;
    const wanted = this.pressedAtMs !== null || (isHeld && !(inAir && this.flown));
    // The last one has landed long before the next one is due.
    if (free && wanted && nowMs >= this.nextAtMs && !this.isBeforeLanding()) this.start(armed, inAir, nowMs);
    this.goOn(nowMs, look, waits);
    // Looked at after the start, so every press gets one frame's chance, however long that frame took.
    const earlyMs = this.now.active && (this.now.row === "knife" || this.now.row === "knifeHeavy") ? KNIFE_EARLY_PRESS_MS : EARLY_PRESS_MS;
    if (this.pressedAtMs !== null && nowMs - this.pressedAtMs >= earlyMs) this.pressedAtMs = null;
    this.show(nowMs);
  }

  /** Whoever takes the player out of play: a punch under way never lands, and nothing waits. */
  drop(nowMs: number): void {
    this.held.light = this.held.heavy = false;
    this.pressedAtMs = null;
    if (this.punching) this.cut(nowMs);
  }

  /** As before the first punch. */
  reset(): void {
    this.held.light = this.held.heavy = this.started = this.landed = this.shifted = this.flown = false;
    this.waitedMs = 0;
    this.pressedAtMs = this.cutAtMs = this.groundedAtMs = null;
    this.nextAtMs = this.busyAtMs = Number.NEGATIVE_INFINITY;
    this.now.active = this.now.landed = this.now.waits = this.now.follows = false;
    this.now.phase = this.now.share = 0;
    this.now.hand = "left";
    this.now.item = "fists";
    this.now.blow = "slash";
    // (Goes with the item: a knife's row in a bare hand has no picture.)
    this.now.row = "punch";
  }

  private isBeforeLanding(): boolean {
    return this.punching && !this.now.landed;
  }

  private cut(nowMs: number): void {
    this.cutAtMs = nowMs;
    this.now.waits = false;
  }

  /** What this punch is to be: the press that waits, or the button that is held. */
  private get wants(): MeleeWeight {
    if (this.pressedAtMs !== null || this.held[this.pressed]) return this.pressed;
    return this.held.heavy ? "heavy" : "light";
  }

  private start(armed: boolean, inAir: boolean, nowMs: number): void {
    const { now } = this;
    const from = Math.max(this.nextAtMs, this.pressedAtMs ?? this.nextAtMs);
    const waited = this.nextAtMs === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : nowMs - this.nextAtMs;
    const isHeavy = this.wants === "heavy";
    if (armed) now.hand = "left";
    else if (inAir || isHeavy) now.hand = "right";
    else now.hand = waited > FORGETS_HAND_MS || now.armed || now.hand === "right" ? "left" : "right";
    now.kind = inAir ? "flying" : "punch";
    now.weight = isHeavy ? "heavy" : "light";
    const item = armed ? "fists" : this.inEmptyHand;
    now.row = rowIdOf(now.kind, now.weight, item);
    if (item !== "fists") {
      now.hand = "right";
      const last = now.item === item && waited <= BLOWS_START_AGAIN_MS ? BLOWS_IN_TURN.indexOf(now.blow as typeof BLOWS_IN_TURN[number]) : -1;
      now.blow = inAir ? (isHeavy ? HEAVY_BLOWS.air : "flying") : isHeavy ? HEAVY_BLOWS.ground : BLOWS_IN_TURN[(last + 1) % BLOWS_IN_TURN.length];
    }
    now.item = item;
    this.flown = inAir;
    // Held back by another work of the hand, it starts when that is over.
    this.startedAtMs = from < nowMs - LATEST_START_MS || from <= this.busyAtMs ? nowMs : from;
    this.nextAtMs = this.startedAtMs + this.row.nextMs;
    this.waitedMs = this.looks = 0;
    this.isOnItsWay = now.waits = false;
    this.pressedAtMs = this.cutAtMs = null;
    now.active = true;
    now.armed = armed;
    now.landed = false;
    now.serial += 1;
    now.meets = this.strike.kind = "none";
    this.strike.targetId = "";
    this.strike.distance = 0;
    this.started = true;
  }

  /** The moments that are due in this frame, at fixed times after the start: whether it waits, and what it meets while it is out. */
  private goOn(nowMs: number, look: MeleeLook, waits: MeleeWaits | undefined): void {
    const { now } = this;
    const { landMs, openMs } = this.row;
    while (this.isBeforeLanding()) {
      const { groundedAtMs } = this;
      if (!this.isOnItsWay) {
        const drawnMs = landMs * WAITS_AT[now.row];
        const atMs = this.startedAt + drawnMs;
        if (atMs > nowMs) return;
        if (this.mayWait(atMs, landMs - drawnMs, waits)) continue;
        this.isOnItsWay = true;
      }
      const opensMs = this.startedAt + landMs;
      const atMs = opensMs + this.looks * LOOK_MS;
      if (atMs > nowMs) return;
      const downMs = now.kind === "flying" && groundedAtMs !== null
        ? groundedAtMs + Math.max(LANDS_AFTER_GROUND_MS, landMs * LANDS_AFTER_GROUND_SHARE)
        : Number.POSITIVE_INFINITY;
      const closesMs = Math.min(opensMs + openMs, downMs);
      if (atMs > closesMs) {
        // His feet are down too long: before it could land, or while it was still out.
        if (this.looks === 0) this.cut(nowMs);
        else now.landed = this.landed = true;
        return;
      }
      const last = atMs + LOOK_MS > closesMs;
      now.waits = false;
      if (look(atMs, last)) now.landed = this.landed = true;
      // Somebody stepped back at the last moment, and he goes after him.
      else if (this.looks === 0 && this.mayWait(atMs, 0, waits)) continue;
      else if (last) now.landed = this.landed = true;
      else this.looks += 1;
    }
  }

  /** Lets the clock of the punch stand for one look, if that is worth it. A flying one waits only in the air. */
  private mayWait(atMs: number, landsInMs: number, waits: MeleeWaits | undefined): boolean {
    const { now } = this;
    const leftMs = MELEE.waitMs - this.waitedMs;
    now.waits = leftMs > 0 && waits !== undefined && !(now.kind === "flying" && this.groundedAtMs !== null) && waits(atMs, landsInMs, leftMs);
    if (!now.waits) return false;
    const byMs = Math.min(LOOK_MS, leftMs);
    this.waitedMs += byMs;
    this.nextAtMs += byMs;
    this.shifted = true;
    return true;
  }

  private show(nowMs: number): void {
    const { now } = this;
    if (!now.active) return;
    const { landMs } = this.row;
    const wholeMs = Math.max(this.row.wholeMs, landMs);
    // While it waits it stands exactly where it waits, and not up to one look before or after that.
    let goneMs = nowMs - this.startedAt;
    if (now.waits) goneMs = this.isOnItsWay ? landMs : landMs * WAITS_AT[now.row];
    now.landsAt = landMs / wholeMs;
    now.share = this.cutAtMs === null ? 1 : Math.max(0, 1 - (nowMs - this.cutAtMs) / LET_GO_MS);
    now.follows = this.punching && (this.pressedAtMs !== null || this.held.light || this.held.heavy);
    if (now.share === 0 || (goneMs >= wholeMs && !this.isBeforeLanding())) {
      now.active = now.follows = false;
      now.share = now.phase = 0;
      return;
    }
    now.phase = Math.min(1, goneMs / wholeMs);
  }
}
