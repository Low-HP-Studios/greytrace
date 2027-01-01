import { isRunCardUp, isTriggerClosed } from "../challenges/run-store";
import { gameNow } from "../game-clock";
import { handSettings, onHandSettings } from "../input/hand-settings";
import { hands } from "../input/hands";
import { onPadInfo } from "../input/pad/pad-info";
import { getPadLayout } from "../input/pad/pad-settings";
import { PAD_OPEN } from "../internal";
import type { MeleeWeight } from "../melee/melee-data";
import { acceptsGameInput, getSession } from "../session";
import type { WeaponFireState } from "../Weapon";
import { getWeapon, type WeaponId } from "../weapons/catalog";
import type { CueKey } from "../weapons/reloads/plan";
import type { FeltMove } from "./feel-data";
import { FeelPlayer } from "./feel-player";
import { FeltPad } from "./felt-pad";
import { TryOut } from "./try-out";

/**
 * What the hands feel: vibration and the push back of the triggers. The game
 * calls these at the places where it makes the sounds. Only a controller in use
 * feels anything: one that lies beside a mouse player never moves.
 */

/** The gun in the hands, for the triggers. One object, used again; read it, never keep it. */
export type Felt = {
  /** The one that is drawn, also on its way up or down; null with empty hands. */
  gun: WeaponId | null;
  /** Why a pull would not fire; "none": it would. */
  blockedBy: WeaponFireState["reason"];
  /** The trigger is held. */
  firing: boolean;
  /** 0 to 1. */
  raise: number;
};

export type Feel = {
  /** Once per shot, not per pellet. */
  shot(gun: WeaponId, lastRound: boolean): void;
  dryFire(gun: WeaponId): void;
  /** A sound of a reload or of a look at the gun begins; it is felt at its touch. */
  cue(key: Readonly<CueKey>): void;
  /** Every event of the movement; only some are felt. */
  moved(event: Readonly<FeltMove>): void;
  /** Now a jump is a perfect boost. */
  ledgeMoment(): void;
  /** One of his bullets struck somebody, or killed him. */
  hit(head: boolean): void;
  kill(head: boolean): void;
  /** His fist lands on somebody or on something hard. */
  punch(weight: MeleeWeight): void;
  /** 3, 2, 1, then Go. */
  count(beat: number): void;
  go(): void;
  /** Once per live frame, after everything else. */
  step(nowMs: number, felt: Readonly<Felt>): void;
  /** Nothing shakes and no trigger pushes back any more: a pause, the menu, a lost controller, a closed page. */
  stop(): void;
};

const player = new FeelPlayer(handSettings.pad);
export const feltPad = new FeltPad(player);
export const tryOut = new TryOut(player);
let wasFiring = false;

const isFelt = () => hands.device === "pad";
/** Behind the rack, on a run's card and before its Go the trigger is loose: a pull would not fire at anything. */
const isOpen = (nowMs: number) => acceptsGameInput(getSession()) && !isRunCardUp() && !isTriggerClosed(nowMs);

export const feel: Feel = {
  shot: (gun, lastRound) => {
    if (isFelt()) player.shot(getWeapon(gun), gameNow(), lastRound);
  },
  dryFire: () => {
    if (isFelt()) player.dryFire(gameNow());
  },
  cue: ({ cue, gain, leadMs }) => {
    if (isFelt()) player.cue(cue, gain, gameNow() + leadMs);
  },
  moved: (event) => {
    if (isFelt()) player.moved(event, gameNow());
  },
  ledgeMoment: () => {
    if (isFelt()) player.ledgeMoment(gameNow());
  },
  hit: () => {
    if (isFelt()) player.hit(gameNow());
  },
  kill: (head) => {
    if (isFelt()) player.kill(head, gameNow());
  },
  punch: (weight) => {
    if (isFelt()) player.punch(weight, gameNow());
  },
  count: () => {
    if (isFelt()) player.count(false, gameNow());
  },
  go: () => {
    if (isFelt()) player.count(true, gameNow());
  },
  step: (nowMs, { gun, blockedBy, firing }) => {
    if (!isFelt()) return;
    player.hold(gun && getWeapon(gun));
    if (wasFiring && !firing) player.letGo();
    wasFiring = firing;
    if (!gun || blockedBy === "switching") player.dropAhead(nowMs);
    player.step(nowMs, blockedBy === "none" && isOpen(nowMs));
  },
  stop: () => {
    wasFiring = false;
    tryOut.end();
    player.stop();
  },
};

function followSettings() {
  const { pad } = handSettings;
  player.settings = pad;
  const { fire } = getPadLayout(pad);
  player.fireSide = fire === "r2" ? "right" : fire === "l2" ? "left" : null;
}

/** Finds the controller and stops by itself where nobody else says so, until `signal` says no more. */
export function attachFeel(signal: AbortSignal) {
  const removers = [
    onHandSettings(followSettings),
    onPadInfo(feltPad.follow),
    hands.onDevice(() => { if (!isFelt()) feel.stop(); }),
  ];
  signal.addEventListener("abort", () => { for (const remove of removers) remove(); });
  // In the menu no session says that the window was left, and a PS5 controller runs on until it is told.
  window.addEventListener("blur", feel.stop, { signal });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") feel.stop();
  }, { signal });
  followSettings();
  feltPad.follow();
}

if (typeof window !== "undefined" && typeof document !== "undefined" && PAD_OPEN) attachFeel(new AbortController().signal);
