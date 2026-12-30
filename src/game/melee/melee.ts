import * as THREE from "three";
import type { TargetHitZone } from "../target-logic";
import {
  BLOWS_IN_TURN, BLOWS_START_AGAIN_MS, EARLY_PRESS_MS, LANDS_AFTER_GROUND_MS, LET_GO_MS, MELEE, type MeleeBlow, type MeleeItem, type MeleeKind,
  type MeleeRow,
} from "./melee-data";

/**
 * The rules of a hit with the hand: when one starts, lands and is over, which
 * hand it is, what waits and what cuts it. It knows no game: `scene/runtime/punches.ts`
 * tells it what the player presses and does, and looks up what the fist meets.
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
  readonly hand: MeleeHand;
  /** The other hand holds a gun. */
  readonly armed: boolean;
  /** 0 at the press, 1 with the hand back; it stands while the game stands. */
  readonly phase: number;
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
};

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * Looks what the fist meets at this moment and writes it into `Melee.strike`: true, and the punch
 * has landed. `last`: nothing met now is a hit at the air.
 */
export type MeleeLook = (atMs: number, last: boolean) => boolean;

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
    hand: "left",
    armed: false,
    phase: 0,
    landsAt: 0,
    landed: false,
    strike: {
      kind: "none", point: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0), distance: 0, targetId: "", zone: "body", drone: false,
    },
    aim: new THREE.Vector3(),
    meets: "none",
    share: 0,
  };
  readonly view: MeleeView = this.now;
  /** For whoever looks up what the fist meets. */
  readonly strike: MeleeStrike = this.now.strike;
  /** ... and for where the picture sends the fist. */
  readonly shown: { aim: THREE.Vector3; meets: MeleeStrike["kind"] } = this.now;
  /** What happened in the last `step`. */
  started = false;
  landed = false;

  /** What empty hands hit with. A hand beside a gun is always a fist. */
  inEmptyHand: MeleeItem = "fists";

  private held = false;
  private pressedAtMs: number | null = null;
  private startedAtMs = 0;
  private cutAtMs: number | null = null;
  private nextAtMs = Number.NEGATIVE_INFINITY;
  private lookedAtMs = 0;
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
  get row(): MeleeRow {
    return MELEE[this.now.kind];
  }

  /** When the punch under way began. */
  get startedAt(): number {
    return this.startedAtMs;
  }

  /** The left hand is off the gun and not nearly back: no shot and no sight before that. */
  holdsGunFire(nowMs: number): boolean {
    return this.punching && this.now.armed && nowMs < this.startedAtMs + this.row.fireMs;
  }

  /** The key, or the fire button with empty hands. */
  press(nowMs: number): void {
    this.pressedAtMs = nowMs;
  }

  /** The fire button with empty hands: held, one punch follows the other. */
  hold(held: boolean): void {
    this.held = held;
  }

  /** Once per frame. `started` and `landed` then say what happened in it. */
  step({ armed, free, inAir }: Readonly<MeleeSituation>, nowMs: number, look: MeleeLook): void {
    this.started = this.landed = false;
    if (armed) this.held = false;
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
    const wanted = this.pressedAtMs !== null || (this.held && !(inAir && this.flown));
    // The last one has landed long before the next one is due.
    if (free && wanted && nowMs >= this.nextAtMs && !this.isBeforeLanding()) this.start(armed, inAir, nowMs);
    this.lookAhead(nowMs, look);
    // Looked at after the start, so every press gets one frame's chance, however long that frame took.
    if (this.pressedAtMs !== null && nowMs - this.pressedAtMs >= EARLY_PRESS_MS) this.pressedAtMs = null;
    this.show(nowMs);
  }

  /** Whoever takes the player out of play: a punch under way never lands, and nothing waits. */
  drop(nowMs: number): void {
    this.held = false;
    this.pressedAtMs = null;
    if (this.punching) this.cut(nowMs);
  }

  /** As before the first punch. */
  reset(): void {
    this.held = this.started = this.landed = this.flown = false;
    this.pressedAtMs = this.cutAtMs = this.groundedAtMs = null;
    this.nextAtMs = this.busyAtMs = Number.NEGATIVE_INFINITY;
    this.now.active = this.now.landed = false;
    this.now.phase = this.now.share = 0;
    this.now.hand = "left";
    this.now.item = "fists";
    this.now.blow = "slash";
  }

  private isBeforeLanding(): boolean {
    return this.punching && !this.now.landed;
  }

  private cut(nowMs: number): void {
    this.cutAtMs = nowMs;
  }

  private start(armed: boolean, inAir: boolean, nowMs: number): void {
    const { now } = this;
    const from = Math.max(this.nextAtMs, this.pressedAtMs ?? this.nextAtMs);
    const waited = this.nextAtMs === Number.NEGATIVE_INFINITY ? Number.POSITIVE_INFINITY : nowMs - this.nextAtMs;
    if (armed) now.hand = "left";
    else if (inAir) now.hand = "right";
    else now.hand = waited > FORGETS_HAND_MS || now.armed || now.hand === "right" ? "left" : "right";
    now.kind = inAir ? "flying" : "punch";
    const item = armed ? "fists" : this.inEmptyHand;
    if (item !== "fists") {
      now.hand = "right";
      const last = now.item === item && waited <= BLOWS_START_AGAIN_MS ? BLOWS_IN_TURN.indexOf(now.blow as typeof BLOWS_IN_TURN[number]) : -1;
      now.blow = inAir ? "flying" : BLOWS_IN_TURN[(last + 1) % BLOWS_IN_TURN.length];
    }
    now.item = item;
    this.flown = inAir;
    // Held back by another work of the hand, it starts when that is over.
    this.startedAtMs = from < nowMs - LATEST_START_MS || from <= this.busyAtMs ? nowMs : from;
    this.nextAtMs = this.startedAtMs + this.row.nextMs;
    this.lookedAtMs = Number.NEGATIVE_INFINITY;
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

  /** The looks that are due in this frame, at fixed moments after the start. */
  private lookAhead(nowMs: number, look: MeleeLook): void {
    const { landMs, openMs } = this.row;
    const opensMs = this.startedAtMs + landMs;
    if (!this.isBeforeLanding() || nowMs < opensMs) return;
    const { groundedAtMs } = this;
    const downMs = this.now.kind === "flying" && groundedAtMs !== null ? groundedAtMs + LANDS_AFTER_GROUND_MS : Number.POSITIVE_INFINITY;
    const closesMs = Math.min(opensMs + openMs, downMs);
    let atMs = this.lookedAtMs === Number.NEGATIVE_INFINITY ? opensMs : this.lookedAtMs + LOOK_MS;
    if (atMs > closesMs) {
      // His feet are down too long: before it could land, or while it was still out.
      if (this.lookedAtMs === Number.NEGATIVE_INFINITY) this.cut(nowMs);
      else this.now.landed = this.landed = true;
      return;
    }
    for (; atMs <= nowMs; atMs += LOOK_MS) {
      const last = atMs + LOOK_MS > closesMs;
      this.lookedAtMs = atMs;
      if (!look(atMs, last) && !last) continue;
      this.now.landed = this.landed = true;
      return;
    }
  }

  private show(nowMs: number): void {
    const { now } = this;
    if (!now.active) return;
    const { landMs } = this.row;
    const wholeMs = Math.max(this.row.wholeMs, landMs);
    const goneMs = nowMs - this.startedAtMs;
    now.landsAt = landMs / wholeMs;
    now.share = this.cutAtMs === null ? 1 : Math.max(0, 1 - (nowMs - this.cutAtMs) / LET_GO_MS);
    if (now.share === 0 || (goneMs >= wholeMs && !this.isBeforeLanding())) {
      now.active = false;
      now.share = now.phase = 0;
      return;
    }
    now.phase = Math.min(1, goneMs / wholeMs);
  }
}
